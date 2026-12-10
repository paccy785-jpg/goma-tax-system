import { collection, doc, getDocs, query, setDoc, Unsubscribe, where } from 'firebase/firestore';
import { db } from '../firebase/config';
import { UserRole } from '../types';
import { logAuditEvent } from './dbService';
import { docsByFieldDesc, listenCollection } from './liveQuery';

/**
 * Bordereaux de versement du solde de l’IBP à charge des petites entreprises,
 * DGI portal — filed from the SOLDE IBP-PE subtab's "Nouvelle déclaration"
 * card and counted on its "Déclarations enregistrées" card. A bordereau is
 * final once saved: the Firestore rules allow create and read only. Their own
 * collection: never counted with the ACOMPTE bordereaux or the IBP-PE
 * declarations. The Accountant tab lists them with the other declarations:
 * "Fill in declaration" records the payment (récépissé), then "Confirm
 * payment" its reference.
 */
export const DGI_SOLDE_IBP_PETITES_DECLARATIONS_COLLECTION = 'dgiSoldeIbpPetitesDeclarations';

/** The payment methods the card offers: cash only, as on the other DGI cards. */
export const DGI_SOLDE_IBP_PETITES_MODES_PAIEMENT = ['Espèces'] as const;

export interface DgiSoldeIbpPetitesDeclaration {
  id: string;
  contribuableId: string;
  contribuableName: string;
  contribuableNif?: string;
  /** Avenue, quartier, commune — as shown under the taxpayer on the card. */
  contribuableAdresse?: string;
  /** CALCUL DE L'IMPÔT — Impôt déclaré, to the cent. */
  impotDeclare: number;
  /** CALCUL DE L'IMPÔT — Acompte payé, to the cent. */
  acomptePaye: number;
  /** CALCUL DE L'IMPÔT — Solde dû = Impôt déclaré − Acompte payé, to the cent. */
  soldeDu: number;
  /** Mode de paiement — Espèces. */
  modePaiement?: string;
  /** Montant payé = Solde dû, to the cent. */
  montantPaye?: number;
  createdAt: string;
  createdByUid?: string;
  createdByName?: string;
}

export type DgiSoldeIbpPetitesInput = {
  contribuableId: string;
  contribuableName: string;
  contribuableNif: string;
  contribuableAdresse: string;
  impotDeclare: number;
  acomptePaye: number;
  modePaiement: string;
};

const cents = (n: number) => Math.round(n * 100) / 100;

/** Solde dû = Impôt déclaré − Acompte payé, to the cent (NaN until both are figures). */
export function soldeDuOf(impotDeclare: number, acomptePaye: number): number {
  return Number.isFinite(impotDeclare) && Number.isFinite(acomptePaye) ? cents(cents(impotDeclare) - cents(acomptePaye)) : NaN;
}

export async function saveDgiSoldeIbpPetitesDeclaration(
  input: DgiSoldeIbpPetitesInput,
  actor: { uid: string; displayName: string; role: UserRole }
): Promise<DgiSoldeIbpPetitesDeclaration> {
  if (!input.contribuableId) throw new Error('Choisissez le contribuable.');
  if (!Number.isFinite(input.impotDeclare) || input.impotDeclare < 0) throw new Error('Saisissez un impôt déclaré valide.');
  if (!Number.isFinite(input.acomptePaye) || input.acomptePaye < 0) throw new Error('Saisissez un acompte payé valide.');
  const soldeDu = soldeDuOf(input.impotDeclare, input.acomptePaye);
  if (soldeDu < 0) throw new Error('L’acompte payé dépasse l’impôt déclaré.');
  if (!(DGI_SOLDE_IBP_PETITES_MODES_PAIEMENT as readonly string[]).includes(input.modePaiement)) {
    throw new Error('Choisissez le mode de paiement.');
  }

  const ref = doc(collection(db, DGI_SOLDE_IBP_PETITES_DECLARATIONS_COLLECTION));
  const record: DgiSoldeIbpPetitesDeclaration = {
    id: ref.id,
    contribuableId: input.contribuableId,
    contribuableName: input.contribuableName || '',
    contribuableNif: input.contribuableNif || '',
    contribuableAdresse: input.contribuableAdresse || '',
    impotDeclare: cents(input.impotDeclare),
    acomptePaye: cents(input.acomptePaye),
    soldeDu,
    modePaiement: input.modePaiement,
    // Montant payé is the Solde dû.
    montantPaye: soldeDu,
    createdAt: new Date().toISOString(),
    createdByUid: actor.uid,
    createdByName: actor.displayName,
  };
  await setDoc(ref, record);

  await logAuditEvent(
    actor.uid,
    actor.displayName,
    actor.role,
    'FILL_DGI_SOLDE_IBP_PETITES_DECLARATION',
    'RevenueDeclaration',
    record.id,
    `Bordereau du solde IBP-PE enregistré — ${record.contribuableName} : impôt déclaré ${record.impotDeclare}, acompte payé ${record.acomptePaye}, solde dû ${record.soldeDu}, ${record.modePaiement}, montant payé ${record.montantPaye}.`,
    null,
    { ...record }
  ).catch(() => {});

  return record;
}

