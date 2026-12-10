import { collection, doc, getDocs, query, setDoc, Unsubscribe, where } from 'firebase/firestore';
import { db } from '../firebase/config';
import { UserRole } from '../types';
import { logAuditEvent } from './dbService';
import { docsByFieldDesc, listenCollection } from './liveQuery';

/**
 * Bordereaux de versement d’acompte provisionnel, DGI portal — filed from the
 * ACOMPTE subtab's "Nouvelle déclaration" card and counted on its
 * "Déclarations enregistrées" card. A bordereau is final once saved: the
 * Firestore rules allow create and read only. The Accountant tab lists them
 * with the other declarations: "Fill in declaration" records the payment
 * (récépissé), then "Confirm payment" its reference.
 */
export const DGI_ACOMPTE_DECLARATIONS_COLLECTION = 'dgiAcompteDeclarations';

/** The payment methods of the ACOMPTE bordereau. */
export const DGI_ACOMPTE_MODES_PAIEMENT = ['Chèque certifié', 'Virement', 'Autres'] as const;

export interface DgiAcompteDeclaration {
  id: string;
  /** The taxpayer's id — the Tax Payer Profile and the Accountant find a taxpayer's bordereaux by it. */
  contribuableId: string;
  contribuableName: string;
  contribuableNif?: string;
  /** Avenue, quartier, commune — as shown under the taxpayer on the card. */
  contribuableAdresse?: string;
  /** II. CALCUL DE L'IMPÔT — 1. Impôt dû au titre de l’exercice précédent, to the cent. */
  impotPrecedent: number;
  /** II. CALCUL DE L'IMPÔT — 2. Acompte dû = 20 % of line 1, to the cent. */
  acompteDu: number;
  /** III. MODE DE PAIEMENT — Chèque certifié, Virement or Autres. */
  modePaiement: string;
  /** III. Montant payé, as typed on the card, to the cent. */
  montantPaye: number;
  createdAt: string;
  createdByUid?: string;
  createdByName?: string;
}

export type DgiAcompteInput = {
  contribuableId: string;
  contribuableName: string;
  contribuableNif: string;
  contribuableAdresse: string;
  impotPrecedent: number;
  modePaiement: string;
  montantPaye: number;
};

const cents = (n: number) => Math.round(n * 100) / 100;

/** Acompte dû = 20 % of line 1, to the cent (NaN until line 1 is a figure). */
export function acompteDuOf(impotPrecedent: number): number {
  return Number.isFinite(impotPrecedent) ? Math.round(impotPrecedent * 20) / 100 : NaN;
}

export async function saveDgiAcompteDeclaration(
  input: DgiAcompteInput,
  actor: { uid: string; displayName: string; role: UserRole }
): Promise<DgiAcompteDeclaration> {
  if (!input.contribuableId) throw new Error('Choisissez le contribuable.');
  if (!Number.isFinite(input.impotPrecedent) || input.impotPrecedent < 0) {
    throw new Error('Saisissez l’impôt dû au titre de l’exercice précédent.');
  }
  if (!(DGI_ACOMPTE_MODES_PAIEMENT as readonly string[]).includes(input.modePaiement)) {
    throw new Error('Choisissez le mode de paiement.');
  }
  if (!Number.isFinite(input.montantPaye) || input.montantPaye < 0) throw new Error('Saisissez un montant payé valide.');

  const ref = doc(collection(db, DGI_ACOMPTE_DECLARATIONS_COLLECTION));
  const record: DgiAcompteDeclaration = {
    id: ref.id,
    contribuableId: input.contribuableId,
    contribuableName: input.contribuableName || '',
    contribuableNif: input.contribuableNif || '',
    contribuableAdresse: input.contribuableAdresse || '',
    impotPrecedent: cents(input.impotPrecedent),
    acompteDu: acompteDuOf(cents(input.impotPrecedent)),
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
    'FILL_DGI_ACOMPTE_DECLARATION',
    'RevenueDeclaration',
    record.id,
    `Bordereau d’acompte provisionnel enregistré — ${record.contribuableName} : impôt de l’exercice précédent ${record.impotPrecedent}, acompte dû ${record.acompteDu}, ${record.modePaiement}, montant payé ${record.montantPaye}.`,
    null,
    { ...record }
  ).catch(() => {});

  return record;
}

