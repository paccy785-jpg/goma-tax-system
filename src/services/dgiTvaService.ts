import { collection, doc, getDocs, query, setDoc, Unsubscribe, where } from 'firebase/firestore';
import { db } from '../firebase/config';
import { UserRole } from '../types';
import { logAuditEvent } from './dbService';
import { docsByFieldDesc, listenCollection } from './liveQuery';
import { dgiPeriode } from '../utils/dgiRecords';

/**
 * TVA (taxe sur la valeur ajoutée) of the DGI portal.
 *
 * - Declarations, filed from the Declarations tab's "Nouvelle déclaration"
 *   card: one per taxpayer and month (Mois + Année).
 * - Payments, filed from the Accountant tab's "Fill in declaration" card: one
 *   per declaration; the amount paid is the declaration's "TVA nette à verser".
 *
 * Both are final once saved — the Firestore rules allow create and read only —
 * so each is filed under a derived id: a second declaration for the same month,
 * or a second payment of the same declaration, would be an update, which the
 * rules refuse. A second one could not be corrected or withdrawn, and would
 * count the tax twice in every total.
 */
export const DGI_TVA_DECLARATIONS_COLLECTION = 'dgiTvaDeclarations';
export const DGI_TVA_PAIEMENTS_COLLECTION = 'dgiTvaPaiements';

/** One line of a section of the card: the item chosen and its e, f, g. */
export interface DgiTvaLigne {
  /** Position of the item in its list (some wordings repeat). */
  index: number;
  libelle: string;
  /** importation (e). */
  importation: number | null;
  /** Local (f). */
  local: number | null;
  /** Total (g) = e + f. */
  total: number;
}

export interface DgiTvaDeclaration {
  id: string;
  contribuableId: string;
  contribuableName: string;
  contribuableNif: string;
  contribuableAdresse?: string;
  /** "Mois": 1 (Janvier) to 12 (Décembre). */
  mois: number;
  annee: number;
  /** yyyy-mm, from the two above. */
  periode: string;
  /** OPERATIONS REALISEES — its position in the list and its wording. */
  operationIndex: number;
  operation: string;
  /** Chiffre d'affaires (a). */
  chiffreAffaires: number;
  /** Taux TVA (a1), in percent. */
  tauxTva: number;
  /** TVA collectée (b) = a × a1, to the cent. */
  tvaCollectee: number;
  /** PRESTATIONS REÇUES DES PRESTATAIRES NON ETABLIS EN RDC, when chosen. */
  prestationNonEtabli?: { libelle: string; montantFactures: number | null; tvaCollectee: number | null } | null;
  /** DEDUCTIONS/Taxe sur, REGULATIONS, CALCUL DE L'IMPÔT — the items filled in. */
  deductions: DgiTvaLigne[];
  regularisations: DgiTvaLigne[];
  calculImpot: DgiTvaLigne[];
  /** Total (g) of "TVA nette à verser" (CALCUL DE L'IMPÔT) — what the accountant collects. */
  tvaNetteAVerser: number | null;
  createdAt: string;
  createdByUid: string;
  createdByName: string;
}

export type DgiTvaDeclarationInput = Omit<DgiTvaDeclaration, 'id' | 'periode' | 'createdAt' | 'createdByUid' | 'createdByName'>;

export interface DgiTvaPaiement {
  id: string;
  declarationId: string;
  contribuableId: string;
  contribuableName: string;
  contribuableNif: string;
  contribuableAdresse?: string;
  /** The month paid, copied from the declaration: yyyy-mm. */
  periode: string;
  modePaiement: string;
  /** Montant payé — the declaration's "TVA nette à verser", copied when paid. */
  montantPaye: number;
  numeroRecepisse: string;
  /** yyyy-mm-dd. */
  dateRecepisse: string;
  createdAt: string;
  createdByUid: string;
  createdByName: string;
}

