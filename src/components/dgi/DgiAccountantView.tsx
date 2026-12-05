import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCheck, Clock, FilePen, Printer, Receipt, Save, Search, X } from 'lucide-react';
import { DgiReceiptModal } from './DgiReceiptModal';
import { DgiTaxSubTabs, type DgiTaxSubTab } from './DgiTaxSubTabs';
import { Button, MetricStrip, PageHeader, Panel } from '../ui';
import { TaxpayerSearch } from '../transfer/TaxpayerSearch';
import { subscribeToBusinesses } from '../../services/dbService';
import {
  DGI_MODES_PAIEMENT,
  saveDgiDeclaration,
  subscribeToDgiDeclarations,
  type DgiDeclaration,
  type DgiModePaiement,
} from '../../services/dgiDeclarationService';
import type { Business, UserRole } from '../../types';
import { formatMontant } from './DgiCalculImpotView';
import { unsettledCalculs } from '../../utils/dgiRecords';
import { todayDateString } from '../../utils/date';
import { parseFigure } from '../../utils/parseFigure';
import {
  moisLabel,
  subscribeToDgiCalculsImpot,
  type DgiCalculImpot,
  type MontantDevise,
} from '../../services/dgiCalculImpotService';
import { impotTotalDuOf, montantsPayesOf, sumMontantsPayes } from '../../services/dgiDeclarationService';
import {
  subscribeToDgiIbpPetitesDeclarations,
  type DgiIbpPetiteDeclaration,
} from '../../services/dgiIbpPetitesService';
import {
  subscribeToDgiTvaDeclarations,
  subscribeToDgiTvaPaiements,
  unpaidDeclarations,
  type DgiTvaDeclaration,
  type DgiTvaPaiement,
} from '../../services/dgiTvaService';
import {
  subscribeToDgiIbpDeclarations,
  subscribeToDgiIbpPaiements,
  type DgiIbpDeclaration,
  type DgiIbpPaiement,
} from '../../services/dgiIbpService';
import { FillIbpPaiementCard, FillTvaPaiementCard, figureText, tvaPeriodeLabel } from './DgiTvaIbpPaymentCards';

/** Amounts of the IBP-PE table: whole numbers as is, others with two decimals. */
const montantText = (n: number) =>
  Number.isFinite(n)
    ? n.toLocaleString('fr-FR', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })
    : '—';

/** Sums per currency, as text: "113 999 FC", "250$", or both ("113 999 FC · 250$"); "0 FC" when nothing. */
function sumsText(t: { usd: number; cdf: number }): string {
  const parts: string[] = [];
  if (t.cdf !== 0) parts.push(formatMontant({ montant: t.cdf, devise: 'CDF' }));
  if (t.usd !== 0) parts.push(formatMontant({ montant: t.usd, devise: 'USD' }));
  return parts.length ? parts.join(' · ') : formatMontant({ montant: 0, devise: 'CDF' });
}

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

/**
 * Subtabs of the Accountant tab: the declarations (IPR), the TVA, the IBP
 * (grandes et moyennes entreprises) and the IBP-PE (petites entreprises). The
 * payment history is its own tab, right below Accountant (DgiPaymentHistoryView).
 */
type AccountantSubTab = 'declarations' | 'tva' | 'ibp' | 'ibpPetites';
// The official titles, kept in French in both languages.
const ACCOUNTANT_SUBTABS: DgiTaxSubTab<AccountantSubTab>[] = [
  { id: 'declarations', code: 'IPR', label: 'IMPÔTS PROFESSIONNEL ET EXCEPTIONNEL SUR LES RÉMUNÉRATIONS', hint: 'Déclarations remplies par le comptable' },
  { id: 'tva', code: 'TVA', label: 'TAXE SUR LA VALEUR AJOUTEE', hint: 'Taxe sur la valeur ajoutée' },
  {
    id: 'ibp',
    code: 'IBP',
    label: 'IMPÔT SUR LES BENEFICES ET PROFITS A CHARGE DES GRANDES ET MOYENNES ENTREPRISES',
    hint: 'Impôt sur les bénéfices et profits',
  },
  {
    id: 'ibpPetites',
    code: 'IBP-PE',
    label: 'DECLARATION DE IBP A CHARGE DES PETITES ENTREPRISES',
    hint: 'Impôt sur les bénéfices et profits — petites entreprises',
  },
];

/**
 * The TVA table of the Accountant tab: the titles of its "Fill in
 * declaration" card, in the card's order, plus the Montant payé of each —
 * the same column the IBP table has.
 */