/** Live list of saved bordereaux, newest first. */
export function subscribeToDgiAcompteDeclarations(
  onData: (rows: DgiAcompteDeclaration[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return listenCollection(
    {
      key: DGI_ACOMPTE_DECLARATIONS_COLLECTION,
      shared: true,
      sharedQuery: () => collection(db, DGI_ACOMPTE_DECLARATIONS_COLLECTION),
      directQuery: () => query(collection(db, DGI_ACOMPTE_DECLARATIONS_COLLECTION)),
      order: (s) => docsByFieldDesc(s, 'createdAt'),
    },
    (snap) => onData(snap.docs.map((d) => ({ ...(d.data() as DgiAcompteDeclaration), id: d.id }))),
    (err) => {
      console.warn('[DgiAcompte] Listener error:', err);
      if (onError) onError(err);
      onData([]);
    }
  );
}

// ── Payments (Accountant tab → "Fill in declaration") ────────────────────────

/**
 * The payments of the ACOMPTE bordereaux, filed from the Accountant tab's
 * "Fill in declaration" card: one per bordereau, final once saved (create and
 * read only), filed under a derived id so a second payment of the same
 * bordereau is an update the rules refuse. The amount paid is the bordereau's
 * Montant payé; the payment is proven by its récépissé (N° and date).
 */
export const DGI_ACOMPTE_PAIEMENTS_COLLECTION = 'dgiAcomptePaiements';

export interface DgiAcomptePaiement {
  id: string;
  declarationId: string;
  contribuableId: string;
  contribuableName: string;
  contribuableNif: string;
  contribuableAdresse?: string;
  modePaiement: string;
  /** Montant payé — the bordereau's, copied when paid. */
  montantPaye: number;
  /** N° du récépissé. */
  numeroRecepisse: string;
  /** Date du récépissé, yyyy-mm-dd. */
  dateRecepisse: string;
  createdAt: string;
  createdByUid: string;
  createdByName: string;
}

export type DgiAcomptePaiementInput = Pick<
  DgiAcomptePaiement,
  | 'declarationId'
  | 'contribuableId'
  | 'contribuableName'
  | 'contribuableNif'
  | 'contribuableAdresse'
  | 'modePaiement'
  | 'montantPaye'
  | 'numeroRecepisse'
  | 'dateRecepisse'
>;

/** The document an ACOMPTE payment is filed under: one per bordereau. */
export function dgiAcomptePaiementDocId(declarationId: string): string {
  return `paid_${declarationId}`;
}

export async function saveDgiAcomptePaiement(
  input: DgiAcomptePaiementInput,
  actor: { uid: string; displayName: string; role: UserRole }
): Promise<DgiAcomptePaiement> {
  const clean = (v: string) => (v || '').trim().replace(/\s+/g, ' ');
  if (!input.contribuableId) throw new Error('Choisissez le contribuable.');
  if (!input.declarationId) throw new Error('Choisissez la déclaration payée.');
  if (!clean(input.modePaiement)) throw new Error('Choisissez le mode de paiement.');
  if (!Number.isFinite(input.montantPaye) || input.montantPaye < 0) throw new Error('Le montant de la déclaration est introuvable.');
  if (!clean(input.numeroRecepisse)) throw new Error('Saisissez le numéro du récépissé.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dateRecepisse)) throw new Error('Saisissez la date du récépissé.');

  const paid = await getDocs(
    query(collection(db, DGI_ACOMPTE_PAIEMENTS_COLLECTION), where('declarationId', '==', input.declarationId))
  );
  if (paid.docs.length > 0) throw new Error('Cette déclaration a déjà été réglée par un paiement.');

  const ref = doc(db, DGI_ACOMPTE_PAIEMENTS_COLLECTION, dgiAcomptePaiementDocId(input.declarationId));
  const record: DgiAcomptePaiement = {
    id: ref.id,
    declarationId: input.declarationId,
    contribuableId: input.contribuableId,
    contribuableName: input.contribuableName || '',
    contribuableNif: input.contribuableNif || '',
    contribuableAdresse: input.contribuableAdresse || '',
    modePaiement: clean(input.modePaiement),
    montantPaye: cents(input.montantPaye),
    numeroRecepisse: clean(input.numeroRecepisse),
    dateRecepisse: input.dateRecepisse,
    createdAt: new Date().toISOString(),
    createdByUid: actor.uid,
    createdByName: actor.displayName,
  };
  await setDoc(ref, record);

  await logAuditEvent(
    actor.uid,
    actor.displayName,
    actor.role,
    'FILL_DGI_ACOMPTE_PAIEMENT',
    'RevenueDeclaration',
    record.id,
    `Paiement ACOMPTE enregistré — ${record.contribuableName} : ${record.modePaiement}, récépissé ${record.numeroRecepisse} du ${record.dateRecepisse}, montant ${record.montantPaye}.`,
    null,
    { ...record }
  ).catch(() => {});

  return record;
}

/** Live list of saved ACOMPTE payments, newest first. */
export function subscribeToDgiAcomptePaiements(
  onData: (rows: DgiAcomptePaiement[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return listenCollection(
    {
      key: DGI_ACOMPTE_PAIEMENTS_COLLECTION,
      shared: true,
      sharedQuery: () => collection(db, DGI_ACOMPTE_PAIEMENTS_COLLECTION),
      directQuery: () => query(collection(db, DGI_ACOMPTE_PAIEMENTS_COLLECTION)),
      order: (s) => docsByFieldDesc(s, 'createdAt'),
    },
    (snap) => onData(snap.docs.map((d) => ({ ...(d.data() as DgiAcomptePaiement), id: d.id }))),
    (err) => {
      console.warn('[DgiAcomptePaiement] Listener error:', err);
      if (onError) onError(err);
      onData([]);
    }
  );
}