export type DgiTvaPaiementInput = Pick<
  DgiTvaPaiement,
  'declarationId' | 'contribuableId' | 'contribuableName' | 'contribuableNif' | 'contribuableAdresse' | 'periode' | 'modePaiement' | 'montantPaye' | 'numeroRecepisse' | 'dateRecepisse'
>;

type Actor = { uid: string; displayName: string; role: UserRole };

/** The document a TVA declaration is filed under: one per taxpayer and month. */
export function dgiTvaDeclarationDocId(contribuableId: string, periode: string): string {
  return `tva_${contribuableId}_${periode}`;
}

/** The document a TVA payment is filed under: one per declaration. */
export function dgiTvaPaiementDocId(declarationId: string): string {
  return `paid_${declarationId}`;
}

const cents = (n: number) => Math.round(n * 100) / 100;
const isFigure = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
const clean = (v: string) => (v || '').trim().replace(/\s+/g, ' ');

/** The "TVA nette à verser" line of CALCUL DE L'IMPÔT: the first item of that list. */
export const TVA_NETTE_INDEX = 0;

export async function saveDgiTvaDeclaration(input: DgiTvaDeclarationInput, actor: Actor): Promise<DgiTvaDeclaration> {
  if (!input.contribuableId) throw new Error('Choisissez le contribuable.');
  if (!Number.isInteger(input.mois) || input.mois < 1 || input.mois > 12) throw new Error('Choisissez le mois.');
  if (!Number.isInteger(input.annee) || input.annee < 1900) throw new Error('Choisissez l’année.');
  if (!Number.isInteger(input.operationIndex) || input.operationIndex < 0 || !input.operation) {
    throw new Error('Choisissez l’opération réalisée.');
  }
  if (!isFigure(input.chiffreAffaires)) throw new Error('Saisissez un chiffre d’affaires valide.');
  if (!isFigure(input.tauxTva) || input.tauxTva > 100) throw new Error('Saisissez un taux de TVA valide (0 à 100 %).');
  const lines = [...input.deductions, ...input.regularisations, ...input.calculImpot];
  for (const l of lines) {
    if (!isFigure(l.total) || (l.importation !== null && !isFigure(l.importation)) || (l.local !== null && !isFigure(l.local))) {
      throw new Error('Un montant saisi est invalide.');
    }
  }
  const p = input.prestationNonEtabli;
  if (p && ((p.montantFactures !== null && !isFigure(p.montantFactures)) || (p.tvaCollectee !== null && !isFigure(p.tvaCollectee)))) {
    throw new Error('Le montant des factures est invalide.');
  }

  const periode = dgiPeriode(input.annee, input.mois);
  const existing = await getDocs(
    query(collection(db, DGI_TVA_DECLARATIONS_COLLECTION), where('contribuableId', '==', input.contribuableId))
  );
  if (existing.docs.some((d) => (d.data() as DgiTvaDeclaration).periode === periode)) {
    throw new Error(`Une déclaration de TVA existe déjà pour ce contribuable pour la période ${periode.slice(5)}/${periode.slice(0, 4)}.`);
  }

  const id = dgiTvaDeclarationDocId(input.contribuableId, periode);
  const ref = doc(db, DGI_TVA_DECLARATIONS_COLLECTION, id);
  const line = (l: DgiTvaLigne): DgiTvaLigne => ({
    index: l.index,
    libelle: l.libelle,
    importation: l.importation === null ? null : cents(l.importation),
    local: l.local === null ? null : cents(l.local),
    total: cents(l.total),
  });
  const calculImpot = input.calculImpot.map(line);
  const nette = calculImpot.find((l) => l.index === TVA_NETTE_INDEX);
  const record: DgiTvaDeclaration = {
    id,
    contribuableId: input.contribuableId,
    contribuableName: input.contribuableName || '',
    contribuableNif: input.contribuableNif || '',
    contribuableAdresse: input.contribuableAdresse || '',
    mois: input.mois,
    annee: input.annee,
    periode,
    operationIndex: input.operationIndex,
    operation: input.operation,
    chiffreAffaires: cents(input.chiffreAffaires),
    tauxTva: input.tauxTva,
    // b = a × a1 %, to the cent — worked out here, not trusted from the card.
    tvaCollectee: Math.round(input.chiffreAffaires * input.tauxTva) / 100,
    prestationNonEtabli: p
      ? {
          libelle: p.libelle,
          montantFactures: p.montantFactures === null ? null : cents(p.montantFactures),
          tvaCollectee: p.tvaCollectee === null ? null : cents(p.tvaCollectee),
        }
      : null,
    deductions: input.deductions.map(line),
    regularisations: input.regularisations.map(line),
    calculImpot,
    tvaNetteAVerser: nette ? nette.total : null,
    createdAt: new Date().toISOString(),
    createdByUid: actor.uid,
    createdByName: actor.displayName,
  };
  await setDoc(ref, record);

  await logAuditEvent(
    actor.uid,
    actor.displayName,
    actor.role,
    'CREATE_DGI_TVA_DECLARATION',
    'RevenueDeclaration',
    record.id,
    `Déclaration de TVA enregistrée — ${record.contribuableName}, ${periode.slice(5)}/${periode.slice(0, 4)} : ${record.operation}, TVA collectée ${record.tvaCollectee}.`,
    null,
    { ...record }
  ).catch(() => {});

  return record;
}

