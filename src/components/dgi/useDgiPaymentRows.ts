import { useEffect, useMemo, useState } from 'react';
import { subscribeToBusinesses } from '../../services/dbService';
import type { Business } from '../../types';
import {
  moisLabel,
  subscribeToDgiCalculsImpot,
  type DgiCalculImpot,
  type MontantDevise,
} from '../../services/dgiCalculImpotService';
import {
  impotTotalDuOf,
  montantsPayesOf,
  subscribeToDgiDeclarations,
  type DgiDeclaration,
} from '../../services/dgiDeclarationService';
import {
  subscribeToDgiTvaDeclarations,
  subscribeToDgiTvaPaiements,
  type DgiTvaDeclaration,
  type DgiTvaPaiement,
} from '../../services/dgiTvaService';
import {
  subscribeToDgiIbpDeclarations,
  subscribeToDgiIbpPaiements,
  type DgiIbpDeclaration,
  type DgiIbpPaiement,
} from '../../services/dgiIbpService';
import {
  subscribeToDgiIbpPetitesDeclarations,
  subscribeToDgiIbpPetitesPaiements,
  type DgiIbpPetiteDeclaration,
  type DgiIbpPetitePaiement,
} from '../../services/dgiIbpPetitesService';
import {
  subscribeToDgiAcompteDeclarations,
  subscribeToDgiAcomptePaiements,
  type DgiAcompteDeclaration,
  type DgiAcomptePaiement,
} from '../../services/dgiAcompteService';
import {
  subscribeToDgiIbpMicroDeclarations,
  subscribeToDgiIbpMicroPaiements,
  type DgiIbpMicroDeclaration,
  type DgiIbpMicroPaiement,
} from '../../services/dgiIbpMicroService';
import {
  subscribeToDgiSoldeIbpPetitesDeclarations,
  subscribeToDgiSoldeIbpPetitesPaiements,
  type DgiSoldeIbpPetitesDeclaration,
  type DgiSoldeIbpPetitesPaiement,
} from '../../services/dgiSoldeIbpPetitesService';
import {
  dgiPaymentConfirmationId,
  subscribeToDgiPaymentConfirmations,
  type DgiPaymentConfirmation,
  type DgiPaymentKind,
} from '../../services/dgiPaymentConfirmationService';
import { latestCalculOf, unsettledCalculs } from '../../utils/dgiRecords';
import { formatMontant } from './DgiCalculImpotView';
import { fcText, tvaPeriodeLabel } from './DgiTvaIbpPaymentCards';

/**
 * The DGI portal's declarations and their payments, every tax together —
 * one source for the Accountant tab and the dashboard, so both always count
 * the same declarations the same way: a declaration is "to fill in" until the
 * accountant records its payment, "to confirm" until that payment is
 * confirmed with its reference, then "paid".
 */

/** The address shown under a taxpayer — the same line as on the cards. */
export const adresseOf = (b: Business) => [b.physicalAddress, b.quartier, b.commune].filter(Boolean).join(', ');

// ── One table for every declaration ──────────────────────────────────────────

/**
 * The four heads of tax, the ACOMPTE and SOLDE IBP-PE bordereaux and the IBP-MICRO declarations, each with its badge — so the declarations of all
 * four sit in one table and still read as different taxes. The official
 * titles stay in French in both languages.
 */
