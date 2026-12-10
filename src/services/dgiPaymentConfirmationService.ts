import { collection, doc, query, runTransaction, Unsubscribe } from 'firebase/firestore';
import { db } from '../firebase/config';
import { UserRole } from '../types';
import { logAuditEvent } from './dbService';
import { docsByFieldDesc, listenCollection } from './liveQuery';
import { normalizeReference, resolveReferenceClaim } from '../utils/bankReference';
import { DGI_DECLARATIONS_COLLECTION } from './dgiDeclarationService';
import { DGI_TVA_PAIEMENTS_COLLECTION } from './dgiTvaService';
import { DGI_IBP_PAIEMENTS_COLLECTION } from './dgiIbpService';
import { DGI_IBP_PETITES_PAIEMENTS_COLLECTION } from './dgiIbpPetitesService';
import { DGI_SOLDE_IBP_PETITES_PAIEMENTS_COLLECTION } from './dgiSoldeIbpPetitesService';
import { DGI_ACOMPTE_PAIEMENTS_COLLECTION } from './dgiAcompteService';
import { DGI_IBP_MICRO_PAIEMENTS_COLLECTION } from './dgiIbpMicroService';

/**
 * "Confirm payment" of the DGI Accountant tab — the second step after "Fill in
 * declaration", as on the DPRNK Accountant: once the accountant has filled in
 * a declaration's payment (quittance, récépissé or attestation), the payment
 * received is confirmed with its reference.
 *
 * One confirmation per filled payment, final once saved (the Firestore rules
 * allow create and read only), filed under a derived id so a second
 * confirmation of the same payment is an update the rules refuse. A reference
 * confirms one payment only: it is claimed in the same transaction
 * (dgiPaymentReferenceClaims), so the same transfer or slip can never be
 * acknowledged twice — Firestore serialises competing transactions on the
 * claim document.
 */
export const DGI_PAYMENT_CONFIRMATIONS_COLLECTION = 'dgiPaymentConfirmations';
export const DGI_PAYMENT_REFERENCE_CLAIMS_COLLECTION = 'dgiPaymentReferenceClaims';

/** What the DGI Accountant handles: the four heads of tax, the ACOMPTE and SOLDE IBP-PE bordereaux and the IBP-MICRO declarations. */
export type DgiPaymentKind = 'ipr' | 'tva' | 'ibp' | 'ibpPetites' | 'acompte' | 'soldeIbpPetites' | 'ibpMicro';

/** Where each kind's filled payments live. */
export const DGI_PAYMENT_COLLECTIONS: Record<DgiPaymentKind, string> = {
  ipr: DGI_DECLARATIONS_COLLECTION,
  tva: DGI_TVA_PAIEMENTS_COLLECTION,
  ibp: DGI_IBP_PAIEMENTS_COLLECTION,
  ibpPetites: DGI_IBP_PETITES_PAIEMENTS_COLLECTION,
  acompte: DGI_ACOMPTE_PAIEMENTS_COLLECTION,
  soldeIbpPetites: DGI_SOLDE_IBP_PETITES_PAIEMENTS_COLLECTION,
  ibpMicro: DGI_IBP_MICRO_PAIEMENTS_COLLECTION,
};

export interface DgiPaymentConfirmation {
  id: string;
  kind: DgiPaymentKind;
  /** The filled payment confirmed (its document in DGI_PAYMENT_COLLECTIONS[kind]). */
  paymentId: string;
  /** The declaration that payment settles, when it is linked to one. */
  declarationId?: string;
  contribuableName: string;
  contribuableNif?: string;
  /** The amount confirmed, as shown in the table ("113 999 FC", "1 600 000"). */
  montantText: string;
  reference: string;
  normalizedReference: string;
  /** The claim document that reserves the reference (dgiPaymentReferenceClaims). */
  referenceClaimId: string;
  confirmedAt: string;
  confirmedByUid: string;
  confirmedByName: string;
}

export type DgiPaymentConfirmationInput = Pick<
  DgiPaymentConfirmation,
  'kind' | 'paymentId' | 'declarationId' | 'contribuableName' | 'contribuableNif' | 'montantText' | 'reference'
>;

/** The document a payment's confirmation is filed under: one per filled payment. */
export function dgiPaymentConfirmationId(kind: DgiPaymentKind, paymentId: string): string {
  return `${kind}_${paymentId}`;
}