export async function saveDgiTvaPaiement(input: DgiTvaPaiementInput, actor: Actor): Promise<DgiTvaPaiement> {
  if (!input.contribuableId) throw new Error('Choisissez le contribuable.');
  if (!input.declarationId) throw new Error('Choisissez la déclaration payée.');
  if (!clean(input.modePaiement)) throw new Error('Choisissez le mode de paiement.');
  if (!isFigure(input.montantPaye)) throw new Error('Le montant de la déclaration est introuvable.');
  if (!clean(input.numeroRecepisse)) throw new Error('Saisissez le numéro du récépissé.');
  if (!isDay(input.dateRecepisse)) throw new Error('Saisissez la date du récépissé.');

  const paid = await getDocs(
    query(collection(db, DGI_TVA_PAIEMENTS_COLLECTION), where('declarationId', '==', input.declarationId))
  );
  if (paid.docs.length > 0) throw new Error('Cette déclaration a déjà été réglée par un paiement.');

  const id = dgiTvaPaiementDocId(input.declarationId);
  const ref = doc(db, DGI_TVA_PAIEMENTS_COLLECTION, id);
  const record: DgiTvaPaiement = {
    id,
    declarationId: input.declarationId,
    contribuableId: input.contribuableId,
    contribuableName: input.contribuableName || '',
    contribuableNif: input.contribuableNif || '',
    contribuableAdresse: input.contribuableAdresse || '',
    periode: input.periode,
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
    'FILL_DGI_TVA_PAIEMENT',
    'RevenueDeclaration',
    record.id,
    `Paiement de TVA enregistré — ${record.contribuableName} : ${record.modePaiement}, récépissé ${record.numeroRecepisse}, montant ${record.montantPaye}.`,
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

/** Live list of saved TVA declarations, newest first. */
export function subscribeToDgiTvaDeclarations(
  onData: (rows: DgiTvaDeclaration[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return subscribe<DgiTvaDeclaration>(DGI_TVA_DECLARATIONS_COLLECTION, 'DgiTva', onData, onError);
}

/** Live list of saved TVA payments, newest first. */
export function subscribeToDgiTvaPaiements(
  onData: (rows: DgiTvaPaiement[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return subscribe<DgiTvaPaiement>(DGI_TVA_PAIEMENTS_COLLECTION, 'DgiTvaPaiement', onData, onError);
}

/** The declarations no payment has settled yet. */
export function unpaidDeclarations<T extends { id: string }>(declarations: T[], paiements: { declarationId?: string }[]): T[] {
  const paid = new Set(paiements.map((p) => p.declarationId).filter(Boolean));
  return declarations.filter((d) => !paid.has(d.id));
}
