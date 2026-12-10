import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  BadgeCheck,
  Clock3,
  FileText,
  FolderSearch,
  Hash,
  MapPin,
  Phone,
  Printer,
  ReceiptText,
  Scale,
  Search,
  UserRound,
  X,
} from 'lucide-react';
import type { Business } from '../../types';
import type { MontantDevise } from '../../services/dgiCalculImpotService';
import type { DgiDeclaration } from '../../services/dgiDeclarationService';
import type { DgiPaymentKind } from '../../services/dgiPaymentConfirmationService';
import { KINDS, KIND_INFO, useDgiPaymentRows, type DgiPaymentRow } from '../dgi/useDgiPaymentRows';
import { formatMontant } from '../dgi/DgiCalculImpotView';
import { fcText } from '../dgi/DgiTvaIbpPaymentCards';
import { DgiReceiptModal } from '../dgi/DgiReceiptModal';
import { Badge, Button, EmptyState, MetricStrip, Panel } from '../ui';
import { printHtmlNatively } from '../../utils/nativePrint';

/**
 * Field Agents → Taxpayer lookup, on the DGI portal.
 *
 * The same screen as the DPRNK lookup — a field agent types a taxpayer's name
 * (or NIF) and opens, in one place, every declaration filed for that taxpayer
 * (each one viewable and printable as a document) and every payment confirmed
 * — but read from the DGI database only: the IPR, TVA, IBP, IBP-PE, ACOMPTE,
 * SOLDE IBP-PE and IBP-MICRO declarations, the payments the accountant filled
 * in (quittance or récépissé) and their confirmations, exactly as the
 * Accountant tab shows them (useDgiPaymentRows). Never a DPRNK figure.
 *
 * Amounts are never added across taxes or currencies: the IPR is kept per
 * currency (CDF and USD), every other tax in Congolese francs (FC), and the
 * "Amounts by tax" panel shows each tax on its own line. Read-only: nothing is
 * recorded from here.
 *
 * Also the screen of the DGI Taxpayer Lookup Android app (src/dgiFieldApp).
 */

type DocFilter = 'all' | DgiPaymentKind;

const norm = (s?: string) => (s || '').trim().toLowerCase();
const fold = (s?: string) => norm(s).normalize('NFD').replace(/[̀-ͯ]/g, '');

