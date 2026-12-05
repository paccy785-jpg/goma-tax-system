import { collection, doc, getDocs, query, setDoc, Unsubscribe, where } from 'firebase/firestore';
import { db } from '../firebase/config';
import { UserRole } from '../types';
import { logAuditEvent } from './dbService';
import { docsByFieldDesc, listenCollection } from './liveQuery';

/**
 * IBP (impôt sur les bénéfices et profits) of the large and medium
 * enterprises, DGI portal.
 *
 * - Declarations, filed from the Declarations tab's "Fill in declaration"
 *   card: one per taxpayer and year (Année).
 * - Payments, filed from the Accountant tab's "Fill in declaration" card: one
 *   per declaration; the amount is typed, pre-filled with SOLDE A PAYER.
 *
 * Both are final once saved — the Firestore rules allow create and read only —
 * so each is filed under a derived id: a second declaration for the same year,
 * or a second payment of the same declaration, would be an update, which the
 * rules refuse.
 */
export const DGI_IBP_DECLARATIONS_COLLECTION = 'dgiIbpDeclarations';
export const DGI_IBP_PAIEMENTS_COLLECTION = 'dgiIbpPaiements';

/** The figures of the card, as saved (null = left empty). */
export const DGI_IBP_FIGURE_KEYS = [
  'chiffreAffaires',
  'beneficeImposable',
  'perteFiscale',
  'impotDroitCommun',
  'impotRegimeMinier',
  'impotMinimum',
  'impotAutres',
  'acompte1',
  'acompte2',
  'acompte3',
  'acomptesSousTotal',
  'soldeAPayer',
  'tropPercu',
] as const;
export type DgiIbpFigureKey = (typeof DGI_IBP_FIGURE_KEYS)[number];

export interface DgiIbpDeclaration {
  id: string;
  contribuableId: string;
  contribuableName: string;
  contribuableNif: string;
  contribuableAdresse?: string;
  /** "Année" — the year declared. */
  annee: number;
  figures: Record<DgiIbpFigureKey, number | null>;
  createdAt: string;
  createdByUid: string;
  createdByName: string;
}

export type DgiIbpDeclarationInput = Pick<
  DgiIbpDeclaration,
  'contribuableId' | 'contribuableName' | 'contribuableNif' | 'contribuableAdresse' | 'annee' | 'figures'
>;

/** The IBP card's MODE DE PAIEMENT choices, in the order given. */
export const DGI_IBP_MODES_PAIEMENT = ['Espèces', 'Avis de certification', 'Chèque certifié', 'Virement', 'Crédit d’impôt'] as const;

export interface DgiIbpPaiement {
  id: string;
  declarationId: string;
  contribuableId: string;
  contribuableName: string;
  contribuableNif: string;
  contribuableAdresse?: string;
  /** The year paid, copied from the declaration. */
  annee: number;
  modePaiement: string;
  /** Montant payé, as typed (pre-filled with the declaration's SOLDE A PAYER). */
  montantPaye: number;
  /** RESERVE A L'ADMINISTRATION. */
  numeroAttestation: string;
  /** yyyy-mm-dd. */
  dateDepot: string;
  createdAt: string;
  createdByUid: string;
  createdByName: string;
}

export type DgiIbpPaiementInput = Pick<
  DgiIbpPaiement,
  'declarationId' | 'contribuableId' | 'contribuableName' | 'contribuableNif' | 'contribuableAdresse' | 'annee' | 'modePaiement' | 'montantPaye' | 'numeroAttestation' | 'dateDepot'
>;

type Actor = { uid: string; displayName: string; role: UserRole };

/** The document an IBP declaration is filed under: one per taxpayer and year. */
export function dgiIbpDeclarationDocId(contribuableId: string, annee: number): string {
  return `ibp_${contribuableId}_${annee}`;
}

/** The document an IBP payment is filed under: one per declaration. */
export function dgiIbpPaiementDocId(declarationId: string): string {
  return `paid_${declarationId}`;
}

const cents = (n: number) => Math.round(n * 100) / 100;
const isFigure = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
const clean = (v: string) => (v || '').trim().replace(/\s+/g, ' ');