export const KIND_INFO: Record<DgiPaymentKind, { code: string; short: string; title: string; badge: string }> = {
  ipr: {
    code: 'IPR',
    short: 'Rémunérations',
    title: 'IMPÔTS PROFESSIONNEL ET EXCEPTIONNEL SUR LES RÉMUNÉRATIONS',
    badge: 'bg-navy/10 text-navy',
  },
  tva: { code: 'TVA', short: 'Valeur ajoutée', title: 'TAXE SUR LA VALEUR AJOUTEE', badge: 'bg-accent-soft text-accent-dark' },
  ibp: {
    code: 'IBP',
    short: 'Bénéfices — grandes et moyennes',
    title: 'IMPÔT SUR LES BENEFICES ET PROFITS A CHARGE DES GRANDES ET MOYENNES ENTREPRISES',
    badge: 'bg-sage/12 text-sage',
  },
  ibpPetites: {
    code: 'IBP-PE',
    short: 'Bénéfices — petites',
    title: 'DECLARATION DE IBP A CHARGE DES PETITES ENTREPRISES',
    badge: 'bg-warn/12 text-warn',
  },
  acompte: {
    code: 'ACOMPTE',
    short: 'Acompte provisionnel',
    title: 'BORDEREAU DE VERSEMENT D’ACOMPTE PROVISIONNEL',
    badge: 'bg-accent-dark/10 text-accent-dark',
  },
  soldeIbpPetites: {
    code: 'SOLDE IBP-PE',
    short: 'Solde — petites',
    title: 'BORDEREAU DE VERSEMENT DU SOLDE DE IBP A CHARGE DES PETITES ENTREPRISES',
    badge: 'bg-ink/10 text-ink',
  },
  ibpMicro: {
    code: 'IBP-MICRO',
    short: 'Forfait — micro',
    title: 'DECLARATION DE L’IMPOT FORFAITAIRE A CHARGE DES MICRO ESES EN MATIERE D’IBP',
    badge: 'bg-surface2 text-navy ring-1 ring-line',
  },
};
export const KINDS: DgiPaymentKind[] = ['ipr', 'tva', 'ibp', 'ibpPetites', 'acompte', 'soldeIbpPetites', 'ibpMicro'];

export type RowState = 'toFill' | 'toConfirm' | 'paid';

/** One declaration of the Accountant table (and of the dashboard), whatever its tax. */
export interface DgiPaymentRow {
  key: string;
  kind: DgiPaymentKind;
  /** The taxpayer's id on the roll (for the commune on the dashboard). */
  contribuableId: string;
  contribuableName: string;
  contribuableNif?: string;
  adresse?: string;
  /** What the declaration covers: the month of salaries, the TVA month, the year. */
  objet: string;
  /** When it was declared (ISO), for the order and the "Déclaré le" column. */
  declaredAt?: string;
  /** The amount to pay, as text — one line per currency for the IPR; in FC for the other taxes. */
  amountLines: string[];
  /**
   * The amount DECLARED as figures, one per currency (the IPR in CDF and/or
   * USD; every other tax in CDF, shown as FC) — the declaration's own amount
   * even once a payment is recorded (what was paid is paidMontants /
   * paidFigure). For totals kept tax by tax and currency by currency (Field
   * Agents → Taxpayer lookup). Empty when the declaration carries no amount.
   */
  dueMontants: MontantDevise[];
  /** The declaration itself, to open its "Fill in declaration" card. */
  ipr?: DgiCalculImpot;
  tva?: DgiTvaDeclaration;
  ibp?: DgiIbpDeclaration;
  ibpPetites?: DgiIbpPetiteDeclaration;
  acompte?: DgiAcompteDeclaration;
  soldeIbpPetites?: DgiSoldeIbpPetitesDeclaration;
  ibpMicro?: DgiIbpMicroDeclaration;
  /**
   * The payment the accountant filled in, once filled — with when it was
   * recorded and by whom (for Historique des paiements).
   */
  payment?: {
    id: string;
    declarationId?: string;
    piece: string;
    pieceDate?: string;
    mode?: string;
    recordedAt?: string;
    recordedBy?: string;
  };
  /**
   * What was paid, for totals: the IPR per currency (CDF and USD are never
   * added together); the TVA, IBP, IBP-PE, ACOMPTE, SOLDE IBP-PE and IBP-MICRO as the figure
   * declared, in Congolese francs (FC) — kept tax by tax.
   */
  paidMontants?: MontantDevise[];
  paidFigure?: number;
  confirmation?: DgiPaymentConfirmation;
  state: RowState;
}

