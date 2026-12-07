import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, BadgeCheck, Clock, FilePen, Loader2, Lock, PenLine, Printer, Receipt, Save, Search, X } from 'lucide-react';
import { DgiReceiptModal } from './DgiReceiptModal';
import { Button, EmptyState, MetricStrip, PageHeader, Panel, TableSkeleton } from '../ui';
import { TaxpayerSearch } from '../transfer/TaxpayerSearch';
import { subscribeToBusinesses } from '../../services/dbService';
import { useToast } from '../../contexts/ToastContext';
import {
  DGI_MODES_PAIEMENT,
  saveDgiDeclaration,
  subscribeToDgiDeclarations,
  type DgiDeclaration,
  type DgiModePaiement,
} from '../../services/dgiDeclarationService';
import type { Business, UserRole } from '../../types';
import { formatMontant } from './DgiCalculImpotView';
import { latestCalculOf, unsettledCalculs } from '../../utils/dgiRecords';
import { todayDateString } from '../../utils/date';
import { parseFigure } from '../../utils/parseFigure';
import { normalizeReference } from '../../utils/bankReference';
import {
  moisLabel,
  subscribeToDgiCalculsImpot,
  type DgiCalculImpot,
  type MontantDevise,
} from '../../services/dgiCalculImpotService';
import { impotTotalDuOf, montantsPayesOf, sumMontantsPayes } from '../../services/dgiDeclarationService';
import {
  subscribeToDgiIbpPetitesDeclarations,
  subscribeToDgiIbpPetitesPaiements,
  type DgiIbpPetiteDeclaration,
  type DgiIbpPetitePaiement,
} from '../../services/dgiIbpPetitesService';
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
  confirmDgiPayment,
  dgiPaymentConfirmationId,
  subscribeToDgiPaymentConfirmations,
  type DgiPaymentConfirmation,
  type DgiPaymentKind,
} from '../../services/dgiPaymentConfirmationService';
import {
  FillIbpPaiementCard,
  FillIbpPetitesPaiementCard,
  FillTvaPaiementCard,
  figureText,
  tvaPeriodeLabel,
} from './DgiTvaIbpPaymentCards';

/** Amounts, one per line ("113 999 FC" / "250$"), or "—". */
const Montants: React.FC<{ list: MontantDevise[] }> = ({ list }) =>
  list.length === 0 ? (
    <>—</>
  ) : (
    <span className="inline-flex flex-col items-end gap-0.5">
      {list.map((m) => (
        <span key={m.devise}>{formatMontant(m)}</span>
      ))}
    </span>
  );

type Actor = { uid: string; displayName: string; role: UserRole };

const inputClass =
  'w-full px-3.5 py-2 bg-surface2 border rounded-[10px] text-xs text-ink placeholder:text-muted focus:border-accent focus:outline-none transition-premium font-sans';

/** yyyy-mm-dd → dd/mm/yyyy, without going through a time zone. */
const frDay = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.split('-').reverse().join('/') : d || '—');

/** An ISO timestamp → dd/mm/yyyy (local day). */
const frStamp = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('fr-FR') : '—');

/** The address shown under a taxpayer — the same line as on the card. */
const adresseOf = (b: Business) => [b.physicalAddress, b.quartier, b.commune].filter(Boolean).join(', ');

// ── One table for every declaration ──────────────────────────────────────────

/**
 * The four heads of tax, each with its badge — so the declarations of all
 * four sit in one table and still read as different taxes. The official
 * titles stay in French in both languages.
 */
const KIND_INFO: Record<DgiPaymentKind, { code: string; short: string; title: string; badge: string }> = {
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
};
const KINDS: DgiPaymentKind[] = ['ipr', 'tva', 'ibp', 'ibpPetites'];

type RowState = 'toFill' | 'toConfirm' | 'paid';

/** One declaration of the Accountant table, whatever its tax. */
interface AccountantRow {
  key: string;
  kind: DgiPaymentKind;
  contribuableName: string;
  contribuableNif?: string;
  adresse?: string;
  /** What the declaration covers: the month of salaries, the TVA month, the year. */
  objet: string;
  /** When it was declared (ISO), for the order and the "Déclaré le" column. */
  declaredAt?: string;
  /** The amount to pay, as text — one line per currency for the IPR. */
  amountLines: string[];
  /** The declaration itself, to open its "Fill in declaration" card. */
  ipr?: DgiCalculImpot;
  tva?: DgiTvaDeclaration;
  ibp?: DgiIbpDeclaration;
  ibpPetites?: DgiIbpPetiteDeclaration;
  /** The payment the accountant filled in, once filled. */
  payment?: { id: string; declarationId?: string; piece: string; pieceDate?: string; mode?: string };
  confirmation?: DgiPaymentConfirmation;
  state: RowState;
}

type StatusFilter = 'pending' | 'toFill' | 'toConfirm' | 'paid' | 'all';
type KindFilter = 'all' | DgiPaymentKind;

const COLS = ['w-[19%]', 'w-[12%]', 'w-[13%]', 'w-[9%]', 'w-[11%]', 'w-[16%]', 'w-[20%]'];
const HEADERS = [
  { label: 'Contribuable' },
  { label: 'Impôt' },
  { label: 'Objet de la déclaration' },
  { label: 'Déclaré le' },
  { label: 'Montant à payer', right: true },
  { label: 'Pièce de paiement' },
  { label: 'Paiement' },
];

/**
 * The Accountant tab of the DGI portal, as on the DPRNK portal: every
 * declaration of the Declarations tab — IPR, TVA, IBP and IBP-PE — in one
 * table, each marked with its tax. A declaration not filled yet shows "Fill in
 * declaration" (the accountant records the quittance, récépissé or
 * attestation); once filled, "Confirm payment" (its reference); once
 * confirmed, "Payé" with the reference and the date.
 */