const TVA_TABLE_HEADERS: { label: string; w: string; official?: boolean; right?: boolean }[] = [
  { label: 'Contribuable', w: 'w-[28%]' },
  { label: 'MONTANT PAYE', w: 'w-[18%]', official: true, right: true },
  { label: 'MODE DE PAIEMENT', w: 'w-[18%]', official: true },
  { label: 'N° du récépissé', w: 'w-[18%]', official: true },
  { label: 'Date du récépissé', w: 'w-[18%]', official: true },
];

/** The IBP table of the Accountant tab, in the order given. */
const IBP_TABLE_HEADERS: { label: string; w: string; official?: boolean; right?: boolean }[] = [
  { label: 'Contribuable', w: 'w-[24%]' },
  { label: 'MONTANT PAYE', w: 'w-[16%]', official: true, right: true },
  { label: 'MODE DE PAIEMENT', w: 'w-[18%]', official: true },
  { label: 'N° Attestation de paiement', w: 'w-[20%]', official: true },
  { label: 'Date de dépôt de la déclaration', w: 'w-[22%]', official: true },
];

/**
 * The IBP-PE table of the Accountant tab: the fields of its "Fill in
 * declaration" card, in the card's order, plus the Montant payé that the
 * taxpayer's saved IBP-PE declaration fills in.
 */
const IBP_PETITES_TABLE_HEADERS: { label: string; w: string; official?: boolean; right?: boolean }[] = [
  { label: 'Contribuable', w: 'w-[28%]' },
  { label: 'MONTANT PAYE', w: 'w-[18%]', official: true, right: true },
  { label: 'MODE DE PAIEMENT', w: 'w-[18%]', official: true },
  { label: 'N° du récépissé', w: 'w-[18%]', official: true },
  { label: 'Date du récépissé', w: 'w-[18%]', official: true },
];

const inputClass =
  'w-full px-3.5 py-2 bg-surface2 border rounded-[10px] text-xs text-ink placeholder:text-muted focus:border-accent focus:outline-none transition-premium font-sans';

/** yyyy-mm-dd → dd/mm/yyyy, without going through a time zone. */
const frDay = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.split('-').reverse().join('/') : d || '—');

/** The address shown under a taxpayer — the same line as on the card. */
const adresseOf = (b: Business) => [b.physicalAddress, b.quartier, b.commune].filter(Boolean).join(', ');

/**
 * The Accountant table: exactly the card's titles, in the card's order —
 * Contribuable, Mode de paiement, Montant payé, Date, Qualité, Numéro de la
 * quittance, Date de la quittance — one row per saved card.
 */
const TABLE_HEADERS: { label: string; w: string }[] = [
  { label: 'Contribuable', w: 'w-[21%]' },
  { label: 'Mode de paiement', w: 'w-[10%]' },
  { label: 'Montant payé', w: 'w-[12%]' },
  { label: 'Date', w: 'w-[10%]' },
  { label: 'Qualité', w: 'w-[11%]' },
  { label: 'Numéro de la quittance', w: 'w-[12%]' },
  { label: 'Date de la quittance', w: 'w-[10%]' },
  // The "Fill in declaration" button of each declaration not yet filled.
  { label: 'Action', w: 'w-[14%]' },
];

/**
 * The Accountant tab of the DGI portal: the "Fill in declaration" button, the
 * card it opens, and the table of saved declarations.
 */