/** Everything the rows are built from (the DGI database's own collections). */
export interface DgiPaymentData {
  taxpayers: Business[];
  calculs: DgiCalculImpot[];
  iprPaiements: DgiDeclaration[];
  tvaDecls: DgiTvaDeclaration[];
  tvaPaiements: DgiTvaPaiement[];
  ibpDecls: DgiIbpDeclaration[];
  ibpPaiements: DgiIbpPaiement[];
  pmeDecls: DgiIbpPetiteDeclaration[];
  pmePaiements: DgiIbpPetitePaiement[];
  acompteDecls: DgiAcompteDeclaration[];
  acomptePaiements: DgiAcomptePaiement[];
  soldeDecls: DgiSoldeIbpPetitesDeclaration[];
  soldePaiements: DgiSoldeIbpPetitesPaiement[];
  microDecls: DgiIbpMicroDeclaration[];
  microPaiements: DgiIbpMicroPaiement[];
  confirmations: DgiPaymentConfirmation[];
}

/** Every declaration (the four taxes, the ACOMPTE and SOLDE IBP-PE bordereaux, the IBP-MICRO declarations), with its payment state, newest first. */
export function buildDgiPaymentRows(input: DgiPaymentData): DgiPaymentRow[] {
  const { taxpayers, calculs, iprPaiements, tvaDecls, tvaPaiements, ibpDecls, ibpPaiements, pmeDecls, pmePaiements, acompteDecls, acomptePaiements, soldeDecls, soldePaiements, microDecls, microPaiements, confirmations } = input;
  const taxpayerById = new Map(taxpayers.map((b) => [b.id, b]));
  const confirmationById = new Map(confirmations.map((c) => [c.id, c]));
  const out: DgiPaymentRow[] = [];
  const stateOf = (kind: DgiPaymentKind, paymentId?: string) => {
    if (!paymentId) return { state: 'toFill' as RowState, confirmation: undefined };
    const confirmation = confirmationById.get(dgiPaymentConfirmationId(kind, paymentId));
    return { state: (confirmation ? 'paid' : 'toConfirm') as RowState, confirmation };
  };
  const adresseFor = (id: string, fallback?: string) => {
    const b = taxpayerById.get(id);
    return (b && adresseOf(b)) || fallback || '';
  };

  // IPR — a payment settles one Calcul d'impôt; a payment saved before that
  // link existed stands for its taxpayer's latest one (as everywhere else).
  const calculById = new Map(calculs.map((c) => [c.id, c]));
  const iprObjet = (c?: DgiCalculImpot) => (c ? `Salaires du mois de ${moisLabel(c.salairesMois)} ${c.annee}` : '—');
  for (const p of iprPaiements) {
    const c = p.calculId ? calculById.get(p.calculId) : latestCalculOf(calculs, p.contribuableId);
    out.push({
      key: `ipr_paid_${p.id}`,
      kind: 'ipr',
      contribuableId: p.contribuableId,
      paidMontants: montantsPayesOf(p, calculs),
      contribuableName: p.contribuableName || c?.contribuableName || '—',
      contribuableNif: p.contribuableNif || c?.contribuableNif,
      adresse: p.contribuableAdresse || adresseFor(p.contribuableId),
      objet: iprObjet(c),
      declaredAt: c?.createdAt || p.createdAt,
      amountLines: montantsPayesOf(p, calculs).map(formatMontant),
      // An IPR payment may stand for its taxpayer's latest calcul (no calculId),
      // so two payments can point at one calcul: each counts what it paid,
      // never that calcul's amount twice.
      dueMontants: montantsPayesOf(p, calculs),
      ipr: c,
      payment: {
        id: p.id,
        declarationId: p.calculId,
        piece: p.numeroQuittance ? `Quittance n° ${p.numeroQuittance}` : '—',
        pieceDate: p.dateQuittance,
        mode: p.modePaiement,
        recordedAt: p.createdAt,
        recordedBy: p.createdByName,
      },
      ...stateOf('ipr', p.id),
    });
  }
  for (const c of unsettledCalculs(calculs, iprPaiements)) {
    out.push({
      key: `ipr_${c.id}`,
      kind: 'ipr',
      contribuableId: c.contribuableId,
      contribuableName: c.contribuableName || '—',
      contribuableNif: c.contribuableNif,
      adresse: adresseFor(c.contribuableId),
      objet: iprObjet(c),
      declaredAt: c.createdAt,
      amountLines: impotTotalDuOf(c).map(formatMontant),
      dueMontants: impotTotalDuOf(c),
      ipr: c,
      state: 'toFill',
    });
  }

  // TVA, IBP, IBP-PE — one payment per declaration (declarationId).
  const pushSimple = <D extends { id: string; contribuableId: string; contribuableName: string; contribuableNif?: string; contribuableAdresse?: string; createdAt: string }, P extends { id: string; declarationId: string; contribuableId: string; contribuableName: string; contribuableNif?: string; contribuableAdresse?: string; modePaiement: string; montantPaye: number; createdAt: string; createdByName?: string }>(
    kind: DgiPaymentKind,
    decls: D[],
    paiements: P[],
    objet: (d: D | undefined, p: P | undefined) => string,
    amountOf: (d: D) => number | null,
    pieceOf: (p: P) => { piece: string; pieceDate?: string },
    attach: (r: DgiPaymentRow, d: D) => void,
  ) => {
    const paidBy = new Map(paiements.map((p) => [p.declarationId, p]));
    const declById = new Map(decls.map((d) => [d.id, d]));
    for (const d of decls) {
      const p = paidBy.get(d.id);
      const amount = p ? p.montantPaye : amountOf(d);
      const declared = amountOf(d);
      const row: DgiPaymentRow = {
        key: `${kind}_${d.id}`,
        kind,
        contribuableId: d.contribuableId,
        ...(p ? { paidFigure: p.montantPaye } : {}),
        contribuableName: d.contribuableName || '—',
        contribuableNif: d.contribuableNif,
        adresse: adresseFor(d.contribuableId, d.contribuableAdresse),
        objet: objet(d, p),
        declaredAt: d.createdAt,
        amountLines: amount === null || amount === undefined ? ['—'] : [fcText(amount)],
        dueMontants: declared === null || declared === undefined || !Number.isFinite(declared) ? [] : [{ montant: declared, devise: 'CDF' }],
        ...(p
          ? { payment: { id: p.id, declarationId: d.id, mode: p.modePaiement, recordedAt: p.createdAt, recordedBy: p.createdByName, ...pieceOf(p) } }
          : {}),
        ...stateOf(kind, p?.id),
      };
      attach(row, d);
      out.push(row);
    }
    // A payment whose declaration is no longer listed still shows.
    for (const p of paiements) {
      if (declById.has(p.declarationId)) continue;
      out.push({
        key: `${kind}_paid_${p.id}`,
        kind,
        contribuableId: p.contribuableId,
        paidFigure: p.montantPaye,
        contribuableName: p.contribuableName || '—',
        contribuableNif: p.contribuableNif,
        adresse: p.contribuableAdresse || adresseFor(p.contribuableId),
        objet: objet(undefined, p),
        declaredAt: p.createdAt,
        amountLines: [fcText(p.montantPaye)],
        dueMontants: Number.isFinite(p.montantPaye) ? [{ montant: p.montantPaye, devise: 'CDF' }] : [],
        payment: { id: p.id, declarationId: p.declarationId, mode: p.modePaiement, recordedAt: p.createdAt, recordedBy: p.createdByName, ...pieceOf(p) },
        ...stateOf(kind, p.id),
      });
    }
  };
  pushSimple(
    'tva',
    tvaDecls,
    tvaPaiements,
    (d, p) => tvaPeriodeLabel(d?.periode || p?.periode),
    (d) => d.tvaNetteAVerser,
    (p) => ({ piece: p.numeroRecepisse ? `Récépissé n° ${p.numeroRecepisse}` : '—', pieceDate: p.dateRecepisse }),
    (r, d) => (r.tva = d),
  );
  pushSimple(
    'ibp',
    ibpDecls,
    ibpPaiements,
    (d, p) => `Exercice ${d?.annee ?? p?.annee ?? '—'}`,
    (d) => (typeof d.figures?.soldeAPayer === 'number' ? d.figures.soldeAPayer : null),
    (p) => ({ piece: p.numeroAttestation ? `Attestation n° ${p.numeroAttestation}` : '—', pieceDate: p.dateDepot }),
    (r, d) => (r.ibp = d),
  );
  pushSimple(
    'ibpPetites',
    pmeDecls,
    pmePaiements,
    (d, p) => {
      const annee = d?.annee ?? p?.annee;
      return [annee !== undefined ? `Année ${annee}` : '', d?.natureActivite || ''].filter(Boolean).join(' · ') || '—';
    },
    (d) => d.montantPaye,
    (p) => ({ piece: p.numeroRecepisse ? `Récépissé n° ${p.numeroRecepisse}` : '—', pieceDate: p.dateRecepisse }),
    (r, d) => (r.ibpPetites = d),
  );
  // ACOMPTE — the bordereaux of the Declarations tab; the amount due is the Acompte dû (20 % of line 1).
  pushSimple(
    'acompte',
    acompteDecls,
    acomptePaiements,
    () => 'Acompte provisionnel',
    (d) => (Number.isFinite(d.acompteDu) ? d.acompteDu : null),
    (p) => ({ piece: p.numeroRecepisse ? `Récépissé n° ${p.numeroRecepisse}` : '—', pieceDate: p.dateRecepisse }),
    (r, d) => (r.acompte = d),
  );
  // SOLDE IBP-PE — the bordereaux of the Declarations tab; the amount due is the Solde dû.
  pushSimple(
    'soldeIbpPetites',
    soldeDecls,
    soldePaiements,
    () => 'Solde de l’IBP — petites entreprises',
    (d) => (Number.isFinite(d.soldeDu) ? d.soldeDu : null),
    // Its quittance; a payment filed before the card asked for it shows its récépissé.
    (p) =>
      p.numeroQuittance
        ? { piece: `Quittance n° ${p.numeroQuittance}`, pieceDate: p.dateQuittance }
        : { piece: p.numeroRecepisse ? `Récépissé n° ${p.numeroRecepisse}` : '—', pieceDate: p.dateRecepisse },
    (r, d) => (r.soldeIbpPetites = d),
  );
  // IBP-MICRO — the declarations of the Declarations tab; the amount due is the
  // Impôt forfaitaire annuel à payer; the payment is proven by its quittance.
  pushSimple(
    'ibpMicro',
    microDecls,
    microPaiements,
    () => 'Impôt forfaitaire — micro-entreprises',
    (d) => (Number.isFinite(d.impotForfaitaireAnnuel) ? d.impotForfaitaireAnnuel : null),
    (p) => ({ piece: p.numeroQuittance ? `Quittance n° ${p.numeroQuittance}` : '—', pieceDate: p.dateQuittance }),
    (r, d) => (r.ibpMicro = d),
  );

  return out.sort((a, b) => (b.declaredAt || '').localeCompare(a.declaredAt || ''));
}

