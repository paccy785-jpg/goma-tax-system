import { collection, doc, getDocs, query, setDoc, Unsubscribe, where } from 'firebase/firestore';
import { db } from '../firebase/config';
import { UserRole } from '../types';
import { logAuditEvent } from './dbService';
import { docsByFieldDesc, listenCollection } from './liveQuery';

/**
 * Declarations of the IBP of small enterprises ("DECLARATION DE IBP A CHARGE
 * DES PETITES ENTREPRISES"), filed from the Declarations tab. A declaration
 * is final once saved — the Firestore rules allow create and read only — so
 * its document id is derived from the taxpayer and the year (Année): one
 * declaration per taxpayer and year.
 *
 * The Accountant tab reads these declarations to fill in the "Montant payé"
 * of its IBP-PE table: the total amount due is the one the declaration
 * worked out (the sum of its two quotités).
 */
export const DGI_IBP_PETITES_COLLECTION = 'dgiIbpPetitesDeclarations';

/** The two activities the card offers — the same list as the Declarations tab. */
export const DGI_IBP_PETITES_NATURES = ['Ventes', 'Prestations de services'] as const;
export type DgiIbpPetitesNature = (typeof DGI_IBP_PETITES_NATURES)[number];

export interface DgiIbpPetiteDeclaration {
  id: string;
  contribuableId: string;
  contribuableName: string;
  contribuableNif: string;
  /** Avenue, quartier, commune — as shown under the taxpayer on the card. */
  contribuableAdresse?: string;
  /**
   * "Année" — the year the declaration is for. Absent on the declarations
   * saved before the card asked for it.
   */
  annee?: number;
  /** "Nature d'activités": Ventes or Prestations de services. */
  natureActivite: DgiIbpPetitesNature;
  /** (a) Chiffre d'affaires. */
  chiffreAffaires: number;
  /** (b) Taux, in percent (1 for Ventes, 2 for Prestations de services). */
  taux: number;
  /** c = (a) × (b), to the cent. */
  impotDu: number;
  /** d = (c × 60%), to the cent. */
  quotite60: number;
  /** e = (c × 40%), to the cent. */
  quotite40: number;
  /** Montant payé = d + e, to the cent — the total amount due. */
  montantPaye: number;
  createdAt: string;
  createdByUid: string;
  createdByName: string;
}

export type DgiIbpPetiteDeclarationInput = Pick<
  DgiIbpPetiteDeclaration,
  | 'contribuableId'
  | 'contribuableName'
  | 'contribuableNif'
  | 'contribuableAdresse'
  | 'annee'
  | 'natureActivite'
  | 'chiffreAffaires'
  | 'taux'
  | 'impotDu'
  | 'quotite60'
  | 'quotite40'
  | 'montantPaye'
>;

/** The document a declaration is filed under: one per taxpayer and year. */
export function dgiIbpPetiteDocId(contribuableId: string, annee: number): string {
  return `ibpPe_${contribuableId}_${annee}`;
}

/** True when the taxpayer already has a declaration for that year. */
export function hasIbpPetiteForYear(
  declarations: Pick<DgiIbpPetiteDeclaration, 'contribuableId' | 'annee'>[],
  contribuableId: string,
  annee: number
): boolean {
  return declarations.some((d) => d.contribuableId === contribuableId && d.annee === annee);
}

const cents = (n: number) => Math.round(n * 100) / 100;

export async function saveDgiIbpPetiteDeclaration(
  input: DgiIbpPetiteDeclarationInput,
  actor: { uid: string; displayName: string; role: UserRole }
): Promise<DgiIbpPetiteDeclaration> {
  if (!input.contribuableId) throw new Error('Choisissez le contribuable.');
  const annee = input.annee;
  if (annee === undefined || !Number.isInteger(annee) || annee < 1900) throw new Error('Choisissez l’année.');
  if (!DGI_IBP_PETITES_NATURES.includes(input.natureActivite)) {
    throw new Error('Choisissez la nature d’activités.');
  }
  if (!Number.isFinite(input.chiffreAffaires) || input.chiffreAffaires < 0) {
    throw new Error('Saisissez un chiffre d’affaires valide.');
  }
  for (const n of [input.taux, input.impotDu, input.quotite60, input.quotite40, input.montantPaye]) {
    if (!Number.isFinite(n) || n < 0) throw new Error('Le calcul de l’impôt est introuvable.');
  }

  // One declaration per taxpayer and year. A saved declaration is final — the
  // rules allow create and read only — so a second one for the same year
  // cannot be corrected or withdrawn: it would add the tax a second time to
  // every total. The card is filed under a derived id (taxpayer + year), so
  // the database refuses the second write too.
  const existing = await getDocs(
    query(collection(db, DGI_IBP_PETITES_COLLECTION), where('contribuableId', '==', input.contribuableId))
  );
  if (hasIbpPetiteForYear(existing.docs.map((d) => d.data() as DgiIbpPetiteDeclaration), input.contribuableId, annee)) {
    throw new Error(`Une déclaration IBP-PE existe déjà pour ce contribuable pour l’année ${annee}.`);
  }

  const ref = doc(db, DGI_IBP_PETITES_COLLECTION, dgiIbpPetiteDocId(input.contribuableId, annee));
  const record: DgiIbpPetiteDeclaration = {
    id: ref.id,
    contribuableId: input.contribuableId,
    contribuableName: input.contribuableName || '',
    contribuableNif: input.contribuableNif || '',
    contribuableAdresse: input.contribuableAdresse || '',
    annee,
    natureActivite: input.natureActivite,
    chiffreAffaires: cents(input.chiffreAffaires),
    taux: input.taux,
    impotDu: cents(input.impotDu),
    quotite60: cents(input.quotite60),
    quotite40: cents(input.quotite40),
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
    'FILL_DGI_IBP_PETITES_DECLARATION',
    'RevenueDeclaration',
    record.id,
    `Déclaration IBP-PE remplie — ${record.contribuableName}, année ${annee} : ${record.natureActivite}, montant payé ${record.montantPaye}.`,
    null,
    { ...record }
  ).catch(() => {});

  return record;
}

/** Live list of saved IBP-PE declarations, newest first. */
export function subscribeToDgiIbpPetitesDeclarations(
  onData: (rows: DgiIbpPetiteDeclaration[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return listenCollection(
    {
      key: DGI_IBP_PETITES_COLLECTION,
      shared: true,
      sharedQuery: () => collection(db, DGI_IBP_PETITES_COLLECTION),
      directQuery: () => query(collection(db, DGI_IBP_PETITES_COLLECTION)),
      order: (s) => docsByFieldDesc(s, 'createdAt'),
    },
    (snap) => onData(snap.docs.map((d) => ({ ...(d.data() as DgiIbpPetiteDeclaration), id: d.id }))),
    (err) => {
      console.warn('[DgiIbpPetites] Listener error:', err);
      if (onError) onError(err);
      onData([]);
    }
  );
}