export async function saveDgiIbpDeclaration(input: DgiIbpDeclarationInput, actor: Actor): Promise<DgiIbpDeclaration> {
  if (!input.contribuableId) throw new Error('Choisissez le contribuable.');
  if (!Number.isInteger(input.annee) || input.annee < 1900) throw new Error('Choisissez l’année.');
  const figures = {} as Record<DgiIbpFigureKey, number | null>;
  for (const k of DGI_IBP_FIGURE_KEYS) {
    const v = input.figures[k];
    if (v === null || v === undefined) figures[k] = null;
    else if (!isFigure(v)) throw new Error('Un montant saisi est invalide.');
    else figures[k] = cents(v);
  }
  if (figures.chiffreAffaires === null) throw new Error('Saisissez le chiffre d’affaires.');
  // SOUS-TOTAL (a)+(b)+(c) is worked out here from the three acomptes, not
  // trusted from the card.
  const acomptes = [figures.acompte1, figures.acompte2, figures.acompte3].filter((n): n is number => n !== null);
  figures.acomptesSousTotal = acomptes.length ? cents(acomptes.reduce((s, n) => s + n, 0)) : null;

  const existing = await getDocs(
    query(collection(db, DGI_IBP_DECLARATIONS_COLLECTION), where('contribuableId', '==', input.contribuableId))
  );
  if (existing.docs.some((d) => (d.data() as DgiIbpDeclaration).annee === input.annee)) {
    throw new Error(`Une déclaration IBP existe déjà pour ce contribuable pour l’année ${input.annee}.`);
  }

  const id = dgiIbpDeclarationDocId(input.contribuableId, input.annee);
  const ref = doc(db, DGI_IBP_DECLARATIONS_COLLECTION, id);
  const record: DgiIbpDeclaration = {
    id,
    contribuableId: input.contribuableId,
    contribuableName: input.contribuableName || '',
    contribuableNif: input.contribuableNif || '',
    contribuableAdresse: input.contribuableAdresse || '',
    annee: input.annee,
    figures,
    createdAt: new Date().toISOString(),
    createdByUid: actor.uid,
    createdByName: actor.displayName,
  };
  await setDoc(ref, record);

  await logAuditEvent(
    actor.uid,
    actor.displayName,
    actor.role,
    'CREATE_DGI_IBP_DECLARATION',
    'RevenueDeclaration',
    record.id,
    `Déclaration IBP enregistrée — ${record.contribuableName}, année ${record.annee} : chiffre d’affaires ${figures.chiffreAffaires}, solde à payer ${figures.soldeAPayer ?? '—'}.`,
    null,
    { ...record }
  ).catch(() => {});

  return record;
}

export async function saveDgiIbpPaiement(input: DgiIbpPaiementInput, actor: Actor): Promise<DgiIbpPaiement> {
  if (!input.contribuableId) throw new Error('Choisissez le contribuable.');
  if (!input.declarationId) throw new Error('Choisissez la déclaration payée.');
  if (!(DGI_IBP_MODES_PAIEMENT as readonly string[]).includes(input.modePaiement)) {
    throw new Error('Choisissez le mode de paiement.');
  }
  if (!isFigure(input.montantPaye)) throw new Error('Saisissez un montant payé valide.');
  if (!clean(input.numeroAttestation)) throw new Error('Saisissez le numéro de l’attestation de paiement.');
  if (!isDay(input.dateDepot)) throw new Error('Saisissez la date de dépôt de la déclaration.');

  const paid = await getDocs(
    query(collection(db, DGI_IBP_PAIEMENTS_COLLECTION), where('declarationId', '==', input.declarationId))
  );
  if (paid.docs.length > 0) throw new Error('Cette déclaration a déjà été réglée par un paiement.');

  const id = dgiIbpPaiementDocId(input.declarationId);
  const ref = doc(db, DGI_IBP_PAIEMENTS_COLLECTION, id);
  const record: DgiIbpPaiement = {
    id,
    declarationId: input.declarationId,
    contribuableId: input.contribuableId,
    contribuableName: input.contribuableName || '',
    contribuableNif: input.contribuableNif || '',
    contribuableAdresse: input.contribuableAdresse || '',
    annee: input.annee,
    modePaiement: input.modePaiement,
    montantPaye: cents(input.montantPaye),
    numeroAttestation: clean(input.numeroAttestation),
    dateDepot: input.dateDepot,
    createdAt: new Date().toISOString(),
    createdByUid: actor.uid,
    createdByName: actor.displayName,
  };
  await setDoc(ref, record);

  await logAuditEvent(
    actor.uid,
    actor.displayName,
    actor.role,
    'FILL_DGI_IBP_PAIEMENT',
    'RevenueDeclaration',
    record.id,
    `Paiement IBP enregistré — ${record.contribuableName}, année ${record.annee} : ${record.modePaiement}, attestation ${record.numeroAttestation}, montant ${record.montantPaye}.`,
    null,
    { ...record }
  ).catch(() => {});

  return record;
}

function subscribe<T extends { id: string }>(
  collectionName: string,
  label: string,
  onData: (rows: T[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return listenCollection(
    {
      key: collectionName,
      shared: true,
      sharedQuery: () => collection(db, collectionName),
      directQuery: () => query(collection(db, collectionName)),
      order: (s) => docsByFieldDesc(s, 'createdAt'),
    },
    (snap) => onData(snap.docs.map((d) => ({ ...(d.data() as T), id: d.id }))),
    (err) => {
      console.warn(`[${label}] Listener error:`, err);
      if (onError) onError(err);
      onData([]);
    }
  );
}

/** Live list of saved IBP declarations, newest first. */
export function subscribeToDgiIbpDeclarations(
  onData: (rows: DgiIbpDeclaration[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return subscribe<DgiIbpDeclaration>(DGI_IBP_DECLARATIONS_COLLECTION, 'DgiIbp', onData, onError);
}

/** Live list of saved IBP payments, newest first. */
export function subscribeToDgiIbpPaiements(
  onData: (rows: DgiIbpPaiement[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return subscribe<DgiIbpPaiement>(DGI_IBP_PAIEMENTS_COLLECTION, 'DgiIbpPaiement', onData, onError);
}