/** Live: the DGI collections, and the rows built from them. */
export function useDgiPaymentRows(): DgiPaymentData & { rows: DgiPaymentRow[]; loading: boolean; taxpayersLoading: boolean; loadError: string } {
  const [taxpayers, setTaxpayers] = useState<Business[]>([]);
  const [calculs, setCalculs] = useState<DgiCalculImpot[]>([]);
  const [iprPaiements, setIprPaiements] = useState<DgiDeclaration[]>([]);
  const [tvaDecls, setTvaDecls] = useState<DgiTvaDeclaration[]>([]);
  const [tvaPaiements, setTvaPaiements] = useState<DgiTvaPaiement[]>([]);
  const [ibpDecls, setIbpDecls] = useState<DgiIbpDeclaration[]>([]);
  const [ibpPaiements, setIbpPaiements] = useState<DgiIbpPaiement[]>([]);
  const [pmeDecls, setPmeDecls] = useState<DgiIbpPetiteDeclaration[]>([]);
  const [pmePaiements, setPmePaiements] = useState<DgiIbpPetitePaiement[]>([]);
  const [acompteDecls, setAcompteDecls] = useState<DgiAcompteDeclaration[]>([]);
  const [acomptePaiements, setAcomptePaiements] = useState<DgiAcomptePaiement[]>([]);
  const [microDecls, setMicroDecls] = useState<DgiIbpMicroDeclaration[]>([]);
  const [microPaiements, setMicroPaiements] = useState<DgiIbpMicroPaiement[]>([]);
  const [soldeDecls, setSoldeDecls] = useState<DgiSoldeIbpPetitesDeclaration[]>([]);
  const [soldePaiements, setSoldePaiements] = useState<DgiSoldeIbpPetitesPaiement[]>([]);
  const [confirmations, setConfirmations] = useState<DgiPaymentConfirmation[]>([]);
  const [loaded, setLoaded] = useState<Record<string, boolean>>({});
  const [loadError, setLoadError] = useState('');
  const mark = (k: string) => setLoaded((l) => (l[k] ? l : { ...l, [k]: true }));
  const fail = () => setLoadError('Impossible de charger les déclarations.');

  useEffect(() => subscribeToBusinesses((b) => { setTaxpayers(b || []); mark('biz'); }, () => mark('biz')), []);
  useEffect(() => subscribeToDgiCalculsImpot((r) => { setCalculs(r); mark('calculs'); }), []);
  useEffect(() => subscribeToDgiDeclarations((r) => { setIprPaiements(r); mark('ipr'); }, fail), []);
  useEffect(() => subscribeToDgiTvaDeclarations((r) => { setTvaDecls(r); mark('tvaD'); }, fail), []);
  useEffect(() => subscribeToDgiTvaPaiements((r) => { setTvaPaiements(r); mark('tvaP'); }, fail), []);
  useEffect(() => subscribeToDgiIbpDeclarations((r) => { setIbpDecls(r); mark('ibpD'); }, fail), []);
  useEffect(() => subscribeToDgiIbpPaiements((r) => { setIbpPaiements(r); mark('ibpP'); }, fail), []);
  useEffect(() => subscribeToDgiIbpPetitesDeclarations((r) => { setPmeDecls(r); mark('pmeD'); }, fail), []);
  useEffect(() => subscribeToDgiIbpPetitesPaiements((r) => { setPmePaiements(r); mark('pmeP'); }, fail), []);
  useEffect(() => subscribeToDgiAcompteDeclarations((r) => { setAcompteDecls(r); mark('acompteD'); }, fail), []);
  useEffect(() => subscribeToDgiAcomptePaiements((r) => { setAcomptePaiements(r); mark('acompteP'); }, fail), []);
  useEffect(() => subscribeToDgiIbpMicroDeclarations((r) => { setMicroDecls(r); mark('microD'); }, fail), []);
  useEffect(() => subscribeToDgiIbpMicroPaiements((r) => { setMicroPaiements(r); mark('microP'); }, fail), []);
  useEffect(() => subscribeToDgiSoldeIbpPetitesDeclarations((r) => { setSoldeDecls(r); mark('soldeD'); }, fail), []);
  useEffect(() => subscribeToDgiSoldeIbpPetitesPaiements((r) => { setSoldePaiements(r); mark('soldeP'); }, fail), []);
  useEffect(() => subscribeToDgiPaymentConfirmations((r) => { setConfirmations(r); mark('conf'); }, fail), []);
  const loading = ['calculs', 'ipr', 'tvaD', 'tvaP', 'ibpD', 'ibpP', 'pmeD', 'pmeP', 'acompteD', 'acompteP', 'soldeD', 'soldeP', 'microD', 'microP', 'conf'].some((k) => !loaded[k]);

  const rows = useMemo(
    () =>
      buildDgiPaymentRows({ taxpayers, calculs, iprPaiements, tvaDecls, tvaPaiements, ibpDecls, ibpPaiements, pmeDecls, pmePaiements, acompteDecls, acomptePaiements, soldeDecls, soldePaiements, microDecls, microPaiements, confirmations }),
    [taxpayers, calculs, iprPaiements, tvaDecls, tvaPaiements, ibpDecls, ibpPaiements, pmeDecls, pmePaiements, acompteDecls, acomptePaiements, soldeDecls, soldePaiements, microDecls, microPaiements, confirmations],
  );

  // The roll is only needed for addresses on the Accountant tab (it is not waited
  // for there); the dashboard waits for it before showing its counts.
  const taxpayersLoading = !loaded.biz;

  return { taxpayers, calculs, iprPaiements, tvaDecls, tvaPaiements, ibpDecls, ibpPaiements, pmeDecls, pmePaiements, acompteDecls, acomptePaiements, soldeDecls, soldePaiements, microDecls, microPaiements, confirmations, rows, loading, taxpayersLoading, loadError };
}