export const DgiAccountantView: React.FC<{ actor: Actor }> = ({ actor }) => {
  // Filing and confirming a payment are privileged acts. The read-only
  // Auditor may look at the tab but not act — the same rule as on DPRNK.
  const canConfirm = actor.role === 'Admin' || actor.role === 'Supervisor' || actor.role === 'Cashier';

  const [taxpayers, setTaxpayers] = useState<Business[]>([]);
  const [calculs, setCalculs] = useState<DgiCalculImpot[]>([]);
  const [iprPaiements, setIprPaiements] = useState<DgiDeclaration[]>([]);
  const [tvaDecls, setTvaDecls] = useState<DgiTvaDeclaration[]>([]);
  const [tvaPaiements, setTvaPaiements] = useState<DgiTvaPaiement[]>([]);
  const [ibpDecls, setIbpDecls] = useState<DgiIbpDeclaration[]>([]);
  const [ibpPaiements, setIbpPaiements] = useState<DgiIbpPaiement[]>([]);
  const [pmeDecls, setPmeDecls] = useState<DgiIbpPetiteDeclaration[]>([]);
  const [pmePaiements, setPmePaiements] = useState<DgiIbpPetitePaiement[]>([]);
  const [confirmations, setConfirmations] = useState<DgiPaymentConfirmation[]>([]);
  const [loaded, setLoaded] = useState<Record<string, boolean>>({});
  const [loadError, setLoadError] = useState('');
  const mark = (k: string) => setLoaded((l) => (l[k] ? l : { ...l, [k]: true }));
  const fail = () => setLoadError('Impossible de charger les déclarations.');

  useEffect(() => subscribeToBusinesses((b) => setTaxpayers(b || [])), []);
  useEffect(() => subscribeToDgiCalculsImpot((r) => { setCalculs(r); mark('calculs'); }), []);
  useEffect(() => subscribeToDgiDeclarations((r) => { setIprPaiements(r); mark('ipr'); }, fail), []);
  useEffect(() => subscribeToDgiTvaDeclarations((r) => { setTvaDecls(r); mark('tvaD'); }, fail), []);
  useEffect(() => subscribeToDgiTvaPaiements((r) => { setTvaPaiements(r); mark('tvaP'); }, fail), []);
  useEffect(() => subscribeToDgiIbpDeclarations((r) => { setIbpDecls(r); mark('ibpD'); }, fail), []);
  useEffect(() => subscribeToDgiIbpPaiements((r) => { setIbpPaiements(r); mark('ibpP'); }, fail), []);
  useEffect(() => subscribeToDgiIbpPetitesDeclarations((r) => { setPmeDecls(r); mark('pmeD'); }, fail), []);
  useEffect(() => subscribeToDgiIbpPetitesPaiements((r) => { setPmePaiements(r); mark('pmeP'); }, fail), []);
  useEffect(() => subscribeToDgiPaymentConfirmations((r) => { setConfirmations(r); mark('conf'); }, fail), []);
  const loading = ['calculs', 'ipr', 'tvaD', 'tvaP', 'ibpD', 'ibpP', 'pmeD', 'pmeP', 'conf'].some((k) => !loaded[k]);

  const taxpayerById = useMemo(() => new Map(taxpayers.map((b) => [b.id, b])), [taxpayers]);
  const confirmationById = useMemo(() => new Map(confirmations.map((c) => [c.id, c])), [confirmations]);

  /** Every declaration of the four taxes, with its payment state, newest first. */
  const rows = useMemo<AccountantRow[]>(() => {
    const out: AccountantRow[] = [];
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
        contribuableName: p.contribuableName || c?.contribuableName || '—',
        contribuableNif: p.contribuableNif || c?.contribuableNif,
        adresse: p.contribuableAdresse || adresseFor(p.contribuableId),
        objet: iprObjet(c),
        declaredAt: c?.createdAt || p.createdAt,
        amountLines: montantsPayesOf(p, calculs).map(formatMontant),
        ipr: c,
        payment: {
          id: p.id,
          declarationId: p.calculId,
          piece: p.numeroQuittance ? `Quittance n° ${p.numeroQuittance}` : '—',
          pieceDate: p.dateQuittance,
          mode: p.modePaiement,
        },
        ...stateOf('ipr', p.id),
      });
    }
    for (const c of unsettledCalculs(calculs, iprPaiements)) {
      out.push({
        key: `ipr_${c.id}`,
        kind: 'ipr',
        contribuableName: c.contribuableName || '—',
        contribuableNif: c.contribuableNif,
        adresse: adresseFor(c.contribuableId),
        objet: iprObjet(c),
        declaredAt: c.createdAt,
        amountLines: impotTotalDuOf(c).map(formatMontant),
        ipr: c,
        state: 'toFill',
      });
    }

    // TVA, IBP, IBP-PE — one payment per declaration (declarationId).
    const pushSimple = <D extends { id: string; contribuableId: string; contribuableName: string; contribuableNif?: string; contribuableAdresse?: string; createdAt: string }, P extends { id: string; declarationId: string; contribuableId: string; contribuableName: string; contribuableNif?: string; contribuableAdresse?: string; modePaiement: string; montantPaye: number; createdAt: string }>(
      kind: DgiPaymentKind,
      decls: D[],
      paiements: P[],
      objet: (d: D | undefined, p: P | undefined) => string,
      amountOf: (d: D) => number | null,
      pieceOf: (p: P) => { piece: string; pieceDate?: string },
      attach: (r: AccountantRow, d: D) => void,
    ) => {
      const paidBy = new Map(paiements.map((p) => [p.declarationId, p]));
      const declById = new Map(decls.map((d) => [d.id, d]));
      for (const d of decls) {
        const p = paidBy.get(d.id);
        const amount = p ? p.montantPaye : amountOf(d);
        const row: AccountantRow = {
          key: `${kind}_${d.id}`,
          kind,
          contribuableName: d.contribuableName || '—',
          contribuableNif: d.contribuableNif,
          adresse: adresseFor(d.contribuableId, d.contribuableAdresse),
          objet: objet(d, p),
          declaredAt: d.createdAt,
          amountLines: amount === null || amount === undefined ? ['—'] : [figureText(amount)],
          ...(p ? { payment: { id: p.id, declarationId: d.id, mode: p.modePaiement, ...pieceOf(p) } } : {}),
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
          contribuableName: p.contribuableName || '—',
          contribuableNif: p.contribuableNif,
          adresse: p.contribuableAdresse || adresseFor(p.contribuableId),
          objet: objet(undefined, p),
          declaredAt: p.createdAt,
          amountLines: [figureText(p.montantPaye)],
          payment: { id: p.id, declarationId: p.declarationId, mode: p.modePaiement, ...pieceOf(p) },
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

    return out.sort((a, b) => (b.declaredAt || '').localeCompare(a.declaredAt || ''));
  }, [calculs, iprPaiements, tvaDecls, tvaPaiements, ibpDecls, ibpPaiements, pmeDecls, pmePaiements, confirmationById, taxpayerById]);

  // ── Filters ────────────────────────────────────────────────────────────────
  const [status, setStatus] = useState<StatusFilter>('pending');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [q, setQ] = useState('');
  const fold = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  const counts = useMemo(() => {
    const ofKind = kindFilter === 'all' ? rows : rows.filter((r) => r.kind === kindFilter);
    const n = (s: RowState) => ofKind.filter((r) => r.state === s).length;
    return { toFill: n('toFill'), toConfirm: n('toConfirm'), paid: n('paid'), all: ofKind.length };
  }, [rows, kindFilter]);
  const totals = useMemo(() => {
    const n = (s: RowState) => rows.filter((r) => r.state === s).length;
    return { toFill: n('toFill'), toConfirm: n('toConfirm'), paid: n('paid') };
  }, [rows]);

  const shown = useMemo(() => {
    let list = kindFilter === 'all' ? rows : rows.filter((r) => r.kind === kindFilter);
    if (status === 'pending') list = list.filter((r) => r.state !== 'paid');
    else if (status !== 'all') list = list.filter((r) => r.state === status);
    const words = fold(q.trim()).split(/\s+/).filter(Boolean);
    if (words.length === 0) return list;
    return list.filter((r) => {
      const hay = fold(
        [r.contribuableName, r.contribuableNif, r.objet, r.payment?.piece, r.confirmation?.reference, KIND_INFO[r.kind].code].join(' ')
      );
      return words.every((w) => hay.includes(w));
    });
  }, [rows, kindFilter, status, q]);

  // ── Cards ──────────────────────────────────────────────────────────────────
  const [fillRow, setFillRow] = useState<AccountantRow | null>(null);
  const [confirmRow, setConfirmRow] = useState<AccountantRow | null>(null);
  /** References already used, to warn before the database refuses. */
  const usedReferences = useMemo(() => new Set(confirmations.map((c) => c.normalizedReference)), [confirmations]);

  const statusChips: { id: StatusFilter; label: string; count: number }[] = [
    { id: 'pending', label: 'En attente', count: counts.toFill + counts.toConfirm },
    { id: 'toFill', label: 'À remplir', count: counts.toFill },
    { id: 'toConfirm', label: 'À confirmer', count: counts.toConfirm },
    { id: 'paid', label: 'Paiements confirmés', count: counts.paid },
    { id: 'all', label: 'Toutes les déclarations', count: counts.all },
  ];
  const kindChips: { id: KindFilter; label: string; count: number }[] = [
    { id: 'all', label: 'Tous les impôts', count: rows.length },
    ...KINDS.map((k) => ({ id: k as KindFilter, label: KIND_INFO[k].code, count: rows.filter((r) => r.kind === k).length })),
  ];
  const pad = (i: number) => (i === 0 ? 'pl-6 pr-3' : i === HEADERS.length - 1 ? 'pl-3 pr-6' : 'px-3');

  return (
    <div className="space-y-6 font-sans">
      <PageHeader title="Accountant" />

      <MetricStrip
        columns={3}
        className="!mt-0"
        items={[
          {
            label: 'À remplir',
            value: loading ? '…' : totals.toFill.toLocaleString('fr-FR'),
            trendType: totals.toFill > 0 ? 'warn' : 'sage',
            subline: 'Déclarations à remplir par le comptable',
            icon: <FilePen className="w-4 h-4 text-accent" />,
          },
          {
            label: 'À confirmer',
            value: loading ? '…' : totals.toConfirm.toLocaleString('fr-FR'),
            trendType: totals.toConfirm > 0 ? 'warn' : 'sage',
            subline: 'Remplies — paiement à confirmer',
            icon: <Clock className="w-4 h-4 text-warn" />,
          },
          {
            label: 'Paiements confirmés',
            value: loading ? '…' : totals.paid.toLocaleString('fr-FR'),
            trendType: 'sage',
            subline: 'Confirmés avec leur référence',
            icon: <BadgeCheck className="w-4 h-4 text-sage" />,
          },
        ]}
      />

      {/* Search — by taxpayer, NIF, period, payment slip or reference. */}
      <div className="max-w-xl relative">
        <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-faint pointer-events-none" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setQ('')}
          aria-label="Rechercher"
          className="w-full h-11 pl-10 pr-10 rounded-[12px] border border-line bg-surface text-sm text-ink placeholder:text-faint focus:border-accent focus:outline-none transition-premium shadow-xs"
        />
        {q && (
          <button
            type="button"
            onClick={() => setQ('')}
            aria-label="Effacer la recherche"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-muted hover:text-ink hover:bg-surface2 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <Panel
        title="Paiements des déclarations"
        subtitle="IPR, TVA, IBP et IBP-PE déclarés — remplissez chaque déclaration, puis confirmez son paiement avec sa référence."
        padding="none"
      >
        <div className="px-6 py-3.5 border-b border-line flex flex-col gap-2.5">
          <div className="flex items-center gap-2 flex-wrap" role="group" aria-label="Paiement">
            {statusChips.map((c) => {
              const on = status === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setStatus(c.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] text-[12px] font-medium transition-premium cursor-pointer ${
                    on ? 'bg-accent text-white font-semibold' : 'bg-surface2 text-muted hover:bg-line hover:text-ink'
                  }`}
                >
                  {c.label}
                  <span className={`text-[11px] font-bold tabular-nums ${on ? 'text-white/80' : 'text-faint'}`}>{c.count}</span>
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2 flex-wrap" role="group" aria-label="Impôt">
            {kindChips.map((c) => {
              const on = kindFilter === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={on}
                  title={c.id === 'all' ? undefined : KIND_INFO[c.id].title}
                  onClick={() => setKindFilter(c.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] text-[12px] font-semibold border transition-premium cursor-pointer ${
                    on ? 'bg-navy text-white border-navy' : 'bg-surface text-muted border-line hover:text-ink'
                  }`}
                  data-no-i18n={c.id === 'all' ? undefined : true}
                >
                  {c.label}
                  <span className={`text-[11px] font-bold tabular-nums ${on ? 'text-white/75' : 'text-faint'}`}>{c.count}</span>
                </button>
              );
            })}
          </div>
        </div>

        {loading ? (
          <TableSkeleton rows={5} cols={7} />
        ) : loadError && rows.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<AlertCircle className="w-5 h-5" />}
              title={loadError}
              description="Vérifiez votre connexion internet, puis rechargez la page."
            />
          </div>
        ) : shown.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={status === 'paid' ? <BadgeCheck className="w-5 h-5" /> : <Clock className="w-5 h-5" />}
              title={
                q.trim()
                  ? 'Aucun résultat'
                  : status === 'paid'
                    ? 'Aucun paiement confirmé'
                    : status === 'all'
                      ? 'Aucune déclaration'
                      : 'Aucun paiement en attente'
              }
              description={
                q.trim()
                  ? `Aucune déclaration ne correspond à « ${q.trim()} ».`
                  : status === 'paid' || status === 'all'
                    ? 'Les déclarations enregistrées dans Declarations apparaîtront ici.'
                    : 'Toutes les déclarations sont remplies et leurs paiements confirmés.'
              }
              actionLabel={q.trim() ? 'Effacer la recherche' : undefined}
              onAction={q.trim() ? () => setQ('') : undefined}
            />
          </div>
        ) : (
          <div className="w-full overflow-x-auto scroll-x-visible">
            <table className="premium-table w-full min-w-[1080px] table-fixed text-left border-collapse font-sans">
              <thead>
                <tr className="border-b border-line bg-surface2/50">
                  {HEADERS.map((h, i) => (
                    <th
                      key={h.label}
                      scope="col"
                      className={`${COLS[i]} ${pad(i)} py-3.5 text-[11px] font-bold uppercase tracking-[0.06em] text-faint align-top ${
                        h.right ? 'text-right' : 'text-left'
                      }`}
                    >
                      {h.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {shown.map((r) => {
                  const info = KIND_INFO[r.kind];
                  return (
                    <tr key={r.key} className="hover:bg-surface2/30 transition-premium align-middle">
                      <td className={`${pad(0)} py-3.5`}>
                        <div className="text-xs font-semibold text-ink break-words" data-no-i18n>
                          {r.contribuableName}
                        </div>
                        <div className="text-[11px] text-muted truncate mt-0.5" title={r.adresse || undefined}>
                          {r.contribuableNif ? `NIF ${r.contribuableNif}` : r.adresse || '—'}
                        </div>
                      </td>
                      <td className={`${pad(1)} py-3.5`}>
                        <span
                          className={`inline-block px-1.5 py-0.5 rounded-[6px] text-[11px] font-bold uppercase tracking-wide ${info.badge}`}
                          title={info.title}
                          data-no-i18n
                        >
                          {info.code}
                        </span>
                        <div className="text-[11px] text-muted mt-1 leading-snug">{info.short}</div>
                      </td>
                      <td className={`${pad(2)} py-3.5`}>
                        <span className="block text-xs text-ink break-words">{r.objet}</span>
                      </td>
                      <td className={`${pad(3)} py-3.5`}>
                        <span className="text-xs font-mono text-ink tabular-nums whitespace-nowrap" data-no-i18n>
                          {frStamp(r.declaredAt)}
                        </span>
                      </td>
                      <td className={`${pad(4)} py-3.5 text-right`}>
                        <span
                          className={`inline-flex flex-col items-end text-sm font-bold tabular-nums whitespace-nowrap ${
                            r.state === 'paid' ? 'text-sage' : 'text-accent-dark'
                          }`}
                          data-no-i18n
                        >
                          {r.amountLines.map((l, i) => (
                            <span key={i}>{l}</span>
                          ))}
                        </span>
                      </td>
                      <td className={`${pad(5)} py-3.5`}>
                        {r.payment ? (
                          <>
                            <div className="text-xs text-ink font-mono break-words">{r.payment.piece}</div>
                            <div className="text-[11px] text-muted mt-0.5">
                              <span data-no-i18n>{frDay(r.payment.pieceDate)}</span>
                              {r.payment.mode && (
                                <>
                                  {' · '}
                                  <span>{r.payment.mode}</span>
                                </>
                              )}
                            </div>
                          </>
                        ) : (
                          <span className="text-xs text-faint">—</span>
                        )}
                      </td>
                      <td className={`${pad(6)} py-3.5`}>
                        {r.state === 'paid' && r.confirmation ? (
                          <div className="min-w-0">
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[6px] bg-sage/12 text-sage text-[11px] font-bold uppercase tracking-wide">
                              <BadgeCheck className="w-3 h-3" />
                              Payé
                            </span>
                            <div className="text-[12px] font-mono text-ink truncate mt-1" title={r.confirmation.reference} data-no-i18n>
                              Réf. {r.confirmation.reference}
                            </div>
                            <div className="flex items-center gap-1 text-[11px] text-faint mt-0.5" data-no-i18n>
                              <Lock className="w-2.5 h-2.5" />
                              {frStamp(r.confirmation.confirmedAt)}
                            </div>
                          </div>
                        ) : r.state === 'toConfirm' ? (
                          canConfirm ? (
                            <Button variant="primary" size="sm" icon={<BadgeCheck className="w-3.5 h-3.5" />} onClick={() => setConfirmRow(r)}>
                              Confirm payment
                            </Button>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[6px] bg-warn/10 text-warn text-[11px] font-bold uppercase tracking-wide">
                              <Clock className="w-3 h-3" />
                              À confirmer
                            </span>
                          )
                        ) : canConfirm ? (
                          <Button variant="secondary" size="sm" icon={<PenLine className="w-3.5 h-3.5" />} onClick={() => setFillRow(r)}>
                            Fill in declaration
                          </Button>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[6px] bg-warn/10 text-warn text-[11px] font-bold uppercase tracking-wide">
                            <Clock className="w-3 h-3" />
                            À remplir
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {!canConfirm && <p className="text-[12px] text-faint">Votre rôle consulte les paiements en lecture seule.</p>}

      {/* "Fill in declaration": the card of the row's tax, opened on its declaration. */}
      {fillRow && canConfirm && fillRow.kind === 'ipr' && (
        <FillDeclarationCard
          taxpayers={taxpayers}
          calculs={calculs}
          rows={iprPaiements}
          actor={actor}
          initialCalcul={fillRow.ipr || null}
          onClose={() => setFillRow(null)}
          onSaved={() => setFillRow(null)}
        />
      )}
      {fillRow && canConfirm && fillRow.kind === 'tva' && (
        <FillTvaPaiementCard
          taxpayers={taxpayers}
          declarations={tvaDecls}
          paiements={tvaPaiements}
          actor={actor}
          initialDeclaration={fillRow.tva || null}
          onClose={() => setFillRow(null)}
        />
      )}
      {fillRow && canConfirm && fillRow.kind === 'ibp' && (
        <FillIbpPaiementCard
          taxpayers={taxpayers}
          declarations={ibpDecls}
          paiements={ibpPaiements}
          actor={actor}
          initialDeclaration={fillRow.ibp || null}
          onClose={() => setFillRow(null)}
        />
      )}
      {fillRow && canConfirm && fillRow.kind === 'ibpPetites' && (
        <FillIbpPetitesPaiementCard
          taxpayers={taxpayers}
          declarations={pmeDecls}
          paiements={pmePaiements}
          actor={actor}
          initialDeclaration={fillRow.ibpPetites || null}
          onClose={() => setFillRow(null)}
        />
      )}

      {/* "Confirm payment": the row's filled payment, confirmed with its reference. */}
      {confirmRow && canConfirm && (
        <ConfirmDgiPaymentCard
          row={confirmRow}
          actor={actor}
          usedReferences={usedReferences}
          onClose={() => setConfirmRow(null)}
        />
      )}
    </div>
  );
};

/**
 * "Confirm payment" — the same card as on the DPRNK Accountant: the
 * declaration and the payment filled in, the payment's reference, and the
 * accountant's check that the money was received.
 */
const ConfirmDgiPaymentCard: React.FC<{
  row: AccountantRow;
  actor: Actor;
  usedReferences: Set<string>;
  onClose: () => void;
}> = ({ row, actor, usedReferences, onClose }) => {
  const { showToast } = useToast();
  const [reference, setReference] = useState('');
  const [received, setReceived] = useState(false);
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const info = KIND_INFO[row.kind];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !saving && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  const ref = reference.trim();
  const duplicate = !!ref && usedReferences.has(normalizeReference(ref));
  const refError = !ref
    ? 'Saisissez la référence du paiement.'
    : duplicate
      ? 'Cette référence a déjà été utilisée pour un autre paiement.'
      : '';
  const canSave = !refError && received && !saving && !!row.payment;

  const save = async () => {
    setTouched(true);
    if (!canSave || !row.payment) return;
    setSaving(true);
    try {
      const c = await confirmDgiPayment(
        {
          kind: row.kind,
          paymentId: row.payment.id,
          declarationId: row.payment.declarationId,
          contribuableName: row.contribuableName,
          contribuableNif: row.contribuableNif,
          montantText: row.amountLines.join(' · '),
          reference: ref,
        },
        actor
      );
      showToast(
        `Paiement de ${c.montantText} confirmé pour ${c.contribuableName} — réf. ${c.reference}.`,
        'success',
        'Paiement confirmé'
      );
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'La confirmation a échoué.', 'error', 'Échec');
      setSaving(false);
    }
  };

  const line = (label: string, value: React.ReactNode, strong = false) => (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <span className="text-[12px] text-muted shrink-0">{label}</span>
      <span
        className={`text-right min-w-0 break-words ${strong ? 'text-base font-bold text-accent-dark tabular-nums' : 'text-xs text-ink font-semibold'}`}
      >
        {value}
      </span>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
      onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dgi-confirm-payment-title"
        className="bg-surface rounded-2xl border border-line shadow-2xl w-full max-w-lg overflow-hidden"
      >
        <div className="px-6 py-4 bg-navy text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-lg bg-white/15">
              <BadgeCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 id="dgi-confirm-payment-title" className="text-base font-bold font-display">
                Confirmer le paiement
              </h3>
              <p className="text-xs text-white/70">Vérifiez le paiement puis saisissez sa référence</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Fermer"
            className="p-1 rounded-md text-white/80 hover:text-white hover:bg-white/10 cursor-pointer disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="rounded-[12px] border border-line bg-surface2/40 px-4 py-2 divide-y divide-line">
            {line('Contribuable', <span data-no-i18n>{row.contribuableName}</span>)}
            {row.contribuableNif && line('NIF', <span data-no-i18n>{row.contribuableNif}</span>)}
            {line('Impôt', <span title={info.title}><span data-no-i18n>{info.code}</span> — {info.short}</span>)}
            {line('Objet', row.objet)}
            {row.payment &&
              line(
                'Pièce de paiement',
                <>
                  <span>{row.payment.piece}</span> · <span data-no-i18n>{frDay(row.payment.pieceDate)}</span>
                </>
              )}
            {row.payment?.mode && line('Mode de paiement', row.payment.mode)}
            {line('Montant à payer', <span data-no-i18n>{row.amountLines.join(' · ')}</span>, true)}
          </div>

          <label className="block">
            <span className="block text-xs font-semibold text-ink mb-1.5">Référence du paiement</span>
            <input
              type="text"
              value={reference}
              autoFocus
              autoComplete="off"
              onChange={(e) => setReference(e.target.value)}
              onBlur={() => setTouched(true)}
              disabled={saving}
              className={`w-full h-11 px-3.5 rounded-[10px] border bg-surface text-sm font-mono text-ink focus:outline-none transition-premium ${
                touched && refError ? 'border-danger' : 'border-line focus:border-accent'
              }`}
            />
            {touched && refError && <span className="block mt-1 text-[11px] text-danger">{refError}</span>}
          </label>

          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={received}
              onChange={(e) => setReceived(e.target.checked)}
              disabled={saving}
              className="mt-0.5 w-4 h-4 accent-[oklch(57%_0.16_36)] cursor-pointer"
            />
            <span className="text-xs text-ink leading-relaxed">
              <span>Je confirme que ce paiement a bien été reçu.</span>{' '}
              <span>Une confirmation enregistrée ne peut plus être modifiée ni supprimée.</span>
            </span>
          </label>
        </div>

        <div className="px-6 py-4 border-t border-line bg-surface2/40 flex items-center justify-end gap-3">
          <Button variant="ghost" size="md" onClick={onClose} disabled={saving}>
            Annuler
          </Button>
          <Button
            variant="primary"
            size="md"
            icon={saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <BadgeCheck className="w-4 h-4" />}
            onClick={save}
            disabled={saving || (touched && !canSave)}
          >
            Confirmer le paiement
          </Button>
        </div>
      </div>
    </div>
  );
};

/**
 * Historique des paiements: every payment recorded on the "Fill in
 * declaration" card, one row per quittance, newest quittance first, with a
 * search by contribuable or numéro de quittance.
 */
const PAYMENT_HEADERS: { label: string; w: string }[] = [
  { label: 'Date de la quittance', w: 'w-[11%]' },
  { label: 'Numéro de la quittance', w: 'w-[11%]' },
  { label: 'Contribuable', w: 'w-[20%]' },
  { label: 'Mode de paiement', w: 'w-[9%]' },
  { label: 'Montant payé', w: 'w-[12%]' },
  { label: 'Date', w: 'w-[9%]' },
  { label: 'Qualité', w: 'w-[8%]' },
  { label: 'Enregistré par', w: 'w-[9%]' },
  // The receipt: on screen, on this computer's printer, or on the T6.
  { label: 'Action', w: 'w-[11%]' },
];

/**
 * The Payment History tab of the DGI portal — right below Accountant: every
 * payment recorded on the "Fill in declaration" card, with its receipt.
 */
export const DgiPaymentHistoryView: React.FC = () => {
  const [rows, setRows] = useState<DgiDeclaration[]>([]);
  const [calculs, setCalculs] = useState<DgiCalculImpot[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  useEffect(() => subscribeToDgiCalculsImpot(setCalculs), []);
  useEffect(
    () =>
      subscribeToDgiDeclarations(
        (r) => {
          setRows(r);
          setLoading(false);
        },
        () => {
          setLoadError('Impossible de charger les déclarations.');
          setLoading(false);
        },
      ),
    [],
  );

  return (
    <div className="space-y-8 font-sans">
      <PageHeader title="Payment History" />
      <PaymentHistory rows={rows} calculs={calculs} loading={loading} loadError={loadError} />
    </div>
  );
};

const PaymentHistory: React.FC<{
  rows: DgiDeclaration[];
  calculs: DgiCalculImpot[];
  loading: boolean;
  loadError: string;
}> = ({
  rows,
  calculs,
  loading,
  loadError,
}) => {
  const [query, setQuery] = useState('');
  /** The payment whose receipt is open. */
  const [receiptOf, setReceiptOf] = useState<DgiDeclaration | null>(null);

  const sorted = useMemo(
    () =>
      [...rows].sort(
        (a, b) =>
          (b.dateQuittance || '').localeCompare(a.dateQuittance || '') || (b.createdAt || '').localeCompare(a.createdAt || ''),
      ),
    [rows],
  );
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter((d) =>
      [d.contribuableName, d.numeroQuittance, d.contribuableAdresse].join(' ').toLowerCase().includes(q),
    );
  }, [sorted, query]);

  /**
   * Montant payé, all payments — each one the "Impôt total dû" of its tax
   * declaration — per currency, never added together.
   */
  const paid = useMemo(() => sumMontantsPayes(rows, calculs), [rows, calculs]);
  const sansMontant = rows.filter((d) => montantsPayesOf(d, calculs).length === 0).length;
  const paidValue =
    paid.cdf > 0 && paid.usd > 0 ? (
      <span className="flex flex-col gap-0.5">
        <span>{formatMontant({ montant: paid.cdf, devise: 'CDF' })}</span>
        <span>{formatMontant({ montant: paid.usd, devise: 'USD' })}</span>
      </span>
    ) : paid.cdf > 0 ? (
      formatMontant({ montant: paid.cdf, devise: 'CDF' })
    ) : (
      formatMontant({ montant: paid.usd, devise: 'USD' })
    );
  const td = 'px-4 py-3 align-top text-xs text-ink';

  return (
    <>
      <MetricStrip
        columns={2}
        className="!mt-0"
        items={[
          {
            label: 'Paiements enregistrés',
            value: loading ? '…' : rows.length.toLocaleString('fr-FR'),
            trendType: 'muted',
            subline: 'Quittances enregistrées par le comptable',
            icon: <Receipt className="w-4 h-4 text-accent" />,
          },
          {
            label: 'Montant payé',
            value: loading ? '…' : paidValue,
            trend: sansMontant > 0 ? `${sansMontant} sans montant` : undefined,
            trendType: 'warn',
            subline: 'Impôt total dû des déclarations payées, par devise',
            icon: <Receipt className="w-4 h-4 text-accent" />,
          },
        ]}
      />

      <Panel title="Historique des paiements" padding="none">
        <div className="px-6 py-4 border-b border-line">
          <div className="relative max-w-md">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-faint pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Rechercher un paiement"
              autoComplete="off"
              className="w-full h-10 pl-9 pr-3 text-sm rounded-[10px] border border-line bg-surface text-ink focus:border-accent focus:outline-none transition-premium"
            />
          </div>
        </div>
        <div className="overflow-x-auto scroll-x-visible">
          <table className="premium-table premium-table--grid w-full min-w-[1040px] table-fixed text-left border-collapse font-sans">
            <thead>
              <tr className="border-b border-line bg-surface2/50">
                {PAYMENT_HEADERS.map((h) => (
                  <th
                    key={h.label}
                    scope="col"
                    className={`${h.w} px-4 py-3.5 text-[11px] font-bold uppercase tracking-[0.06em] text-faint align-bottom ${h.label === 'Montant payé' || h.label === 'Action' ? 'text-right' : 'text-left'}`}
                  >
                    {h.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                <tr>
                  <td colSpan={PAYMENT_HEADERS.length} className="px-4 py-8 text-center text-xs text-muted">
                    Chargement…
                  </td>
                </tr>
              ) : shown.length === 0 ? (
                <tr>
                  <td colSpan={PAYMENT_HEADERS.length} className="px-4 py-8 text-center text-xs text-muted">
                    {loadError || (query.trim() ? 'Aucun paiement ne correspond à la recherche.' : 'Aucun paiement n’est encore enregistré.')}
                  </td>
                </tr>
              ) : (
                shown.map((d) => (
                  <tr key={d.id} className="hover:bg-surface2/30 transition-premium">
                    <td className={`${td} font-mono tabular-nums whitespace-nowrap`} data-no-i18n>
                      {frDay(d.dateQuittance)}
                    </td>
                    <td className={`${td} font-mono tabular-nums font-semibold break-words`}>{d.numeroQuittance || '—'}</td>
                    <td className={td}>
                      <div className="font-semibold break-words">{d.contribuableName || '—'}</div>
                      <div className="text-[11px] text-muted mt-0.5 break-words">{d.contribuableAdresse || '—'}</div>
                    </td>
                    <td className={td}>{d.modePaiement || '—'}</td>
                    <td className={`${td} text-right tabular-nums font-semibold whitespace-nowrap`}><Montants list={montantsPayesOf(d, calculs)} /></td>
                    <td className={`${td} font-mono tabular-nums whitespace-nowrap`} data-no-i18n>
                      {frDay(d.date)}
                    </td>
                    <td className={`${td} break-words`}>{d.qualite || '—'}</td>
                    <td className={`${td} break-words`}>{d.createdByName || '—'}</td>
                    <td className={`${td} text-right`}>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setReceiptOf(d)}
                        icon={<Printer className="w-3.5 h-3.5" />}
                        className="whitespace-nowrap"
                      >
                        View receipt
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Panel>

      {/* Receipt of the payment — on screen, this computer, or the T6. */}
      <DgiReceiptModal payment={receiptOf} calculs={calculs} onClose={() => setReceiptOf(null)} />
    </>
  );
};

/**
 * The "Fill in declaration" card, top to bottom: Contribuable (search of the
 * registered taxpayers), Mode de paiement (Espèces), Date, Qualité, Numéro de
 * la quittance, Date de la quittance.
 */
const FillDeclarationCard: React.FC<{
  taxpayers: Business[];
  calculs: DgiCalculImpot[];
  /** Payments already recorded — a quittance number pays one declaration. */
  rows: DgiDeclaration[];
  actor: Actor;
  /** The declaration whose row button opened the card: its taxpayer and itself come pre-selected. */
  initialCalcul?: DgiCalculImpot | null;
  onClose: () => void;
  onSaved: () => void;
}> = ({ taxpayers, calculs, rows, actor, initialCalcul, onClose, onSaved }) => {
  const [contribuable, setContribuable] = useState<Business | null>(() =>
    initialCalcul
      ? taxpayers.find((b) => b.id === initialCalcul.contribuableId) ||
        // The registry may not have loaded yet, or no longer lists the
        // taxpayer: the row's declaration still names them.
        ({
          id: initialCalcul.contribuableId,
          businessName: initialCalcul.contribuableName,
          nif: initialCalcul.contribuableNif,
        } as Business)
      : null,
  );
  // Once the registry arrives, use the taxpayer's full record (its address).
  useEffect(() => {
    if (!contribuable || taxpayers.includes(contribuable)) return;
    const full = taxpayers.find((b) => b.id === contribuable.id);
    if (full) setContribuable(full);
  }, [taxpayers, contribuable]);
  const [modePaiement, setModePaiement] = useState<DgiModePaiement | ''>('Espèces');
  /**
   * The tax declaration (Calcul d'impôt) this payment settles: the taxpayer's
   * most recent one unless another is chosen. Its "Impôt total dû" is the
   * Montant payé.
   */
  const [calculId, setCalculId] = useState(initialCalcul?.id || '');
  const mesCalculs = useMemo(
    () =>
      contribuable
        ? // A calculation already settled by a payment — including one settled
          // by a payment saved before payments were linked — is not offered
          // again: settling it twice would collect the tax twice.
          unsettledCalculs(
            calculs
              .filter((c) => c.contribuableId === contribuable.id)
              .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
            rows
          )
        : [],
    [calculs, contribuable, rows],
  );
  // The declaration chosen (or the one whose row opened the card) — never
  // silently another one: if it gets settled meanwhile (by a colleague), the
  // card says so instead of moving the payment to a different period.
  const calcul = calculId ? mesCalculs.find((c) => c.id === calculId) || null : mesCalculs[0] || null;
  const chosenGone = !!calculId && !calcul && !!contribuable;
  const montantPaye = calcul ? impotTotalDuOf(calcul) : [];
  const [date, setDate] = useState('');
  const [qualite, setQualite] = useState('');
  const [numeroQuittance, setNumeroQuittance] = useState('');
  const [dateQuittance, setDateQuittance] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const clearErr = (k: string) =>
    setErrors((e) => {
      if (!e[k]) return e;
      const n = { ...e };
      delete n[k];
      return n;
    });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  const save = async () => {
    if (saving) return;
    const e: Record<string, string> = {};
    if (!contribuable) e.contribuable = 'Choisissez le contribuable.';
    if (!modePaiement) e.modePaiement = 'Choisissez le mode de paiement.';
    if (contribuable && !calcul) {
      // The taxpayer may have calculations that are all settled already — that
      // is a different answer from "no calculation recorded".
      const hasAny = calculs.some((c) => c.contribuableId === contribuable.id);
      e.calcul = chosenGone
        ? 'Cette déclaration vient d’être réglée par un autre paiement. Choisissez-en une autre.'
        : hasAny
          ? 'Toutes les déclarations de ce contribuable sont déjà réglées.'
          : 'Ce contribuable n’a aucune déclaration enregistrée (onglet Declarations).';
    }
    if (!date) e.date = 'Saisissez la date.';
    else if (date > todayDateString()) e.date = 'La date ne peut pas être dans le futur.';
    if (!qualite.trim()) e.qualite = 'Saisissez la qualité.';
    if (!numeroQuittance.trim()) {
      e.numeroQuittance = 'Saisissez le numéro de la quittance.';
    } else {
      // A quittance number pays one declaration — the same guard as the
      // note de perception payments: the same number, however it is spelled,
      // cannot be recorded twice.
      const quittance = numeroQuittance.trim().replace(/\s+/g, ' ').toUpperCase();
      const taken = rows.some((d) => (d.numeroQuittance || '').trim().replace(/\s+/g, ' ').toUpperCase() === quittance);
      if (taken) e.numeroQuittance = 'Ce numéro de quittance a déjà été utilisé pour un autre paiement.';
    }
    if (!dateQuittance) e.dateQuittance = 'Saisissez la date de la quittance.';
    else if (dateQuittance > todayDateString()) {
      e.dateQuittance = 'La date de la quittance ne peut pas être dans le futur.';
    }
    setErrors(e);
    if (Object.keys(e).length > 0 || !contribuable || !modePaiement || !calcul) {
      setFormError('Corrigez les champs signalés en rouge.');
      return;
    }
    setFormError('');
    setSaving(true);
    try {
      await saveDgiDeclaration(
        {
          contribuableId: contribuable.id,
          contribuableName: contribuable.businessName || '',
          contribuableNif: contribuable.nif || '',
          contribuableAdresse: adresseOf(contribuable),
          modePaiement,
          calculId: calcul.id,
          montantPaye,
          date,
          qualite,
          numeroQuittance,
          dateQuittance,
        },
        actor,
      );
      onSaved();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'L’enregistrement a échoué. Réessayez.');
      setSaving(false);
    }
  };

  const border = (k: string) => (errors[k] ? 'border-danger' : 'border-line');
  const fieldError = (k: string) => (errors[k] ? <p className="mt-1 text-[11px] text-danger">{errors[k]}</p> : null);
  const label = (htmlFor: string, text: string) => (
    <label htmlFor={htmlFor} className="block text-xs font-semibold text-ink mb-1">
      {text}
    </label>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy/60 backdrop-blur-xs"
      onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}
    >
      <div className="bg-surface rounded-[18px] border border-line shadow-2xl w-full max-w-xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="shrink-0 px-6 py-4.5 border-b border-line flex items-center justify-between gap-3 bg-surface">
          <div className="min-w-0">
            <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent font-sans">Accountant</span>
            <h2 className="font-display text-lg font-bold text-ink tracking-tight">Fill in declaration</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Fermer"
            className="p-1.5 rounded-[8px] text-muted hover:text-ink hover:bg-surface2 transition-premium cursor-pointer shrink-0 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 scroll-y-smooth">
          <fieldset disabled={saving} className="p-6 space-y-4 min-w-0">
            {/* 1. Contribuable — opens the registered taxpayers on focus. */}
            <TaxpayerSearch
              id="dgi-decl-contribuable"
              label="Contribuable"
              hint="Cliquez pour voir les contribuables enregistrés, ou tapez un nom, un NIF ou une commune"
              taxpayers={taxpayers}
              value={contribuable}
              onChange={(b) => {
                setContribuable(b);
                setCalculId('');
                clearErr('contribuable');
                clearErr('calcul');
              }}
              error={errors.contribuable}
              showAllOnFocus
            />

            {/* 2. Mode de paiement — Espèces only. */}
            <div>
              {label('dgi-decl-mode', 'Mode de paiement')}
              <select
                id="dgi-decl-mode"
                value={modePaiement}
                onChange={(e) => {
                  setModePaiement(e.target.value as DgiModePaiement | '');
                  clearErr('modePaiement');
                }}
                className={`${inputClass} ${border('modePaiement')} cursor-pointer`}
              >
                {DGI_MODES_PAIEMENT.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              {fieldError('modePaiement')}
            </div>

            {/* Déclaration payée — the taxpayer's tax declarations (Calcul
                d'impôt); Montant payé is its Impôt total dû, filled in for you. */}
            <div>
              {label('dgi-decl-calcul', 'Déclaration')}
              <select
                id="dgi-decl-calcul"
                value={calcul?.id || (chosenGone ? '__gone' : '')}
                onChange={(e) => {
                  setCalculId(e.target.value);
                  clearErr('calcul');
                }}
                disabled={!contribuable || mesCalculs.length === 0}
                className={`${inputClass} ${border('calcul')} cursor-pointer disabled:cursor-not-allowed disabled:text-muted`}
              >
                {!contribuable ? (
                  <option value="">Choisir le contribuable d’abord</option>
                ) : mesCalculs.length === 0 ? (
                  <option value="">Aucune déclaration pour ce contribuable</option>
                ) : (
                  <>
                    {chosenGone && (
                      <option value="__gone" disabled>
                        — Choisir une déclaration —
                      </option>
                    )}
                    {mesCalculs.map((c) => (
                      <option key={c.id} value={c.id}>
                        Salaires du mois de {moisLabel(c.salairesMois)} {c.annee}
                      </option>
                    ))}
                  </>
                )}
              </select>
              {fieldError('calcul') ||
                (chosenGone && (
                  <p className="mt-1 text-[11px] text-danger">
                    Cette déclaration vient d’être réglée par un autre paiement. Choisissez-en une autre.
                  </p>
                ))}
            </div>

            <div>
              {label('dgi-decl-montant', 'Montant payé')}
              <div
                id="dgi-decl-montant"
                aria-readonly="true"
                className={`${inputClass} border-line bg-surface2/60 tabular-nums font-semibold min-h-[34px] flex items-center`}
              >
                {montantPaye.length > 0 ? (
                  <span className="flex flex-wrap gap-x-4">
                    {montantPaye.map((m) => (
                      <span key={m.devise}>{formatMontant(m)}</span>
                    ))}
                  </span>
                ) : (
                  <span className="font-normal text-muted">—</span>
                )}
              </div>
              <p className="mt-1 text-[11px] text-muted">Impôt total dû de la déclaration choisie (onglet Declarations).</p>
            </div>

            {/* 3. Date. */}
            <div>
              {label('dgi-decl-date', 'Date')}
              <input
                id="dgi-decl-date"
                type="date"
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  clearErr('date');
                }}
                className={`${inputClass} ${border('date')} cursor-pointer`}
              />
              {fieldError('date')}
            </div>

            {/* 4. Qualité. */}
            <div>
              {label('dgi-decl-qualite', 'Qualité')}
              <input
                id="dgi-decl-qualite"
                type="text"
                autoComplete="off"
                value={qualite}
                onChange={(e) => {
                  setQualite(e.target.value);
                  clearErr('qualite');
                }}
                className={`${inputClass} ${border('qualite')}`}
              />
              {fieldError('qualite')}
            </div>

            {/* 5. Numéro de la quittance. */}
            <div>
              {label('dgi-decl-numero-quittance', 'Numéro de la quittance')}
              <input
                id="dgi-decl-numero-quittance"
                type="text"
                autoComplete="off"
                value={numeroQuittance}
                onChange={(e) => {
                  setNumeroQuittance(e.target.value);
                  clearErr('numeroQuittance');
                }}
                className={`${inputClass} ${border('numeroQuittance')}`}
              />
              {fieldError('numeroQuittance')}
            </div>

            {/* 6. Date de la quittance. */}
            <div>
              {label('dgi-decl-date-quittance', 'Date de la quittance')}
              <input
                id="dgi-decl-date-quittance"
                type="date"
                value={dateQuittance}
                onChange={(e) => {
                  setDateQuittance(e.target.value);
                  clearErr('dateQuittance');
                }}
                className={`${inputClass} ${border('dateQuittance')} cursor-pointer`}
              />
              {fieldError('dateQuittance')}
            </div>
          </fieldset>
        </div>

        {/* Footer */}
        <div className="shrink-0 px-6 py-3.5 border-t border-line bg-surface2/40 flex items-center justify-between gap-3">
          <div className="min-w-0 text-[12px]">
            {formError ? (
              <span className="inline-flex items-center gap-1.5 text-danger font-semibold">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                {formError}
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <Button variant="ghost" size="md" onClick={onClose} disabled={saving}>
              Annuler
            </Button>
            <Button variant="primary" size="md" icon={<Save className="w-4 h-4" />} onClick={save} disabled={saving}>
              {saving ? 'Enregistrement…' : 'Enregistrer'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
