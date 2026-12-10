import { collection, doc, getDocs, query, setDoc, Unsubscribe, where } from 'firebase/firestore';
import { db } from '../firebase/config';
import { UserRole } from '../types';
import { logAuditEvent } from './dbService';
import { docsByFieldDesc, listenCollection } from './liveQuery';

/**
 * Déclarations de l’impôt forfaitaire à charge des micro-entreprises en
 * matière d’IBP, DGI portal (IBP-MICRO subtab) — filed from the subtab's
 * "Nouvelle déclaration" card and counted on its "Déclarations enregistrées"
 * card. A declaration is final once saved: the Firestore rules allow create
 * and read only. Their own collection: never counted with the IBP, IBP-PE,
 * ACOMPTE or SOLDE IBP-PE declarations. The Accountant tab lists them with
 * the other declarations: "Fill in declaration" records the payment
 * (quittance), then "Confirm payment" its reference.
 */
export const DGI_IBP_MICRO_DECLARATIONS_COLLECTION = 'dgiIbpMicroDeclarations';

/** IV. MODE DE PAIEMENT — the payment methods of the declaration. */
export const DGI_IBP_MICRO_MODES_PAIEMENT = ['Espèces', 'Chèque certifié', 'Virement'] as const;

export interface DgiIbpMicroDeclaration {
  id: string;
  /** The taxpayer's id — a taxpayer's declarations are found by it. */
  contribuableId: string;
  contribuableName: string;
  contribuableNif?: string;
  /** Avenue, quartier, commune — as shown under the taxpayer on the card. */
  contribuableAdresse?: string;
  /** II. CHIFFRE D’AFFAIRES ANNUEL, as typed, to the cent. */
  chiffreAffairesAnnuel: number;
  /** III. IMPÔT FORFAITAIRE ANNUEL A PAYER, as typed, to the cent. */
  impotForfaitaireAnnuel: number;
  /** IV. MODE DE PAIEMENT — Espèces, Chèque certifié or Virement. */
  modePaiement: string;
  /** IV. Montant payé, as typed, to the cent. */
  montantPaye: number;
  createdAt: string;
  createdByUid?: string;
  createdByName?: string;
}

export type DgiIbpMicroInput = {
  contribuableId: string;
  contribuableName: string;
  contribuableNif: string;
  contribuableAdresse: string;
  chiffreAffairesAnnuel: number;
  impotForfaitaireAnnuel: number;
  modePaiement: string;
  montantPaye: number;
};

const cents = (n: number) => Math.round(n * 100) / 100;
const isAmount = (n: number) => Number.isFinite(n) && n >= 0;

export async function saveDgiIbpMicroDeclaration(
  input: DgiIbpMicroInput,
  actor: { uid: string; displayName: string; role: UserRole }
): Promise<DgiIbpMicroDeclaration> {
  if (!input.contribuableId) throw new Error('Choisissez le contribuable.');
  if (!isAmount(input.chiffreAffairesAnnuel)) throw new Error('Saisissez le chiffre d’affaires annuel.');
  if (!isAmount(input.impotForfaitaireAnnuel)) throw new Error('Saisissez l’impôt forfaitaire annuel à payer.');
  if (!(DGI_IBP_MICRO_MODES_PAIEMENT as readonly string[]).includes(input.modePaiement)) {
    throw new Error('Choisissez le mode de paiement.');
  }
  if (!isAmount(input.montantPaye)) throw new Error('Saisissez un montant payé valide.');

  const ref = doc(collection(db, DGI_IBP_MICRO_DECLARATIONS_COLLECTION));
  const record: DgiIbpMicroDeclaration = {
    id: ref.id,
    contribuableId: input.contribuableId,
    contribuableName: input.contribuableName || '',
    contribuableNif: input.contribuableNif || '',
    contribuableAdresse: input.contribuableAdresse || '',
    chiffreAffairesAnnuel: cents(input.chiffreAffairesAnnuel),
    impotForfaitaireAnnuel: cents(input.impotForfaitaireAnnuel),
    modePaiement: input.modePaiement,
    montantPaye: cents(input.montantPaye),
    createdAt: new Date().toISOString(),
    createdByUid: actor.uid,
    createdByName: actor.displayName,
  };
  await setDoc(ref, record);

  await logAuditEvent(
    actor.uid,
    actor.displayName,
    actor.role,
    'FILL_DGI_IBP_MICRO_DECLARATION',
    'RevenueDeclaration',
    record.id,
    `Déclaration de l’impôt forfaitaire (micro-entreprises, IBP) enregistrée — ${record.contribuableName} : chiffre d’affaires annuel ${record.chiffreAffairesAnnuel}, impôt forfaitaire annuel ${record.impotForfaitaireAnnuel}, ${record.modePaiement}, montant payé ${record.montantPaye}.`,
    null,
    { ...record }
  ).catch(() => {});

  return record;
}