const fmtDate = (iso?: string) => {
  if (!iso) return '—';
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00` : iso);
  return isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase() || 'TP';

const shortRef = (id: string) => id.replace(/[^a-z0-9]/gi, '').slice(-8).toUpperCase();

/** The declaration a row stands for, whatever its tax. */
const declarationOf = (r: DgiPaymentRow) =>
  (r.ipr || r.tva || r.ibp || r.ibpPetites || r.acompte || r.soldeIbpPetites || r.ibpMicro) as
    | { id: string; createdByName?: string; modePaiement?: string }
    | undefined;

/** A row's reference: its declaration's id, else its payment's. */
const refOf = (r: DgiPaymentRow) => shortRef(declarationOf(r)?.id || r.payment?.id || r.key);

/** What a declaration declared (its own amount, even once paid). */
const declaredOf = (r: DgiPaymentRow): MontantDevise[] => r.dueMontants;
/** What was paid on it: the IPR per currency, the other taxes in FC. */
const paidOf = (r: DgiPaymentRow): MontantDevise[] =>
  r.paidMontants ?? (typeof r.paidFigure === 'number' && Number.isFinite(r.paidFigure) ? [{ montant: r.paidFigure, devise: 'CDF' }] : []);

/** Adds amounts currency by currency — only ever within one tax. CDF first, then USD. */
const sumByDevise = (rows: DgiPaymentRow[], of: (r: DgiPaymentRow) => MontantDevise[] = declaredOf): MontantDevise[] => {
  const by = new Map<string, number>();
  for (const r of rows) for (const m of of(r)) if (Number.isFinite(m.montant)) by.set(m.devise, (by.get(m.devise) || 0) + m.montant);
  return (['CDF', 'USD'] as const).filter((d) => by.has(d)).map((d) => ({ devise: d, montant: Math.round((by.get(d) || 0) * 100) / 100 }));
};

/** An amount as on the Accountant tab: FC to the cent for francs, $ for dollars. */
const montantText = (m: MontantDevise) => (m.devise === 'CDF' ? fcText(m.montant) : formatMontant(m));

/** Amounts one under the other (one line per currency), or "—". */
const Amounts: React.FC<{ lines: string[]; className?: string }> = ({ lines, className = '' }) => {
  const shown = lines.filter((l) => l && l !== '—');
  if (shown.length === 0) return <span className={className}>—</span>;
  return (
    <span className={`inline-flex flex-col ${className}`}>
      {shown.map((l, i) => (
        <span key={i} className="tabular-nums whitespace-nowrap">
          {l}
        </span>
      ))}
    </span>
  );
};

/** The tax of a row: its code, as on the Accountant tab. */
const KindBadge: React.FC<{ kind: DgiPaymentKind }> = ({ kind }) => (
  <span
    className={`inline-flex px-2 py-0.5 rounded-[6px] text-[11px] font-bold tracking-[0.04em] whitespace-nowrap ${KIND_INFO[kind].badge}`}
    data-no-i18n
  >
    {KIND_INFO[kind].code}
  </span>
);

/** Where a declaration stands: confirmed, filled in (to confirm), or awaiting payment. */
const StateBadge: React.FC<{ row: DgiPaymentRow }> = ({ row }) => (
  <span className="inline-flex shrink-0 whitespace-nowrap">{stateBadgeOf(row)}</span>
);
const stateBadgeOf = (row: DgiPaymentRow) =>
  row.state === 'paid' ? (
    <Badge variant="sage" size="sm">
      Paid
    </Badge>
  ) : row.state === 'toConfirm' ? (
    <Badge variant="accent" size="sm">
      To confirm
    </Badge>
  ) : (
    <Badge variant="warn" size="sm">
      Awaiting payment
    </Badge>
  );

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/**
 * Prints one element on its own (as on the DPRNK lookup): the app's
 * stylesheets are copied into a hidden frame with only that element in it.
 */
function printElement(el: HTMLElement, title: string) {
  const styles = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'))
    .map((n) => n.outerHTML)
    .join('');
  const html =
    `<!doctype html><html lang="${document.documentElement.lang || 'fr'}"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>${styles}` +
    `<style>@page{size:A4 portrait;margin:12mm}html,body{background:#fff!important;margin:0}` +
    `.fa-doc-sheet{border:0!important;box-shadow:none!important;border-radius:0!important}</style></head>` +
    `<body>${el.outerHTML}</body></html>`;
  // In the Taxpayer Lookup Android app, the app prints the page itself.
  if (printHtmlNatively(html, title)) return;

  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  const win = frame.contentWindow;
  if (!doc || !win) {
    frame.remove();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  window.setTimeout(() => {
    win.focus();
    win.print();
    window.setTimeout(() => frame.remove(), 1500);
  }, 400);
}

const TH = 'px-4 py-3 text-[11px] font-bold uppercase tracking-[0.07em] text-faint text-left align-middle whitespace-nowrap';
const TD = 'px-4 py-3.5 text-xs text-ink align-middle';

export const DgiFieldTaxpayerLookup: React.FC = () => {
  // ── Data: the DGI declarations and payments, as on the Accountant tab ──
  const { taxpayers, taxpayersLoading, rows, iprPaiements, calculs, loading, loadError } = useDgiPaymentRows();

  // ── Search ──────────────────────────────────────────────────────────────
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [selected, setSelected] = useState<Business | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  // Keep the open file live if the record is edited in Registration.
  useEffect(() => {
    if (!selected) return;
    const fresh = taxpayers.find((t) => t.id === selected.id);
    if (fresh && fresh !== selected) setSelected(fresh);
  }, [taxpayers, selected]);

  const matches = useMemo(() => {
    const q = fold(query);
    if (!q || (selected && query === selected.businessName)) return [];
    const tokens = q.split(/\s+/);
    return taxpayers
      .filter((b) => {
        const hay = fold([b.businessName, b.ownerFullName, b.nif, b.nationalIdOrRccm, b.phoneNumber].join(' '));
        return tokens.every((t) => hay.includes(t));
      })
      .sort((a, b) => (a.businessName || '').localeCompare(b.businessName || ''))
      .slice(0, 12);
  }, [query, taxpayers, selected]);
  const showList = open && query.trim().length > 0 && !(selected && query === selected.businessName);

  const [docFilter, setDocFilter] = useState<DocFilter>('all');

  const choose = (b: Business) => {
    setSelected(b);
    setQuery(b.businessName || '');
    setOpen(false);
    setHi(0);
    setDocFilter('all');
  };
  const clear = () => {
    setSelected(null);
    setQuery('');
    setHi(0);
    input.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showList) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHi((h) => Math.min(h + 1, Math.max(matches.length - 1, 0)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHi((h) => Math.max(h - 1, 0));
    } else if (e.key === 'Enter' && matches[hi]) {
      e.preventDefault();
      choose(matches[hi]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  // ── The selected taxpayer's declarations (every tax), newest first ──────
  const declarations = useMemo<DgiPaymentRow[]>(
    () => (selected ? rows.filter((r) => r.contribuableId === selected.id) : []),
    [rows, selected],
  );
  const countOf = (k: DgiPaymentKind) => declarations.filter((d) => d.kind === k).length;
  const shownDocs = docFilter === 'all' ? declarations : declarations.filter((d) => d.kind === docFilter);

  // ── Payment history: every payment confirmed, newest first ──────────────
  const payments = useMemo(
    () =>
      declarations
        .filter((r) => r.state === 'paid' && r.confirmation)
        .sort((a, b) => (b.confirmation?.confirmedAt || '').localeCompare(a.confirmation?.confirmedAt || '')),
    [declarations],
  );

  const counts = useMemo(
    () => ({
      paid: declarations.filter((d) => d.state === 'paid').length,
      toConfirm: declarations.filter((d) => d.state === 'toConfirm').length,
      toFill: declarations.filter((d) => d.state === 'toFill').length,
    }),
    [declarations],
  );

  /** Amounts by tax — each tax on its own, each currency on its own. */
  const byTax = useMemo(
    () =>
      KINDS.map((k) => {
        const mine = declarations.filter((d) => d.kind === k);
        return {
          kind: k,
          count: mine.length,
          declared: sumByDevise(mine),
          paid: sumByDevise(mine.filter((d) => d.state === 'paid'), paidOf),
          toConfirm: sumByDevise(mine.filter((d) => d.state === 'toConfirm')),
          awaiting: sumByDevise(mine.filter((d) => d.state === 'toFill')),
        };
      }).filter((t) => t.count > 0),
    [declarations],
  );

  // ── Viewers ─────────────────────────────────────────────────────────────
  const [openDoc, setOpenDoc] = useState<DgiPaymentRow | null>(null);
  const [openReceipt, setOpenReceipt] = useState<DgiDeclaration | null>(null);
  /** An IPR payment has a printed receipt (as on the Accountant tab); the other taxes open their document. */
  const iprReceiptOf = (r: DgiPaymentRow) =>
    r.kind === 'ipr' && r.payment ? iprPaiements.find((p) => p.id === r.payment?.id) || null : null;

  const location = selected
    ? [selected.quartier, selected.commune, selected.ville].map((s) => (s || '').trim()).filter(Boolean).join(', ')
    : '';

  return (
    <div className="space-y-8">
      {/* ── Search ── */}
      <section
        className="relative rounded-[22px] border border-white/10 shadow-[0_18px_40px_-18px_oklch(22%_0.05_260/0.55)]"
        style={{
          background:
            'radial-gradient(ellipse at 100% 0%, oklch(68% 0.14 42 / 0.30), transparent 55%), linear-gradient(150deg, oklch(34% 0.058 258) 0%, oklch(25% 0.045 260) 100%)',
        }}
      >
        <div className="p-6 sm:p-8 flex flex-col lg:flex-row lg:items-end gap-6">
          <div className="lg:w-[38%] shrink-0">
            <span className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: 'oklch(78% 0.12 45)' }}>
              Field lookup
            </span>
            <h2 className="font-display text-[26px] leading-tight font-bold text-white tracking-tight mt-1">Find a taxpayer</h2>
            <p className="text-[13px] text-white/70 mt-2 leading-relaxed">
              Search by name or NIF to open their declaration documents and payment history.
            </p>
          </div>

          <div ref={box} className="relative flex-1 min-w-0">
            <label htmlFor="dgi-fa-taxpayer-search" className="sr-only">
              Search a taxpayer
            </label>
            <Search className="w-5 h-5 text-muted absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="dgi-fa-taxpayer-search"
              ref={input}
              type="text"
              autoComplete="off"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setOpen(true);
                setHi(0);
              }}
              onFocus={() => setOpen(true)}
              onKeyDown={onKeyDown}
              placeholder="Taxpayer name or NIF…"
              role="combobox"
              aria-expanded={showList}
              aria-controls="dgi-fa-taxpayer-results"
              className="w-full h-14 pl-12 pr-12 rounded-[14px] bg-paper border border-white/40 text-[15px] text-ink placeholder:text-faint shadow-[0_8px_24px_-10px_oklch(10%_0.03_260/0.6)] focus:outline-none focus:ring-4 focus:ring-accent/25 focus:border-accent transition-premium font-sans"
            />
            {query && (
              <button
                type="button"
                onClick={clear}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-[8px] text-muted hover:text-ink hover:bg-surface2 cursor-pointer transition-premium"
              >
                <X className="w-4 h-4" />
              </button>
            )}

            {showList && (
              <div
                id="dgi-fa-taxpayer-results"
                role="listbox"
                className="absolute z-30 left-0 right-0 mt-2 rounded-[14px] border border-line bg-surface shadow-2xl overflow-hidden"
              >
                {taxpayersLoading ? (
                  <div className="px-4 py-4 text-xs text-muted">Loading taxpayers…</div>
                ) : matches.length === 0 ? (
                  <div className="px-4 py-4 text-xs text-muted">No taxpayer matches this search.</div>
                ) : (
                  <ul className="max-h-80 overflow-y-auto scrollbar-thin py-1.5">
                    {matches.map((b, i) => (
                      <li key={b.id} role="option" aria-selected={i === hi}>
                        <button
                          type="button"
                          onMouseEnter={() => setHi(i)}
                          onClick={() => choose(b)}
                          className={`w-full flex items-center gap-3 px-4 py-2.5 text-left cursor-pointer transition-premium ${
                            i === hi ? 'bg-accent-soft' : 'hover:bg-surface2'
                          }`}
                        >
                          <span className="w-8 h-8 rounded-[9px] bg-navy/90 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                            {initialsOf(b.businessName || '')}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-semibold text-ink">{b.businessName || '—'}</span>
                            <span className="block truncate text-[11px] text-muted">
                              {[b.ownerFullName, [b.quartier, b.commune].filter(Boolean).join(', ')].filter(Boolean).join(' · ') || '—'}
                            </span>
                          </span>
                          {b.nif ? (
                            <span className="shrink-0 font-mono text-[11px] text-muted bg-surface2 border border-line rounded-[6px] px-1.5 py-0.5">
                              {b.nif}
                            </span>
                          ) : null}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {!selected ? (
        <Panel padding="lg">
          <EmptyState
            icon={<FolderSearch className="w-5 h-5" />}
            title="No taxpayer selected"
            description="Look up a taxpayer above to see the declarations filed in their name and every payment on record."
          />
        </Panel>
      ) : (
        <>
          {/* ── Identity ── */}
          <Panel padding="none">
            <div className="p-5 sm:p-6 flex flex-col md:flex-row md:items-center gap-5">
              <span className="w-14 h-14 rounded-[16px] bg-accent text-white font-display text-xl font-bold flex items-center justify-center shrink-0 shadow-[0_10px_24px_-10px_var(--color-accent)]">
                {initialsOf(selected.businessName || '')}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h3 className="font-display text-xl font-bold text-ink tracking-tight truncate">{selected.businessName || '—'}</h3>
                  {selected.status && (
                    <Badge variant={selected.status === 'Active' ? 'sage' : 'warn'} size="sm">
                      {selected.status}
                    </Badge>
                  )}
                </div>
                <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <Hash className="w-3.5 h-3.5" />
                    NIF <span className="font-mono text-ink">{selected.nif || '—'}</span>
                  </span>
                  {selected.ownerFullName && (
                    <span className="inline-flex items-center gap-1.5">
                      <UserRound className="w-3.5 h-3.5" />
                      <span className="text-ink">{selected.ownerFullName}</span>
                    </span>
                  )}
                  {selected.phoneNumber && (
                    <span className="inline-flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5" />
                      <span className="text-ink tabular-nums">{selected.phoneNumber}</span>
                    </span>
                  )}
                  {(location || selected.physicalAddress) && (
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5" />
                      <span className="text-ink">{[selected.physicalAddress, location].filter(Boolean).join(', ')}</span>
                    </span>
                  )}
                </div>
              </div>
              <Button variant="ghost" size="md" icon={<X className="w-4 h-4" />} onClick={clear}>
                Close file
              </Button>
            </div>
          </Panel>

          {/* Not all of the DGI records could be read: say so, rather than show an
              incomplete file as a taxpayer with nothing declared or paid. */}
          {loadError && (
            <div
              role="alert"
              className="flex items-start gap-3 px-5 py-4 rounded-[14px] border border-danger/30 bg-danger/10 text-sm text-danger"
            >
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <div>
                <div className="font-semibold">{loadError}</div>
                <div className="text-xs mt-0.5">
                  Some records could not be loaded — this file may be incomplete. Check the internet connection, then reload.
                </div>
              </div>
            </div>
          )}
          {loading && !loadError && (
            <div className="flex items-center gap-2 px-5 py-3 rounded-[14px] border border-line bg-surface2/60 text-xs text-muted">
              <Clock3 className="w-3.5 h-3.5" />
              Loading this taxpayer's declarations and payments…
            </div>
          )}

          {/* ── Figures: counts (amounts stay tax by tax, below) ── */}
          <MetricStrip
            columns={4}
            className="max-sm:grid-cols-2 max-sm:gap-3"
            items={[
              {
                label: 'Declarations',
                value: declarations.length,
                subline: 'Declarations filed for this taxpayer',
                icon: <FileText className="w-4 h-4 text-accent" />,
              },
              {
                label: 'Paid',
                value: counts.paid,
                trend: `${payments.length} ${payments.length === 1 ? 'payment' : 'payments'}`,
                trendType: 'sage',
                subline: 'Payments confirmed with their reference',
                icon: <BadgeCheck className="w-4 h-4 text-sage" />,
              },
              {
                label: 'To confirm',
                value: counts.toConfirm,
                subline: 'Filled in by the accountant — payment to confirm',
                icon: <Clock3 className="w-4 h-4 text-accent" />,
              },
              {
                label: 'Awaiting payment',
                value: counts.toFill,
                trend: counts.toFill > 0 ? `${counts.toFill} unpaid` : 'Up to date',
                trendType: counts.toFill > 0 ? 'warn' : 'sage',
                subline: 'Declared, not yet paid',
                icon: <AlertCircle className="w-4 h-4 text-warn" />,
              },
            ]}
          />

          {/* ── Amounts by tax ── */}
          <Panel
            title="Amounts by tax"
            subtitle="Each tax on its own — the IPR per currency, the other taxes in Congolese francs (FC)"
            padding="none"
          >
            {byTax.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<Scale className="w-5 h-5" />}
                  title="No declarations"
                  description="No declaration has been filed for this taxpayer yet."
                />
              </div>
            ) : (
              <>
              {/* On a phone: one card per tax (the table needs a wide screen). */}
              <ul className="sm:hidden divide-y divide-line">
                {byTax.map((t) => (
                  <li key={t.kind} className="px-4 py-4">
                    <div className="flex items-center justify-between gap-3">
                      <span className="flex items-center gap-2 min-w-0">
                        <KindBadge kind={t.kind} />
                        <span className="text-xs text-muted truncate">{KIND_INFO[t.kind].short}</span>
                      </span>
                      <span className="text-xs text-muted whitespace-nowrap">
                        {t.count} <span>{t.count === 1 ? 'declaration' : 'declarations'}</span>
                      </span>
                    </div>
                    <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                      {(
                        [
                          ['Amount declared', t.declared, 'text-ink'],
                          ['Amount paid', t.paid, 'text-sage'],
                          ['To confirm', t.toConfirm, 'text-accent-dark'],
                          ['Awaiting payment', t.awaiting, 'text-warn'],
                        ] as const
                      ).map(([label, m, tone]) => (
                        <div key={label} className="min-w-0">
                          <dt className="text-[10.5px] font-bold uppercase tracking-[0.06em] text-muted">{label}</dt>
                          <dd className={`mt-0.5 font-semibold ${tone}`}>
                            <Amounts lines={m.map(montantText)} />
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </li>
                ))}
              </ul>
              <div className="hidden sm:block overflow-x-auto scrollbar-thin">
                <table className="premium-table w-full min-w-[820px] text-left border-collapse font-sans">
                  <thead>
                    <tr className="border-b border-line bg-surface2/50">
                      <th scope="col" className={TH}>Tax</th>
                      <th scope="col" className={`${TH} text-right`}>Declarations</th>
                      <th scope="col" className={`${TH} text-right`}>Amount declared</th>
                      <th scope="col" className={`${TH} text-right`}>Amount paid</th>
                      <th scope="col" className={`${TH} text-right`}>To confirm</th>
                      <th scope="col" className={`${TH} text-right`}>Awaiting payment</th>
                    </tr>
                  </thead>
                  <tbody>
                    {byTax.map((t) => (
                      <tr key={t.kind} className="border-b border-line last:border-0">
                        <td className={TD}>
                          <div className="flex items-center gap-2.5">
                            <KindBadge kind={t.kind} />
                            <span className="text-muted truncate">{KIND_INFO[t.kind].short}</span>
                          </div>
                        </td>
                        <td className={`${TD} text-right tabular-nums`}>{t.count}</td>
                        <td className={`${TD} text-right font-semibold`}>
                          <Amounts lines={t.declared.map(montantText)} />
                        </td>
                        <td className={`${TD} text-right font-semibold text-sage`}>
                          <Amounts lines={t.paid.map(montantText)} />
                        </td>
                        <td className={`${TD} text-right font-semibold text-accent-dark`}>
                          <Amounts lines={t.toConfirm.map(montantText)} />
                        </td>
                        <td className={`${TD} text-right font-semibold text-warn`}>
                          <Amounts lines={t.awaiting.map(montantText)} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </>
            )}
          </Panel>

          {/* ── Declaration documents ── */}
          <Panel
            title="Declaration documents"
            subtitle="Every declaration filed in this taxpayer's name"
            padding="none"
            actions={
              <div className="flex items-center gap-1.5 flex-wrap justify-end" role="group" aria-label="Filter declarations">
                {(['all', ...KINDS] as DocFilter[]).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setDocFilter(f)}
                    aria-pressed={docFilter === f}
                    className={`px-2.5 py-1.5 rounded-[8px] text-[12px] font-medium transition-premium cursor-pointer ${
                      docFilter === f
                        ? 'bg-accent text-white font-semibold'
                        : 'bg-surface text-muted hover:bg-line hover:text-ink border border-line'
                    }`}
                  >
                    {f === 'all' ? (
                      'All'
                    ) : (
                      <span data-no-i18n>
                        {KIND_INFO[f].code} <span className="opacity-70 tabular-nums">{countOf(f)}</span>
                      </span>
                    )}
                  </button>
                ))}
              </div>
            }
          >
            {shownDocs.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<FileText className="w-5 h-5" />}
                  title="No declarations"
                  description="No declaration of this type has been filed for this taxpayer yet."
                />
              </div>
            ) : (
              <>
                {/* On a phone: one card per declaration (the table needs a wide screen). */}
                <ul className="sm:hidden divide-y divide-line">
                  {shownDocs.map((d) => (
                    <li key={d.key} className="px-4 py-4">
                      <div className="flex items-start gap-3">
                        <span className="w-9 h-9 rounded-[10px] bg-accent-soft text-accent flex items-center justify-center shrink-0">
                          <FileText className="w-4 h-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-3">
                            <KindBadge kind={d.kind} />
                            <Amounts lines={declaredOf(d).map(montantText)} className="font-semibold text-ink text-sm text-right" />
                          </div>
                          <div className="mt-1 text-xs text-muted">
                            <span className="font-mono">{refOf(d)}</span> · {d.objet}
                          </div>
                          <div className="mt-0.5 text-xs text-muted tabular-nums">
                            <span>Filed on</span> {fmtDate(d.declaredAt)}
                          </div>
                          <div className="mt-2.5 flex items-center justify-between gap-3">
                            <span className="inline-flex items-center gap-2 min-w-0">
                              <StateBadge row={d} />
                              {d.payment && d.payment.piece !== '—' && (
                                <span className="font-mono text-[11px] text-muted truncate">{d.payment.piece}</span>
                              )}
                            </span>
                            <Button variant="secondary" size="sm" icon={<ArrowUpRight className="w-3.5 h-3.5" />} onClick={() => setOpenDoc(d)}>
                              View
                            </Button>
                          </div>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="hidden sm:block overflow-x-auto scrollbar-thin">
                  <table className="premium-table w-full min-w-[860px] text-left border-collapse font-sans">
                    <thead>
                      <tr className="border-b border-line bg-surface2/50">
                        <th scope="col" className={TH}>Document</th>
                        <th scope="col" className={TH}>Covers</th>
                        <th scope="col" className={TH}>Filed on</th>
                        <th scope="col" className={`${TH} text-right`}>Amount due</th>
                        <th scope="col" className={TH}>Payment</th>
                        <th scope="col" className={`${TH} text-right`}>
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {shownDocs.map((d) => (
                        <tr key={d.key} className="border-b border-line last:border-0 hover:bg-surface2/40 transition-premium">
                          <td className={TD}>
                            <div className="flex items-center gap-3">
                              <span className="w-9 h-9 rounded-[10px] bg-accent-soft text-accent flex items-center justify-center shrink-0">
                                <FileText className="w-4 h-4" />
                              </span>
                              <span className="min-w-0">
                                <KindBadge kind={d.kind} />
                                <span className="block font-mono text-[11px] text-muted mt-0.5">{refOf(d)}</span>
                              </span>
                            </div>
                          </td>
                          <td className={`${TD} text-muted`}>{d.objet}</td>
                          <td className={`${TD} tabular-nums whitespace-nowrap`}>{fmtDate(d.declaredAt)}</td>
                          <td className={`${TD} text-right font-semibold`}>
                            <Amounts lines={declaredOf(d).map(montantText)} />
                          </td>
                          <td className={TD}>
                            <span className="inline-flex flex-col gap-0.5">
                              <StateBadge row={d} />
                              {d.state === 'paid' && d.confirmation ? (
                                <span className="font-mono text-[11px] text-muted">Réf. {d.confirmation.reference}</span>
                              ) : d.payment && d.payment.piece !== '—' ? (
                                <span className="font-mono text-[11px] text-muted">{d.payment.piece}</span>
                              ) : null}
                            </span>
                          </td>
                          <td className={`${TD} text-right`}>
                            <Button variant="secondary" size="sm" icon={<ArrowUpRight className="w-3.5 h-3.5" />} onClick={() => setOpenDoc(d)}>
                              View
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Panel>

          {/* ── Payment history ── */}
          <Panel title="Payment history" subtitle="Every payment confirmed for this taxpayer, newest first" padding="none">
            {payments.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<ReceiptText className="w-5 h-5" />}
                  title="No payments yet"
                  description="No payment from this taxpayer has been confirmed."
                />
              </div>
            ) : (
              <>
                {/* On a phone: one card per payment (the table needs a wide screen). */}
                <ul className="sm:hidden divide-y divide-line">
                  {payments.map((p) => {
                    const receipt = iprReceiptOf(p);
                    return (
                      <li key={p.key} className="px-4 py-4">
                        <div className="flex items-start justify-between gap-3">
                          <span className="min-w-0">
                            <KindBadge kind={p.kind} />
                            <span className="block mt-1 text-xs text-muted">{p.objet}</span>
                          </span>
                          <Amounts lines={paidOf(p).map(montantText)} className="font-semibold text-ink text-sm text-right" />
                        </div>
                        <div className="mt-1 text-xs text-muted tabular-nums">
                          {fmtDate(p.confirmation?.confirmedAt)} · <span className="font-mono">{p.payment?.piece || '—'}</span>
                        </div>
                        <div className="mt-0.5 text-xs text-muted">
                          <span className="font-mono">Réf. {p.confirmation?.reference || '—'}</span> · {p.payment?.mode || '—'}
                        </div>
                        <div className="mt-2.5 flex justify-end">
                          {receipt ? (
                            <Button variant="ghost" size="sm" icon={<ReceiptText className="w-3.5 h-3.5" />} onClick={() => setOpenReceipt(receipt)}>
                              Receipt
                            </Button>
                          ) : (
                            <Button variant="ghost" size="sm" icon={<ArrowUpRight className="w-3.5 h-3.5" />} onClick={() => setOpenDoc(p)}>
                              View
                            </Button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
                <div className="hidden sm:block overflow-x-auto scrollbar-thin">
                  <table className="premium-table w-full min-w-[900px] text-left border-collapse font-sans">
                    <thead>
                      <tr className="border-b border-line bg-surface2/50">
                        <th scope="col" className={TH}>Date</th>
                        <th scope="col" className={TH}>Payment slip</th>
                        <th scope="col" className={TH}>For</th>
                        <th scope="col" className={TH}>Reference</th>
                        <th scope="col" className={TH}>Mode</th>
                        <th scope="col" className={`${TH} text-right`}>Amount</th>
                        <th scope="col" className={`${TH} text-right`}>
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {payments.map((p) => {
                        const receipt = iprReceiptOf(p);
                        return (
                          <tr key={p.key} className="border-b border-line last:border-0 hover:bg-surface2/40 transition-premium">
                            <td className={`${TD} tabular-nums whitespace-nowrap`}>{fmtDate(p.confirmation?.confirmedAt)}</td>
                            <td className={TD}>
                              <span className="block font-mono text-[12px] whitespace-nowrap">{p.payment?.piece || '—'}</span>
                              {p.payment?.pieceDate && (
                                <span className="block text-[11px] text-muted tabular-nums">{fmtDate(p.payment.pieceDate)}</span>
                              )}
                            </td>
                            <td className={TD}>
                              <KindBadge kind={p.kind} />
                              <span className="block text-[11px] text-muted mt-0.5 truncate max-w-[240px]" title={p.objet}>
                                {p.objet}
                              </span>
                            </td>
                            <td className={`${TD} font-mono text-[12px]`}>{p.confirmation?.reference || '—'}</td>
                            <td className={TD}>{p.payment?.mode || '—'}</td>
                            <td className={`${TD} text-right font-semibold`}>
                              <Amounts lines={paidOf(p).map(montantText)} />
                            </td>
                            <td className={`${TD} text-right`}>
                              {receipt ? (
                                <Button variant="ghost" size="sm" icon={<ReceiptText className="w-3.5 h-3.5" />} onClick={() => setOpenReceipt(receipt)}>
                                  Receipt
                                </Button>
                              ) : (
                                <Button variant="ghost" size="sm" icon={<ArrowUpRight className="w-3.5 h-3.5" />} onClick={() => setOpenDoc(p)}>
                                  View
                                </Button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Panel>
        </>
      )}

      {openDoc && selected && <DgiDeclarationDocumentModal row={openDoc} taxpayer={selected} onClose={() => setOpenDoc(null)} />}
      <DgiReceiptModal payment={openReceipt} calculs={calculs} onClose={() => setOpenReceipt(null)} />
    </div>
  );
};

/** One DGI declaration as a document: who, what, how much, and where its payment stands. */
const DgiDeclarationDocumentModal: React.FC<{
  row: DgiPaymentRow;
  taxpayer: Business;
  onClose: () => void;
}> = ({ row, taxpayer, onClose }) => {
  const sheet = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const info = KIND_INFO[row.kind];
  const decl = declarationOf(row);
  const address =
    row.adresse ||
    [taxpayer.physicalAddress, taxpayer.quartier, taxpayer.commune].map((s) => (s || '').trim()).filter(Boolean).join(', ');
  const declaredName = row.contribuableName || taxpayer.businessName;
  const mode = row.payment?.mode || decl?.modePaiement || '';
  const c = row.confirmation;

  const field = (label: string, value: React.ReactNode, mono = false) => (
    <div className="min-w-0">
      <div className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-muted">{label}</div>
      <div className={`mt-1 text-[13px] text-ink break-words ${mono ? 'font-mono' : ''}`}>{value || '—'}</div>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy/60 backdrop-blur-xs"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dgi-fa-doc-title"
        className="bg-paper rounded-[22px] border border-white/40 shadow-[0_30px_80px_-20px_oklch(15%_0.04_260/0.6)] w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden"
        style={{ '--color-muted': 'var(--color-ink)', '--color-faint': 'var(--color-ink)' } as React.CSSProperties}
      >
        <div
          className="shrink-0 px-6 py-5 flex items-start justify-between gap-4"
          style={{
            background:
              'radial-gradient(ellipse at 100% 0%, oklch(68% 0.14 42 / 0.32), transparent 60%), linear-gradient(150deg, oklch(34% 0.058 258) 0%, oklch(26.5% 0.045 260) 100%)',
          }}
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <span className="w-11 h-11 rounded-[13px] bg-white/12 border border-white/20 text-white flex items-center justify-center shrink-0 backdrop-blur-sm">
              <FileText className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <span className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: 'oklch(78% 0.12 45)' }} data-no-i18n>
                {info.code}
              </span>
              <h2 id="dgi-fa-doc-title" className="font-display text-[22px] font-bold text-white tracking-tight leading-tight">
                Declaration document
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-[9px] text-white/70 hover:text-white hover:bg-white/10 transition-premium cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-6">
          <div ref={sheet} className="fa-doc-sheet bg-surface rounded-[16px] border border-line p-6 space-y-6 font-sans text-ink">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-line">
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent">DGI</div>
                <div className="font-display text-base font-bold mt-0.5 leading-snug">{info.title}</div>
                <div className="text-xs text-muted mt-0.5">Declaration</div>
              </div>
              <div className="text-right text-xs shrink-0">
                <div className="text-muted">Ref.</div>
                <div className="font-mono font-semibold">{refOf(row)}</div>
                <div className="text-muted mt-1.5">Filed on</div>
                <div className="font-semibold tabular-nums">{fmtDate(row.declaredAt)}</div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
              {field('Taxpayer', declaredName)}
              {field('NIF', row.contribuableNif || taxpayer.nif, true)}
              {field('Address', address)}
              {field('Covers', row.objet)}
              {field('Payment method', mode)}
              {field('Filed by', decl?.createdByName)}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded-[12px] bg-surface2/60 border border-line px-5 py-4">
                <div className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-muted">Amount due</div>
                <div className="font-display text-2xl font-bold mt-1">
                  <Amounts lines={declaredOf(row).map(montantText)} />
                </div>
              </div>
              <div
                className={`rounded-[12px] border px-5 py-4 ${
                  row.state === 'paid'
                    ? 'bg-sage/10 border-sage/30'
                    : row.state === 'toConfirm'
                      ? 'bg-accent-soft/50 border-accent/30'
                      : 'bg-warn/10 border-warn/30'
                }`}
              >
                <div className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-muted">Payment</div>
                <div className="mt-1 text-xs space-y-0.5">
                  <div
                    className={`font-semibold text-sm ${
                      row.state === 'paid' ? 'text-sage' : row.state === 'toConfirm' ? 'text-accent-dark' : ''
                    }`}
                  >
                    {row.state === 'paid' ? 'Paid' : row.state === 'toConfirm' ? 'Filled in — payment to confirm' : 'Awaiting payment'}
                  </div>
                  {row.payment && paidOf(row).length > 0 && (
                    <div>
                      <span>Amount paid</span>{' '}
                      <span className="font-semibold tabular-nums">{paidOf(row).map(montantText).join(' · ')}</span>
                    </div>
                  )}
                  {row.payment && row.payment.piece !== '—' && (
                    <div>
                      <span className="font-mono font-semibold">{row.payment.piece}</span>
                      {row.payment.pieceDate && <span className="tabular-nums"> · {fmtDate(row.payment.pieceDate)}</span>}
                    </div>
                  )}
                  {c && (
                    <>
                      <div>
                        Reference <span className="font-mono">{c.reference}</span>
                      </div>
                      <div className="tabular-nums">
                        <span>Confirmed on</span> {fmtDate(c.confirmedAt)}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="shrink-0 px-6 py-4 border-t border-line bg-surface2/40 flex items-center justify-end gap-2">
          <Button variant="ghost" size="md" onClick={onClose}>
            Close
          </Button>
          <Button
            variant="primary"
            size="md"
            icon={<Printer className="w-4 h-4" />}
            onClick={() => sheet.current && printElement(sheet.current, `${info.code} — ${declaredName}`)}
          >
            Print
          </Button>
        </div>
      </div>
    </div>
  );
};