export const DgiAccountantView: React.FC<{ actor: Actor }> = ({ actor }) => {
  // Filing a payment is a privileged act: it produces an official receipt and
  // feeds the collected totals. The read-only Auditor may look at the tab but
  // must not file — the same rule the DPRNK Accountant applies.
  const canConfirm = actor.role === 'Admin' || actor.role === 'Supervisor' || actor.role === 'Cashier';
  /**
   * The declaration (Calcul d'impôt) whose "Fill in declaration" button was
   * clicked — the card opens on it — or null when the card is closed.
   */
  const [filling, setFilling] = useState<DgiCalculImpot | null>(null);
  /** The TVA subtab's "Fill in declaration" card is open. */
  const [fillingTva, setFillingTva] = useState(false);
  /** The IBP subtab's "Fill in declaration" card is open. */
  const [fillingIbp, setFillingIbp] = useState(false);
  /** The IBP-PE subtab's "Fill in declaration" card is open. */
  const [fillingIbpPetites, setFillingIbpPetites] = useState(false);
  /** TVA and IBP tables: search by taxpayer name. */
  const [tvaQuery, setTvaQuery] = useState('');
  const [ibpQuery, setIbpQuery] = useState('');
  /** IBP-PE table: search by taxpayer name. */
  const [ibpPetitesQuery, setIbpPetitesQuery] = useState('');
  /** Saved IBP-PE declarations — where the table's Montant payé comes from. */
  const [ibpPetitesRows, setIbpPetitesRows] = useState<DgiIbpPetiteDeclaration[]>([]);
  const [ibpPetitesLoading, setIbpPetitesLoading] = useState(true);
  /** TVA and IBP: the declarations (Declarations tab) and their payments. */
  const [tvaDecls, setTvaDecls] = useState<DgiTvaDeclaration[]>([]);
  const [tvaPaiements, setTvaPaiements] = useState<DgiTvaPaiement[]>([]);
  const [ibpDecls, setIbpDecls] = useState<DgiIbpDeclaration[]>([]);
  const [ibpPaiements, setIbpPaiements] = useState<DgiIbpPaiement[]>([]);
  const [tvaIbpLoaded, setTvaIbpLoaded] = useState({ tvaD: false, tvaP: false, ibpD: false, ibpP: false });
  const [subTab, setSubTab] = useState<AccountantSubTab>('declarations');
  /** Declarations table: search by taxpayer name. */
  const [nameQuery, setNameQuery] = useState('');
  const [taxpayers, setTaxpayers] = useState<Business[]>([]);
  const [rows, setRows] = useState<DgiDeclaration[]>([]);
  /** The tax declarations (Calculs d'impôt) — where every Montant payé comes from. */
  const [calculs, setCalculs] = useState<DgiCalculImpot[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // The registered taxpayers, live, for the card's search field.
  useEffect(() => subscribeToBusinesses((b) => setTaxpayers(b || [])), []);
  useEffect(() => subscribeToDgiCalculsImpot(setCalculs), []);
  useEffect(
    () =>
      subscribeToDgiTvaDeclarations((r) => {
        setTvaDecls(r);
        setTvaIbpLoaded((l) => ({ ...l, tvaD: true }));
      }),
    [],
  );
  useEffect(
    () =>
      subscribeToDgiTvaPaiements((r) => {
        setTvaPaiements(r);
        setTvaIbpLoaded((l) => ({ ...l, tvaP: true }));
      }),
    [],
  );
  useEffect(
    () =>
      subscribeToDgiIbpDeclarations((r) => {
        setIbpDecls(r);
        setTvaIbpLoaded((l) => ({ ...l, ibpD: true }));
      }),
    [],
  );
  useEffect(
    () =>
      subscribeToDgiIbpPaiements((r) => {
        setIbpPaiements(r);
        setTvaIbpLoaded((l) => ({ ...l, ibpP: true }));
      }),
    [],
  );
  const tvaLoading = !tvaIbpLoaded.tvaD || !tvaIbpLoaded.tvaP;
  const ibpLoading = !tvaIbpLoaded.ibpD || !tvaIbpLoaded.ibpP;
  /** Declarations waiting for the accountant: those no payment has settled yet. */
  const tvaPending = useMemo(() => unpaidDeclarations(tvaDecls, tvaPaiements), [tvaDecls, tvaPaiements]);
  const ibpPending = useMemo(() => unpaidDeclarations(ibpDecls, ibpPaiements), [ibpDecls, ibpPaiements]);
  useEffect(
    () =>
      subscribeToDgiIbpPetitesDeclarations((r) => {
        setIbpPetitesRows(r);
        setIbpPetitesLoading(false);
      }),
    [],
  );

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

  const td = 'px-4 py-3 align-top text-xs text-ink';

  /** The declarations whose taxpayer name contains every word typed (accents and case ignored). */
  const fold = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  /** TVA and IBP tables: the payments whose taxpayer name contains every word typed. */
  const tvaWords = fold(tvaQuery.trim()).split(/\s+/).filter(Boolean);
  const shownTva = tvaWords.length === 0 ? tvaPaiements : tvaPaiements.filter((p) => tvaWords.every((w) => fold(p.contribuableName || '').includes(w)));
  const ibpWords = fold(ibpQuery.trim()).split(/\s+/).filter(Boolean);
  const shownIbp = ibpWords.length === 0 ? ibpPaiements : ibpPaiements.filter((p) => ibpWords.every((w) => fold(p.contribuableName || '').includes(w)));
  const nameWords = fold(nameQuery.trim()).split(/\s+/).filter(Boolean);
  const matches = (name?: string) => nameWords.every((w) => fold(name || '').includes(w));
  const shownRows = nameWords.length === 0 ? rows : rows.filter((d) => matches(d.contribuableName));
  /**
   * The declarations the accountant has not filled yet, newest first: each
   * shows its "Fill in declaration" button. Once filled, a declaration leaves
   * this list and shows as a filled row instead.
   */
  const pendingCalculs = useMemo(
    () =>
      // A payment saved before payments were linked to their declaration (no
      // calculId) stands for its taxpayer's latest declaration — the same rule
      // its Montant payé follows — so unsettledCalculs counts that one as
      // filled too. The card below offers exactly this list.
      unsettledCalculs(calculs, rows).sort((x, y) => (y.createdAt || '').localeCompare(x.createdAt || '')),
    [calculs, rows],
  );
  const shownPending = nameWords.length === 0 ? pendingCalculs : pendingCalculs.filter((c) => matches(c.contribuableName));
  /** The IBP-PE declarations whose taxpayer name contains every word typed. */
  const ibpPetitesWords = fold(ibpPetitesQuery.trim()).split(/\s+/).filter(Boolean);
  const shownIbpPetites =
    ibpPetitesWords.length === 0
      ? ibpPetitesRows
      : ibpPetitesRows.filter((d) => ibpPetitesWords.every((w) => fold(d.contribuableName || '').includes(w)));
  const taxpayerById = useMemo(() => new Map(taxpayers.map((b) => [b.id, b])), [taxpayers]);

  /**
   * KPI figures of the IPR subtab, per currency (USD and CDF never added
   * together): what the declarations waiting to be filled come to (their Impôt
   * total dû) and what the filled ones come to (the Montant payé of the table).
   */
  const kpi = useMemo(() => {
    let usd = 0;
    let cdf = 0;
    for (const c of pendingCalculs) {
      for (const m of impotTotalDuOf(c)) {
        if (!Number.isFinite(m.montant)) continue;
        if (m.devise === 'CDF') cdf += m.montant;
        else usd += m.montant;
      }
    }
    const waiting = { usd: Math.round(usd * 100) / 100, cdf: Math.round(cdf * 100) / 100 };
    const filled = sumMontantsPayes(rows, calculs);
    return { waiting, filled };
  }, [pendingCalculs, rows, calculs]);

  return (
    <div className="space-y-8 font-sans">
      <PageHeader title="Accountant" />

      {/* One tile per tax: its short code, then its full official title. */}
      <DgiTaxSubTabs<AccountantSubTab> tabs={ACCOUNTANT_SUBTABS} active={subTab} onChange={setSubTab} ariaLabel="Accountant sections" codeOnly />

      {subTab === 'ibp' ? (
        // Impôt sur les bénéfices et profits (grandes et moyennes entreprises):
        // its "Fill in declaration" button, and its declarations (none yet).
        <div className="space-y-4">
          {/*
            What waits for the accountant (IBP declarations of the Declarations
            tab not paid yet), and what is filled (the payments recorded here).
          */}
          <MetricStrip
            columns={2}
            className="!mt-0"
            items={[
              {
                label: 'Déclarations en attente',
                value: ibpLoading ? '…' : ibpPending.length.toLocaleString('fr-FR'),
                trendType: 'warn',
                subline: 'À remplir par le comptable',
                icon: <Clock className="w-4 h-4 text-accent" />,
              },
              {
                label: 'Déclarations remplies',
                value: ibpLoading ? '…' : ibpPaiements.length.toLocaleString('fr-FR'),
                trendType: 'sage',
                subline: 'Remplies par le comptable',
                icon: <CheckCheck className="w-4 h-4 text-accent" />,
              },
            ]}
          />
          {canConfirm && (
            <div className="flex justify-end">
              <Button variant="primary" size="md" icon={<FilePen className="w-4 h-4" />} onClick={() => setFillingIbp(true)}>
                Fill in declaration
              </Button>
            </div>
          )}
          {/* The IBP table: Contribuable, MONTANT PAYE, MODE DE PAIEMENT, N° Attestation de paiement, Date de dépôt de la déclaration. */}
          <Panel
            title={
              <span className="text-[13px] tracking-[0.03em]">
                IMPÔT SUR LES BENEFICES ET PROFITS A CHARGE DES GRANDES ET MOYENNES ENTREPRISES
              </span>
            }
            padding="none"
          >
            {/* Search by taxpayer name — no text inside the field. */}
            <TaxpayerNameSearch id="dgi-ibp-name-search" value={ibpQuery} onChange={setIbpQuery} />
            <div className="overflow-x-auto scroll-x-visible">
              <table className="premium-table premium-table--grid w-full min-w-[900px] table-fixed text-left border-collapse font-sans">
                <thead>
                  <tr className="border-b border-line bg-surface2/50">
                    {IBP_TABLE_HEADERS.map((h) => (
                      <th
                        key={h.label}
                        scope="col"
                       
                        className={`${h.w} px-4 py-3.5 text-[11px] font-bold uppercase tracking-[0.06em] text-faint align-bottom ${
                          h.right ? 'text-right' : 'text-left'
                        }`}
                      >
                        {h.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {ibpLoading ? (
                    <tr>
                      <td colSpan={IBP_TABLE_HEADERS.length} className="px-4 py-10 text-center text-xs text-muted">
                        Chargement…
                      </td>
                    </tr>
                  ) : shownIbp.length === 0 ? (
                    <tr>
                      <td colSpan={IBP_TABLE_HEADERS.length} className="px-4 py-10 text-center text-xs text-muted">
                        {ibpWords.length > 0 ? 'Aucun contribuable ne correspond à la recherche.' : 'Aucune déclaration enregistrée.'}
                      </td>
                    </tr>
                  ) : (
                    shownIbp.map((p) => (
                      <tr key={p.id} className="hover:bg-surface2/30 transition-premium">
                        <td className={td}>
                          <div className="font-semibold break-words">{p.contribuableName || '—'}</div>
                          <div className="text-[11px] text-muted mt-0.5 break-words">{p.contribuableAdresse || '—'}</div>
                          <div className="text-[11px] text-muted mt-0.5">
                            <span>Année</span> <span className="tabular-nums" data-no-i18n>{p.annee}</span>
                          </div>
                        </td>
                        <td className={`${td} text-right tabular-nums font-bold whitespace-nowrap`}>{figureText(p.montantPaye)}</td>
                        <td className={td}>{p.modePaiement || '—'}</td>
                        <td className={`${td} font-mono tabular-nums break-words`}>{p.numeroAttestation || '—'}</td>
                        <td className={`${td} font-mono tabular-nums whitespace-nowrap`} data-no-i18n>
                          {frDay(p.dateDepot)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      ) : subTab === 'tva' ? (
        // Taxe sur la valeur ajoutée: its "Fill in declaration" button, and
        // its declarations (none yet).
        <div className="space-y-4">
          {/*
            What waits for the accountant (TVA declarations of the Declarations
            tab not paid yet), and what is filled (the payments recorded here).
          */}
          <MetricStrip
            columns={2}
            className="!mt-0"
            items={[
              {
                label: 'Déclarations en attente',
                value: tvaLoading ? '…' : tvaPending.length.toLocaleString('fr-FR'),
                trendType: 'warn',
                subline: 'À remplir par le comptable',
                icon: <Clock className="w-4 h-4 text-accent" />,
              },
              {
                label: 'Déclarations remplies',
                value: tvaLoading ? '…' : tvaPaiements.length.toLocaleString('fr-FR'),
                trendType: 'sage',
                subline: 'Remplies par le comptable',
                icon: <CheckCheck className="w-4 h-4 text-accent" />,
              },
            ]}
          />
          {canConfirm && (
            <div className="flex justify-end">
              <Button variant="primary" size="md" icon={<FilePen className="w-4 h-4" />} onClick={() => setFillingTva(true)}>
                Fill in declaration
              </Button>
            </div>
          )}
          {/* The TVA table: exactly the card's titles, in the card's order. */}
          <Panel
            title={<span className="text-[13px] tracking-[0.03em]">TAXE SUR LA VALEUR AJOUTEE</span>}
            padding="none"
          >
            {/* Search by taxpayer name — no text inside the field. */}
            <TaxpayerNameSearch id="dgi-tva-name-search" value={tvaQuery} onChange={setTvaQuery} />
            <div className="overflow-x-auto scroll-x-visible">
              <table className="premium-table premium-table--grid w-full min-w-[900px] table-fixed text-left border-collapse font-sans">
                <thead>
                  <tr className="border-b border-line bg-surface2/50">
                    {TVA_TABLE_HEADERS.map((h) => (
                      <th
                        key={h.label}
                        scope="col"
                       
                        className={`${h.w} px-4 py-3.5 text-[11px] font-bold uppercase tracking-[0.06em] text-faint align-bottom ${
                          h.right ? 'text-right' : 'text-left'
                        }`}
                      >
                        {h.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {tvaLoading ? (
                    <tr>
                      <td colSpan={TVA_TABLE_HEADERS.length} className="px-4 py-10 text-center text-xs text-muted">
                        Chargement…
                      </td>
                    </tr>
                  ) : shownTva.length === 0 ? (
                    <tr>
                      <td colSpan={TVA_TABLE_HEADERS.length} className="px-4 py-10 text-center text-xs text-muted">
                        {tvaWords.length > 0 ? 'Aucun contribuable ne correspond à la recherche.' : 'Aucune déclaration de TVA enregistrée.'}
                      </td>
                    </tr>
                  ) : (
                    shownTva.map((p) => (
                      <tr key={p.id} className="hover:bg-surface2/30 transition-premium">
                        <td className={td}>
                          <div className="font-semibold break-words">{p.contribuableName || '—'}</div>
                          <div className="text-[11px] text-muted mt-0.5 break-words">{p.contribuableAdresse || '—'}</div>
                          <div className="text-[11px] text-muted mt-0.5">{tvaPeriodeLabel(p.periode)}</div>
                        </td>
                        <td className={`${td} text-right tabular-nums font-bold whitespace-nowrap`}>{figureText(p.montantPaye)}</td>
                        <td className={td}>{p.modePaiement || '—'}</td>
                        <td className={`${td} font-mono tabular-nums break-words`}>{p.numeroRecepisse || '—'}</td>
                        <td className={`${td} font-mono tabular-nums whitespace-nowrap`} data-no-i18n>
                          {frDay(p.dateRecepisse)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      ) : subTab === 'ibpPetites' ? (
        // Impôt sur les bénéfices et profits — petites entreprises: its KPI
        // cards, its "Fill in declaration" button and its declarations table,
        // whose columns are the card's fields.
        <div className="space-y-4">
          <MetricStrip
            columns={2}
            className="!mt-0"
            items={[
              {
                label: 'Déclarations en attente',
                value: ibpPetitesLoading ? '…' : ibpPetitesRows.length.toLocaleString('fr-FR'),
                trendType: 'warn',
                subline: 'À remplir par le comptable',
                icon: <Clock className="w-4 h-4 text-accent" />,
              },
              {
                label: 'Déclarations remplies',
                value: '0',
                trendType: 'sage',
                subline: 'Remplies par le comptable',
                icon: <CheckCheck className="w-4 h-4 text-accent" />,
              },
            ]}
          />
          {canConfirm && (
            <div className="flex justify-end">
              <Button
                variant="primary"
                size="md"
                icon={<FilePen className="w-4 h-4" />}
                onClick={() => setFillingIbpPetites(true)}
              >
                Fill in declaration
              </Button>
            </div>
          )}

          {/* The IBP-PE table: Contribuable, MONTANT PAYE (from the taxpayer's
              saved IBP-PE declaration), MODE DE PAIEMENT, N° du récépissé,
              Date du récépissé — the fields of the "Fill in declaration" card. */}
          <Panel
            title={
              <span className="text-[13px] tracking-[0.03em]">
                IMPÔT SUR LES BENEFICES ET PROFITS A CHARGE DES PETITES ENTREPRISES
              </span>
            }
            padding="none"
          >
            {/* Search by taxpayer name — no text inside the field. */}
            <TaxpayerNameSearch id="dgi-ibp-petites-name-search" value={ibpPetitesQuery} onChange={setIbpPetitesQuery} />
            <div className="overflow-x-auto scroll-x-visible">
              <table className="premium-table premium-table--grid w-full min-w-[900px] table-fixed text-left border-collapse font-sans">
                <thead>
                  <tr className="border-b border-line bg-surface2/50">
                    {IBP_PETITES_TABLE_HEADERS.map((h) => (
                      <th
                        key={h.label}
                        scope="col"
                        className={`${h.w} px-4 py-3.5 text-[11px] font-bold uppercase tracking-[0.06em] text-faint align-bottom ${
                          h.right ? 'text-right' : 'text-left'
                        }`}
                      >
                        {h.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {shownIbpPetites.length === 0 ? (
                    <tr>
                      <td colSpan={IBP_PETITES_TABLE_HEADERS.length} className="px-4 py-10 text-center text-xs text-muted">
                        {ibpPetitesWords.length > 0
                          ? 'Aucun contribuable ne correspond à la recherche.'
                          : 'Aucune déclaration enregistrée.'}
                      </td>
                    </tr>
                  ) : (
                    shownIbpPetites.map((d) => (
                      <tr key={d.id} className="hover:bg-surface2/30 transition-premium">
                        <td className="px-4 py-3 align-top text-xs text-ink">
                          <div className="font-semibold">{d.contribuableName || '—'}</div>
                          <div className="text-[11px] text-muted mt-0.5">
                            {d.contribuableNif ? `NIF ${d.contribuableNif}` : '—'}
                          </div>
                          {d.annee !== undefined && (
                            <div className="text-[11px] text-muted mt-0.5">
                              <span>Année</span> <span className="tabular-nums" data-no-i18n>{d.annee}</span>
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 align-top text-xs text-ink text-right tabular-nums whitespace-nowrap font-bold">
                          {montantText(d.montantPaye)}
                        </td>
                        {/* Payment details are filed from the card; until then
                            the declaration shows its amount only. */}
                        <td className="px-4 py-3 align-top text-xs text-muted whitespace-nowrap">—</td>
                        <td className="px-4 py-3 align-top text-xs text-muted whitespace-nowrap">—</td>
                        <td className="px-4 py-3 align-top text-xs text-muted whitespace-nowrap">—</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      ) : (
      <>
      {/* What waits for the accountant, and what is filled. */}
      <MetricStrip
        columns={2}
        className="!mt-0"
        items={[
          {
            label: 'Déclarations en attente',
            value: loading ? '…' : pendingCalculs.length.toLocaleString('fr-FR'),
            trend: loading ? undefined : sumsText(kpi.waiting),
            trendType: 'warn',
            subline: 'À remplir par le comptable',
            icon: <Clock className="w-4 h-4 text-accent" />,
          },
          {
            label: 'Déclarations remplies',
            value: loading ? '…' : rows.length.toLocaleString('fr-FR'),
            trend: loading ? undefined : sumsText(kpi.filled),
            trendType: 'sage',
            subline: 'Remplies par le comptable',
            icon: <CheckCheck className="w-4 h-4 text-accent" />,
          },
        ]}
      />
      <Panel
        title={<span className="text-[13px] tracking-[0.03em]">DECLARATION MENSUELLE DES IMPÔTS PROFESSIONNEL ET EXCEPTIONNEL SUR LES RÉMUNÉRATIONS</span>}
        padding="none"
      >
        {/* Search by taxpayer name — no text inside the field. */}
        <div className="px-6 py-4 border-b border-line">
          <label htmlFor="dgi-decl-name-search" className="block text-xs font-semibold text-ink mb-1.5">
            Rechercher un contribuable
          </label>
          <div className="relative max-w-md">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-faint pointer-events-none" />
            <input
              id="dgi-decl-name-search"
              type="text"
              value={nameQuery}
              onChange={(e) => setNameQuery(e.target.value)}
              autoComplete="off"
              className="w-full h-10 pl-9 pr-9 text-sm rounded-[10px] border border-line bg-surface text-ink focus:border-accent focus:outline-none transition-premium"
            />
            {nameQuery && (
              <button
                type="button"
                onClick={() => setNameQuery('')}
                aria-label="Effacer"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-muted hover:text-ink hover:bg-surface2 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
        {/* The titles are always shown; the rows are the saved cards, newest first. */}
        <div className="overflow-x-auto scroll-x-visible">
          <table className="premium-table premium-table--grid w-full min-w-[1000px] table-fixed text-left border-collapse font-sans">
            <thead>
              <tr className="border-b border-line bg-surface2/50">
                {TABLE_HEADERS.map((h) => (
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
                  <td colSpan={TABLE_HEADERS.length} className="px-4 py-8 text-center text-xs text-muted">
                    Chargement…
                  </td>
                </tr>
              ) : shownRows.length === 0 && shownPending.length === 0 ? (
                <tr>
                  <td colSpan={TABLE_HEADERS.length} className="px-4 py-8 text-center text-xs text-muted">
                    {loadError ||
                      (nameQuery.trim()
                        ? 'Aucun contribuable ne correspond à la recherche.'
                        : 'Aucune déclaration n’est encore enregistrée.')}
                  </td>
                </tr>
              ) : (
                <>
                {/* The declarations not filled yet, each with its own button. */}
                {shownPending.map((c) => {
                  const b = taxpayerById.get(c.contribuableId);
                  return (
                    <tr key={`pending-${c.id}`} className="hover:bg-surface2/30 transition-premium">
                      <td className={td}>
                        <div className="font-semibold break-words">{c.contribuableName || '—'}</div>
                        <div className="text-[11px] text-muted mt-0.5 break-words">{(b && adresseOf(b)) || '—'}</div>
                        <div className="text-[11px] text-muted mt-0.5">
                          Salaires du mois de {moisLabel(c.salairesMois)} {c.annee}
                        </div>
                      </td>
                      <td className={td}>—</td>
                      <td className={`${td} text-right`}>—</td>
                      <td className={td}>—</td>
                      <td className={td}>—</td>
                      <td className={td}>—</td>
                      <td className={td}>—</td>
                      <td className={`${td} text-right`}>
                        {canConfirm ? (
                          <Button variant="primary" size="sm" icon={<FilePen className="w-3.5 h-3.5" />} onClick={() => setFilling(c)}>
                            Fill in declaration
                          </Button>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {shownRows.map((d) => (
                  <tr key={d.id} className="hover:bg-surface2/30 transition-premium">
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
                    <td className={`${td} font-mono tabular-nums break-words`}>{d.numeroQuittance || '—'}</td>
                    <td className={`${td} font-mono tabular-nums whitespace-nowrap`} data-no-i18n>
                      {frDay(d.dateQuittance)}
                    </td>
                    {/* Filled — no button. */}
                    <td className={td} />
                  </tr>
                ))}
                </>
              )}
            </tbody>
          </table>
        </div>
      </Panel>
      </>
      )}

      {fillingIbp && canConfirm && (
        <FillIbpPaiementCard
          taxpayers={taxpayers}
          declarations={ibpDecls}
          paiements={ibpPaiements}
          actor={actor}
          onClose={() => setFillingIbp(false)}
        />
      )}

      {fillingTva && canConfirm && (
        <FillTvaPaiementCard
          taxpayers={taxpayers}
          declarations={tvaDecls}
          paiements={tvaPaiements}
          actor={actor}
          onClose={() => setFillingTva(false)}
        />
      )}

      {fillingIbpPetites && canConfirm && (
        <FillIbpPetitesAccountantCard taxpayers={taxpayers} onClose={() => setFillingIbpPetites(false)} />
      )}

      {filling && canConfirm && (
        <FillDeclarationCard
          taxpayers={taxpayers}
          calculs={calculs}
          rows={rows}
          actor={actor}
          initialCalcul={filling}
          onClose={() => setFilling(null)}
          onSaved={() => setFilling(null)}
        />
      )}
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
/**
 * The taxpayer name search above a table: a label, the field (no text inside
 * it) and its × to clear it — the same as on the IPR table.
 */
const TaxpayerNameSearch: React.FC<{ id: string; value: string; onChange: (v: string) => void }> = ({ id, value, onChange }) => (
  <div className="px-6 py-4 border-b border-line">
    <label htmlFor={id} className="block text-xs font-semibold text-ink mb-1.5">
      Rechercher un contribuable
    </label>
    <div className="relative max-w-md">
      <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-faint pointer-events-none" />
      <input
        id={id}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="off"
        className="w-full h-10 pl-9 pr-9 text-sm rounded-[10px] border border-line bg-surface text-ink focus:border-accent focus:outline-none transition-premium"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Effacer"
          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-muted hover:text-ink hover:bg-surface2 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  </div>
);

/**
 * The IBP-PE subtab's "Fill in declaration" card: the taxpayer search, then
 * Mode de paiement (Espèces), N° du récépissé and Date du récépissé. The rest
 * of its fields are added step by step.
 */
const FillIbpPetitesAccountantCard: React.FC<{ taxpayers: Business[]; onClose: () => void }> = ({
  taxpayers,
  onClose,
}) => {
  const [contribuable, setContribuable] = useState<Business | null>(null);
  /** MODE DE PAIEMENT — Espèces only, the app's sole payment method. */
  const [modePaiement, setModePaiement] = useState<DgiModePaiement>('Espèces');
  const [numeroRecepisse, setNumeroRecepisse] = useState('');
  const [dateRecepisse, setDateRecepisse] = useState('');
  const fieldClass = `${inputClass} border-line`;
  const labelClass = 'block text-xs font-semibold text-ink mb-1';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy/60 backdrop-blur-xs"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="bg-surface rounded-[18px] border border-line shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="shrink-0 px-6 py-4.5 border-b border-line flex items-center justify-between gap-3 bg-surface">
          <div className="min-w-0">
            <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent font-sans">
              Impôt sur les bénéfices et profits — petites entreprises
            </span>
            <h2 className="font-display text-lg font-bold text-ink tracking-tight">Fill in declaration</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-1.5 rounded-[8px] text-muted hover:text-ink hover:bg-surface2 transition-premium cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 scroll-y-smooth">
          <div className="p-6 space-y-5 min-w-0">
            <TaxpayerSearch
              id="dgi-acct-ibp-petites-contribuable"
              label="Contribuable"
              hint="Nom, NIF ou commune"
              taxpayers={taxpayers}
              value={contribuable}
              onChange={setContribuable}
              showAllOnFocus
            />
            {/* Mode de paiement — Espèces only, as on the TVA card. */}
            <div>
              <label htmlFor="dgi-acct-ibp-petites-mode" className={labelClass}>
                Mode de paiement
              </label>
              <select
                id="dgi-acct-ibp-petites-mode"
                value={modePaiement}
                onChange={(e) => setModePaiement(e.target.value as DgiModePaiement)}
                className={`${fieldClass} cursor-pointer`}
              >
                {DGI_MODES_PAIEMENT.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="dgi-acct-ibp-petites-num-recepisse" className={labelClass}>
                N° du récépissé
              </label>
              <input
                id="dgi-acct-ibp-petites-num-recepisse"
                type="text"
                autoComplete="off"
                value={numeroRecepisse}
                onChange={(e) => setNumeroRecepisse(e.target.value)}
                className={`${fieldClass} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="dgi-acct-ibp-petites-date-recepisse" className={labelClass}>
                Date du récépissé
              </label>
              <input
                id="dgi-acct-ibp-petites-date-recepisse"
                type="date"
                value={dateRecepisse}
                onChange={(e) => setDateRecepisse(e.target.value)}
                className={`${fieldClass} cursor-pointer`}
              />
            </div>
          </div>
        </div>
        <div className="shrink-0 px-6 py-3.5 border-t border-line bg-surface2/40 flex items-center justify-end gap-3">
          <Button variant="ghost" size="md" onClick={onClose}>
            Annuler
          </Button>
        </div>
      </div>
    </div>
  );
};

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