/** Live list of saved declarations, newest first. */
export function subscribeToDgiIbpMicroDeclarations(
  onData: (rows: DgiIbpMicroDeclaration[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return listenCollection(
    {
      key: DGI_IBP_MICRO_DECLARATIONS_COLLECTION,
      shared: true,
      sharedQuery: () => collection(db, DGI_IBP_MICRO_DECLARATIONS_COLLECTION),
      directQuery: () => query(collection(db, DGI_IBP_MICRO_DECLARATIONS_COLLECTION)),
      order: (s) => docsByFieldDesc(s, 'createdAt'),
    },
    (snap) => onData(snap.docs.map((d) => ({ ...(d.data() as DgiIbpMicroDeclaration), id: d.id }))),
    (err) => {
      console.warn('[DgiIbpMicro] Listener error:', err);
      if (onError) onError(err);
      onData([]);
    }
  );
}

// ── Payments (Accountant tab → "Fill in declaration") ────────────────────────

/**
 * The payments of the IBP-MICRO declarations, filed from the Accountant tab's
 * "Fill in declaration" card: one per declaration, final once saved (create
 * and read only), filed under a derived id so a second payment of the same
 * declaration is an update the rules refuse. The amount paid is the
 * declaration's Montant payé; the payment is proven by its quittance (N° and
 * date). "Confirm payment" then records its reference.
 */
export const DGI_IBP_MICRO_PAIEMENTS_COLLECTION = 'dgiIbpMicroPaiements';

export interface DgiIbpMicroPaiement {
  id: string;
  declarationId: string;
  contribuableId: string;
  contribuableName: string;
  contribuableNif: string;
  contribuableAdresse?: string;
  modePaiement: string;
  /** Montant payé — the declaration's, copied when paid. */
  montantPaye: number;
  /** N° de la quittance. */
  numeroQuittance: string;
  /** Date de la quittance, yyyy-mm-dd. */
  dateQuittance: string;
  createdAt: string;
  createdByUid: string;
  createdByName: string;
}

export type DgiIbpMicroPaiementInput = Pick<
  DgiIbpMicroPaiement,
  | 'declarationId'
  | 'contribuableId'
  | 'contribuableName'
  | 'contribuableNif'
  | 'contribuableAdresse'
  | 'modePaiement'
  | 'montantPaye'
  | 'numeroQuittance'
  | 'dateQuittance'
>;

/** The document an IBP-MICRO payment is filed under: one per declaration. */
export function dgiIbpMicroPaiementDocId(declarationId: string): string {
  return `paid_${declarationId}`;
}

export async function saveDgiIbpMicroPaiement(
  input: DgiIbpMicroPaiementInput,
  actor: { uid: string; displayName: string; role: UserRole }
): Promise<DgiIbpMicroPaiement> {
  const clean = (v: string) => (v || '').trim().replace(/\s+/g, ' ');
  if (!input.contribuableId) throw new Error('Choisissez le contribuable.');
  if (!input.declarationId) throw new Error('Choisissez la déclaration payée.');
  if (!(DGI_IBP_MICRO_MODES_PAIEMENT as readonly string[]).includes(input.modePaiement)) {
    throw new Error('Choisissez le mode de paiement.');
  }
  if (!isAmount(input.montantPaye)) throw new Error('Le montant de la déclaration est introuvable.');
  if (!clean(input.numeroQuittance)) throw new Error('Saisissez le numéro de la quittance.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dateQuittance)) throw new Error('Saisissez la date de la quittance.');

  const paid = await getDocs(
    query(collection(db, DGI_IBP_MICRO_PAIEMENTS_COLLECTION), where('declarationId', '==', input.declarationId))
  );
  if (paid.docs.length > 0) throw new Error('Cette déclaration a déjà été réglée par un paiement.');

  const ref = doc(db, DGI_IBP_MICRO_PAIEMENTS_COLLECTION, dgiIbpMicroPaiementDocId(input.declarationId));
  const record: DgiIbpMicroPaiement = {
    id: ref.id,
    declarationId: input.declarationId,
    contribuableId: input.contribuableId,
    contribuableName: input.contribuableName || '',
    contribuableNif: input.contribuableNif || '',
    contribuableAdresse: input.contribuableAdresse || '',
    modePaiement: input.modePaiement,
    montantPaye: cents(input.montantPaye),
    numeroQuittance: clean(input.numeroQuittance),
    dateQuittance: input.dateQuittance,
    createdAt: new Date().toISOString(),
    createdByUid: actor.uid,
    createdByName: actor.displayName,
  };
  await setDoc(ref, record);

  await logAuditEvent(
    actor.uid,
    actor.displayName,
    actor.role,
    'FILL_DGI_IBP_MICRO_PAIEMENT',
    'RevenueDeclaration',
    record.id,
    `Paiement IBP-MICRO enregistré — ${record.contribuableName} : ${record.modePaiement}, quittance ${record.numeroQuittance} du ${record.dateQuittance}, montant ${record.montantPaye}.`,
    null,
    { ...record }
  ).catch(() => {});

  return record;
}

/** Live list of saved IBP-MICRO payments, newest first. */
export function subscribeToDgiIbpMicroPaiements(
  onData: (rows: DgiIbpMicroPaiement[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return listenCollection(
    {
      key: DGI_IBP_MICRO_PAIEMENTS_COLLECTION,
      shared: true,
      sharedQuery: () => collection(db, DGI_IBP_MICRO_PAIEMENTS_COLLECTION),
      directQuery: () => query(collection(db, DGI_IBP_MICRO_PAIEMENTS_COLLECTION)),
      order: (s) => docsByFieldDesc(s, 'createdAt'),
    },
    (snap) => onData(snap.docs.map((d) => ({ ...(d.data() as DgiIbpMicroPaiement), id: d.id }))),
    (err) => {
      console.warn('[DgiIbpMicroPaiement] Listener error:', err);
      if (onError) onError(err);
      onData([]);
    }
  );
}