export async function confirmDgiPayment(
  input: DgiPaymentConfirmationInput,
  actor: { uid: string; displayName: string; role: UserRole }
): Promise<DgiPaymentConfirmation> {
  if (!['Admin', 'Supervisor', 'Cashier'].includes(actor.role)) {
    throw new Error('Votre profil n’est pas autorisé à confirmer un paiement.');
  }
  const reference = (input.reference || '').trim().replace(/\s+/g, ' ');
  if (!reference) throw new Error('Saisissez la référence du paiement.');
  if (!input.paymentId) throw new Error('Remplissez d’abord la déclaration.');

  const id = dgiPaymentConfirmationId(input.kind, input.paymentId);
  const normalizedReference = normalizeReference(reference);
  const ref = doc(db, DGI_PAYMENT_CONFIRMATIONS_COLLECTION, id);
  const paymentRef = doc(db, DGI_PAYMENT_COLLECTIONS[input.kind], input.paymentId);

  const record: DgiPaymentConfirmation = {
    id,
    kind: input.kind,
    paymentId: input.paymentId,
    ...(input.declarationId ? { declarationId: input.declarationId } : {}),
    contribuableName: input.contribuableName || '',
    ...(input.contribuableNif ? { contribuableNif: input.contribuableNif } : {}),
    montantText: input.montantText || '',
    reference,
    normalizedReference,
    // Filled in once the transaction has resolved which claim document this
    // reference takes (see resolveReferenceClaim).
    referenceClaimId: '',
    confirmedAt: new Date().toISOString(),
    confirmedByUid: actor.uid,
    confirmedByName: actor.displayName,
  };

  await runTransaction(db, async (tx) => {
    const existing = await tx.get(ref);
    if (existing.exists()) throw new Error('Ce paiement a déjà été confirmé.');
    // Only a payment the accountant filled in can be confirmed.
    const payment = await tx.get(paymentRef);
    if (!payment.exists()) throw new Error('Remplissez d’abord la déclaration.');
    // Which document this reference claims, read inside the transaction so the
    // claim is exclusive. A claim held by a DIFFERENT reference is a hash
    // collision, not a duplicate, and is stepped over.
    const claim = await resolveReferenceClaim(normalizedReference, async (claimDocId) => {
      const snap = await tx.get(doc(db, DGI_PAYMENT_REFERENCE_CLAIMS_COLLECTION, claimDocId));
      return { exists: snap.exists(), normalizedReference: snap.data()?.normalizedReference };
    });
    if (claim.taken) throw new Error(`La référence « ${reference} » a déjà été utilisée pour un autre paiement.`);
    record.referenceClaimId = claim.id;
    const claimRef = doc(db, DGI_PAYMENT_REFERENCE_CLAIMS_COLLECTION, claim.id);
    tx.set(claimRef, {
      reference,
      normalizedReference,
      kind: input.kind,
      paymentId: input.paymentId,
      confirmationId: id,
      claimedAt: record.confirmedAt,
    });
    tx.set(ref, record);
  });

  await logAuditEvent(
    actor.uid,
    actor.displayName,
    actor.role,
    'CONFIRM_DGI_PAYMENT',
    'RevenueDeclaration',
    id,
    `Paiement confirmé — ${record.contribuableName} (${input.kind.toUpperCase()}) : ${record.montantText}, réf. ${reference}.`,
    null,
    { ...record }
  ).catch(() => {});

  return record;
}

/** Live list of the payment confirmations, newest first. */
export function subscribeToDgiPaymentConfirmations(
  onData: (rows: DgiPaymentConfirmation[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return listenCollection(
    {
      key: DGI_PAYMENT_CONFIRMATIONS_COLLECTION,
      shared: true,
      sharedQuery: () => collection(db, DGI_PAYMENT_CONFIRMATIONS_COLLECTION),
      directQuery: () => query(collection(db, DGI_PAYMENT_CONFIRMATIONS_COLLECTION)),
      order: (s) => docsByFieldDesc(s, 'confirmedAt'),
    },
    (snap) => onData(snap.docs.map((d) => ({ ...(d.data() as DgiPaymentConfirmation), id: d.id }))),
    (err) => {
      console.warn('[DgiPaymentConfirmation] Listener error:', err);
      if (onError) onError(err);
      onData([]);
    }
  );
}