/** Live list of saved bordereaux, newest first. */
export function subscribeToDgiSoldeIbpPetitesDeclarations(
  onData: (rows: DgiSoldeIbpPetitesDeclaration[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return listenCollection(
    {
      key: DGI_SOLDE_IBP_PETITES_DECLARATIONS_COLLECTION,
      shared: true,
      sharedQuery: () => collection(db, DGI_SOLDE_IBP_PETITES_DECLARATIONS_COLLECTION),
      directQuery: () => query(collection(db, DGI_SOLDE_IBP_PETITES_DECLARATIONS_COLLECTION)),
      order: (s) => docsByFieldDesc(s, 'createdAt'),
    },
    (snap) => onData(snap.docs.map((d) => ({ ...(d.data() as DgiSoldeIbpPetitesDeclaration), id: d.id }))),
    (err) => {
      console.warn('[DgiSoldeIbpPetites] Listener error:', err);
      if (onError) onError(err);
      onData([]);
    }
  );
}

// ── Payments (Accountant tab → "Fill in declaration") ────────────────────────

/**
 * The payments of the SOLDE IBP-PE bordereaux, filed from the Accountant
 * tab's "Fill in declaration" card: one per bordereau, final once saved
 * (create and read only), filed under a derived id so a second payment of the
 * same bordereau is an update the rules refuse. The amount paid is the
 * bordereau's Solde dû (its Montant payé); the payment is proven by its
 * quittance (N° de la quittance, Date de la quittance).
 */
export const DGI_SOLDE_IBP_PETITES_PAIEMENTS_COLLECTION = 'dgiSoldeIbpPetitesPaiements';

export interface DgiSoldeIbpPetitesPaiement {
  id: string;
  declarationId: string;
  contribuableId: string;
  contribuableName: string;
  contribuableNif: string;
  contribuableAdresse?: string;
  modePaiement: string;
  /** Montant payé — the bordereau's Solde dû, copied when paid. */
  montantPaye: number;
  /** N° de la quittance. */
  numeroQuittance?: string;
  /** Date de la quittance, yyyy-mm-dd. */
  dateQuittance?: string;
  /** Payments filed before the card asked for the quittance: their récépissé. */
  numeroRecepisse?: string;
  dateRecepisse?: string;
  createdAt: string;
  createdByUid: string;
  createdByName: string;
}

export type DgiSoldeIbpPetitesPaiementInput = Pick<
  DgiSoldeIbpPetitesPaiement,
  'declarationId' | 'contribuableId' | 'contribuableName' | 'contribuableNif' | 'contribuableAdresse' | 'modePaiement' | 'montantPaye'
> & { numeroQuittance: string; dateQuittance: string };

/** The document a SOLDE IBP-PE payment is filed under: one per bordereau. */
export function dgiSoldeIbpPetitesPaiementDocId(declarationId: string): string {
  return `paid_${declarationId}`;
}

export async function saveDgiSoldeIbpPetitesPaiement(
  input: DgiSoldeIbpPetitesPaiementInput,
  actor: { uid: string; displayName: string; role: UserRole }
): Promise<DgiSoldeIbpPetitesPaiement> {
  const clean = (v: string) => (v || '').trim().replace(/\s+/g, ' ');
  if (!input.contribuableId) throw new Error('Choisissez le contribuable.');
  if (!input.declarationId) throw new Error('Choisissez la déclaration payée.');
  if (!clean(input.modePaiement)) throw new Error('Choisissez le mode de paiement.');
  if (!Number.isFinite(input.montantPaye) || input.montantPaye < 0) throw new Error('Le montant de la déclaration est introuvable.');
  if (!clean(input.numeroQuittance)) throw new Error('Saisissez le numéro de la quittance.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dateQuittance)) throw new Error('Saisissez la date de la quittance.');

  const paid = await getDocs(
    query(collection(db, DGI_SOLDE_IBP_PETITES_PAIEMENTS_COLLECTION), where('declarationId', '==', input.declarationId))
  );
  if (paid.docs.length > 0) throw new Error('Cette déclaration a déjà été réglée par un paiement.');

  const ref = doc(db, DGI_SOLDE_IBP_PETITES_PAIEMENTS_COLLECTION, dgiSoldeIbpPetitesPaiementDocId(input.declarationId));
  const record: DgiSoldeIbpPetitesPaiement = {
    id: ref.id,
    declarationId: input.declarationId,
    contribuableId: input.contribuableId,
    contribuableName: input.contribuableName || '',
    contribuableNif: input.contribuableNif || '',
    contribuableAdresse: input.contribuableAdresse || '',
    modePaiement: clean(input.modePaiement),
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
    'FILL_DGI_SOLDE_IBP_PETITES_PAIEMENT',
    'RevenueDeclaration',
    record.id,
    `Paiement SOLDE IBP-PE enregistré — ${record.contribuableName} : ${record.modePaiement}, quittance ${record.numeroQuittance} du ${record.dateQuittance}, montant ${record.montantPaye}.`,
    null,
    { ...record }
  ).catch(() => {});

  return record;
}

/** Live list of saved SOLDE IBP-PE payments, newest first. */
export function subscribeToDgiSoldeIbpPetitesPaiements(
  onData: (rows: DgiSoldeIbpPetitesPaiement[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return listenCollection(
    {
      key: DGI_SOLDE_IBP_PETITES_PAIEMENTS_COLLECTION,
      shared: true,
      sharedQuery: () => collection(db, DGI_SOLDE_IBP_PETITES_PAIEMENTS_COLLECTION),
      directQuery: () => query(collection(db, DGI_SOLDE_IBP_PETITES_PAIEMENTS_COLLECTION)),
      order: (s) => docsByFieldDesc(s, 'createdAt'),
    },
    (snap) => onData(snap.docs.map((d) => ({ ...(d.data() as DgiSoldeIbpPetitesPaiement), id: d.id }))),
    (err) => {
      console.warn('[DgiSoldeIbpPetitesPaiement] Listener error:', err);
      if (onError) onError(err);
      onData([]);
    }
  );
}
