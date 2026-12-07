import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  X,
  FileText,
  ReceiptText,
  Printer,
  Hash,
  Phone,
  MapPin,
  UserRound,
  Wallet,
  AlertCircle,
  BadgeCheck,
  FolderSearch,
  ArrowUpRight,
  Building2,
} from 'lucide-react';
import { Business, Payment } from '../../types';
import { subscribeToBusinesses, subscribeToPayments } from '../../services/dbService';
import { FoncierCalculation, subscribeToFoncierCalculations } from '../../services/foncierCalculationService';
import { TaxCalculation, subscribeToTaxCalculations } from '../../services/taxCalculationService';
import {
  BankConfirmation,
  DeclarationKind,
  PaymentReceipt,
  RECEIPT_KIND_LABELS,
  confirmationId,
  receiptNumberOf,
  subscribeToBankConfirmations,
} from '../../services/bankConfirmationService';
import { NotePerception, noteReceipt, subscribeToNotesPerception } from '../../services/notePerceptionService';
import { FoncierCalcVerticalTable, LocatifCalcVerticalTable } from '../declarations/CalcTables';
import { DeclarationReceiptModal } from '../bank/DeclarationReceiptModal';
import { OfficialReceiptModal } from '../OfficialReceiptModal';
import { Badge, Button, EmptyState, MetricStrip, Panel } from '../ui';
import { formatMoney } from '../../utils/money';
import { printHtmlNatively } from '../../utils/nativePrint';

/**
 * Field Agents → Taxpayer lookup.
 *
 * A field agent types a taxpayer's name (or NIF) and opens, in one place,
 * every declaration filed for that taxpayer — each one viewable and printable
 * as a document — and the full history of what they have paid: bank-confirmed
 * declaration payments, notes de perception settled at the accountant, and
 * counter receipts. Read-only: nothing is recorded from here.
 */

type DocFilter = 'all' | DeclarationKind;

interface DeclarationDoc {
  key: string;
  kind: DeclarationKind;
  calc: FoncierCalculation | TaxCalculation;
  amountUSD: number;
  filedAt: string;
  filedBy: string;
  /** What the declaration covers: its properties (foncier) or gross rent (locatif). */
  propertyCount?: number;
  grossRentUSD?: number;
  confirmation?: BankConfirmation;
}

interface PaymentRow {
  key: string;
  date: string;
  receiptNumber: string;
  forLabel: string;
  detail: string;
  reference: string;
  mode: string;
  amountUSD: number;
  voided: boolean;
  receipt?: PaymentReceipt;
  counterPayment?: Payment;
}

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

/**
 * What a declaration covers. Number and words are separate text nodes so the
 * language toggle translates the words ("2 properties" → "2 propriétés").
 */
const Covers: React.FC<{ doc: { propertyCount?: number; grossRentUSD?: number } }> = ({ doc }) =>
  doc.propertyCount !== undefined ? (
    <>
      {doc.propertyCount} <span>{doc.propertyCount === 1 ? 'property' : 'properties'}</span>
    </>
  ) : (
    <>
      <span>Gross rent</span> {formatMoney(doc.grossRentUSD)}
    </>
  );

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/**
 * Prints one element on its own: the app's stylesheets are copied into a
 * hidden frame with only that element in it, so the page around the modal
 * (sidebar, header, table) never reaches the paper.
 */
function printElement(el: HTMLElement, title: string) {
  const styles = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'))
    .map((n) => n.outerHTML)
    .join('');
  const html =
    `<!doctype html><html lang="${document.documentElement.lang || 'en'}"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>${styles}` +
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
  const go = () => {
    win.focus();
    win.print();
    window.setTimeout(() => frame.remove(), 1500);
  };
  // Give linked stylesheets a moment to load in the frame.
  window.setTimeout(go, 400);
}

const TH = 'px-4 py-3 text-[11px] font-bold uppercase tracking-[0.07em] text-faint text-left align-middle whitespace-nowrap';
const TD = 'px-4 py-3.5 text-xs text-ink align-middle';

export const FieldTaxpayerLookup: React.FC = () => {
  // ── Data ────────────────────────────────────────────────────────────────
  const [taxpayers, setTaxpayers] = useState<Business[]>([]);
  const [taxpayersLoaded, setTaxpayersLoaded] = useState(false);
  const [fonciers, setFonciers] = useState<FoncierCalculation[]>([]);
  const [locatifs, setLocatifs] = useState<TaxCalculation[]>([]);
  const [confirmations, setConfirmations] = useState<BankConfirmation[]>([]);
  const [notes, setNotes] = useState<NotePerception[]>([]);
  const [counterPayments, setCounterPayments] = useState<Payment[]>([]);

  useEffect(
    () =>
      subscribeToBusinesses(
        (d) => {
          setTaxpayers(d || []);
          setTaxpayersLoaded(true);
        },
        () => setTaxpayersLoaded(true),
        null
      ),
    []
  );
  useEffect(() => subscribeToFoncierCalculations((d) => setFonciers(d || [])), []);
  useEffect(() => subscribeToTaxCalculations((d) => setLocatifs(d || [])), []);
  useEffect(() => subscribeToBankConfirmations((d) => setConfirmations(d || [])), []);
  useEffect(() => subscribeToNotesPerception((d) => setNotes(d || [])), []);
  useEffect(() => subscribeToPayments((d) => setCounterPayments(d || []), undefined, null), []);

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

  // ── The selected taxpayer's declarations ────────────────────────────────
  const confirmationById = useMemo(() => new Map(confirmations.map((c) => [c.id, c])), [confirmations]);

  const declarations = useMemo<DeclarationDoc[]>(() => {
    if (!selected) return [];
    const name = norm(selected.businessName);
    const foncierDocs: DeclarationDoc[] = fonciers
      .filter((c) => c.bailleurId === selected.id)
      .map((c) => ({
        key: `foncier_${c.id}`,
        kind: 'foncier',
        calc: c,
        amountUSD: c.totalImpotDuUSD,
        filedAt: c.createdAt,
        filedBy: c.createdByName,
        propertyCount: c.lines.length,
        confirmation: confirmationById.get(confirmationId('foncier', c.id)),
      }));
    // Same rule as the Tax Payer Profile: filed in their name (as bailleur or
    // locataire), or filed by a bailleur with them among the locataires.
    const locatifDocs: DeclarationDoc[] = locatifs
      .filter((c) => {
        if (c.contribuableType === 'bailleur' && c.contribuableRefId === selected.id) return true;
        if (name && norm(c.contribuableName) === name) return true;
        return !!name && (c.locataires || []).some((l) => norm(l.name) === name);
      })
      .map((c) => ({
        key: `locatif_${c.id}`,
        kind: 'locatif',
        calc: c,
        amountUSD: c.soldeUSD,
        filedAt: c.createdAt,
        filedBy: c.createdByName,
        grossRentUSD: c.revenuBrutUSD,
        confirmation: confirmationById.get(confirmationId('locatif', c.id)),
      }));
    return [...foncierDocs, ...locatifDocs].sort((a, b) => b.filedAt.localeCompare(a.filedAt));
  }, [selected, fonciers, locatifs, confirmationById]);

  const [docFilter, setDocFilter] = useState<DocFilter>('all');
  const shownDocs = docFilter === 'all' ? declarations : declarations.filter((d) => d.kind === docFilter);

  // ── The selected taxpayer's payment history ─────────────────────────────
  const payments = useMemo<PaymentRow[]>(() => {
    if (!selected) return [];
    const rows: PaymentRow[] = [];
    // Declaration payments confirmed by the bank.
    for (const d of declarations) {
      const c = d.confirmation;
      if (!c) continue;
      rows.push({
        key: c.id,
        date: c.confirmedAt,
        receiptNumber: receiptNumberOf(c),
        forLabel: RECEIPT_KIND_LABELS[c.kind],
        detail: c.detail || '',
        reference: c.reference,
        mode: c.modePaiement || '—',
        amountUSD: c.amountUSD,
        voided: false,
        receipt: c,
      });
    }
    // Notes de perception settled at the accountant — matched on NIF when the
    // note carries one, else on the taxpayer's name.
    const nif = norm(selected.nif);
    const name = norm(selected.businessName);
    for (const n of notes) {
      const r = noteReceipt(n);
      if (!r) continue;
      const rNif = norm(r.contribuableNif);
      const mine = nif && rNif ? rNif === nif : !!name && norm(r.contribuableName) === name;
      if (!mine) continue;
      rows.push({
        key: r.id,
        date: r.confirmedAt,
        receiptNumber: receiptNumberOf(r),
        forLabel: RECEIPT_KIND_LABELS.notePerception,
        detail: r.detail || '',
        reference: r.reference,
        mode: r.modePaiement || '—',
        amountUSD: r.amountUSD,
        voided: false,
        receipt: r,
      });
    }
    // Receipts issued at the counter.
    for (const p of counterPayments) {
      if (p.businessId !== selected.id && p.taxpayerId !== selected.id) continue;
      rows.push({
        key: p.id,
        date: p.paidAt || p.paymentDate || '',
        receiptNumber: p.receiptNumber,
        forLabel: 'Counter receipt',
        detail: '',
        reference: p.assessmentNumber || '—',
        mode: p.paymentMethod || '—',
        amountUSD: p.amountPaidUSD,
        voided: !!p.isVoided,
        counterPayment: p,
      });
    }
    return rows.sort((a, b) => b.date.localeCompare(a.date));
  }, [selected, declarations, notes, counterPayments]);

  const totals = useMemo(() => {
    const declared = declarations.reduce((s, d) => s + (d.amountUSD > 0 ? d.amountUSD : 0), 0);
    const unpaidDocs = declarations.filter((d) => !d.confirmation && d.amountUSD > 0);
    const unpaid = unpaidDocs.reduce((s, d) => s + d.amountUSD, 0);
    const validPayments = payments.filter((p) => !p.voided);
    const paid = validPayments.reduce((s, p) => s + p.amountUSD, 0);
    return { declared, unpaid, unpaidCount: unpaidDocs.length, paid, receipts: validPayments.length };
  }, [declarations, payments]);

  // ── Viewers ─────────────────────────────────────────────────────────────
  const [openDoc, setOpenDoc] = useState<DeclarationDoc | null>(null);
  const [openReceipt, setOpenReceipt] = useState<PaymentReceipt | null>(null);
  const [openCounter, setOpenCounter] = useState<Payment | null>(null);

  const viewReceipt = (row: PaymentRow) => {
    if (row.receipt) setOpenReceipt(row.receipt);
    else if (row.counterPayment) setOpenCounter(row.counterPayment);
  };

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
            <h2 className="font-display text-[26px] leading-tight font-bold text-white tracking-tight mt-1">
              Find a taxpayer
            </h2>
            <p className="text-[13px] text-white/70 mt-2 leading-relaxed">
              Search by name or NIF to open their declaration documents and payment history.
            </p>
          </div>

          <div ref={box} className="relative flex-1 min-w-0">
            <label htmlFor="fa-taxpayer-search" className="sr-only">
              Search a taxpayer
            </label>
            <Search className="w-5 h-5 text-muted absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="fa-taxpayer-search"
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
              aria-controls="fa-taxpayer-results"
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
                id="fa-taxpayer-results"
                role="listbox"
                className="absolute z-30 left-0 right-0 mt-2 rounded-[14px] border border-line bg-surface shadow-2xl overflow-hidden"
              >
                {!taxpayersLoaded ? (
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

          {/* ── Figures ── */}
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
                label: 'Amount declared',
                value: formatMoney(totals.declared),
                subline: 'Total due on the declarations',
                icon: <Building2 className="w-4 h-4 text-accent" />,
              },
              {
                label: 'Amount paid',
                value: formatMoney(totals.paid),
                trend: `${totals.receipts} ${totals.receipts === 1 ? 'receipt' : 'receipts'}`,
                trendType: 'sage',
                subline: 'All confirmed payments',
                icon: <Wallet className="w-4 h-4 text-sage" />,
              },
              {
                label: 'Awaiting payment',
                value: formatMoney(totals.unpaid),
                trend: totals.unpaidCount > 0 ? `${totals.unpaidCount} unpaid` : 'Up to date',
                trendType: totals.unpaidCount > 0 ? 'warn' : 'sage',
                subline: 'Declared, not yet paid',
                icon: <AlertCircle className="w-4 h-4 text-warn" />,
              },
            ]}
          />

          {/* ── Declaration documents ── */}
          <Panel
            title="Declaration documents"
            subtitle="Every declaration filed in this taxpayer's name"
            padding="none"
            actions={
              <div className="flex items-center gap-1.5" role="group" aria-label="Filter declarations">
                {(['all', 'foncier', 'locatif'] as DocFilter[]).map((f) => (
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
                    {f === 'all' ? 'All' : RECEIPT_KIND_LABELS[f]}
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
                      <span
                        className={`w-9 h-9 rounded-[10px] flex items-center justify-center shrink-0 ${
                          d.kind === 'foncier' ? 'bg-accent-soft text-accent' : 'bg-sage/12 text-sage'
                        }`}
                      >
                        <FileText className="w-4 h-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="font-semibold text-ink text-sm">{RECEIPT_KIND_LABELS[d.kind]}</span>
                          <span className="font-semibold text-ink text-sm tabular-nums whitespace-nowrap">{formatMoney(d.amountUSD)}</span>
                        </div>
                        <div className="mt-0.5 text-xs text-muted">
                          <span className="font-mono">{shortRef(d.calc.id)}</span> · <Covers doc={d} />
                        </div>
                        <div className="mt-0.5 text-xs text-muted tabular-nums">
                          <span>Filed on</span> {fmtDate(d.filedAt)}
                        </div>
                        <div className="mt-2.5 flex items-center justify-between gap-3">
                          {d.confirmation ? (
                            <span className="inline-flex items-center gap-2 min-w-0">
                              <Badge variant="sage" size="sm">Paid</Badge>
                              <span className="font-mono text-[11px] text-muted truncate">{receiptNumberOf(d.confirmation)}</span>
                            </span>
                          ) : d.amountUSD > 0 ? (
                            <Badge variant="warn" size="sm">Awaiting payment</Badge>
                          ) : (
                            <Badge variant="neutral" size="sm">Nothing due</Badge>
                          )}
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
                <table className="premium-table w-full min-w-[820px] text-left border-collapse font-sans">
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
                            <span
                              className={`w-9 h-9 rounded-[10px] flex items-center justify-center shrink-0 ${
                                d.kind === 'foncier' ? 'bg-accent-soft text-accent' : 'bg-sage/12 text-sage'
                              }`}
                            >
                              <FileText className="w-4 h-4" />
                            </span>
                            <span className="min-w-0">
                              <span className="block font-semibold text-ink">{RECEIPT_KIND_LABELS[d.kind]}</span>
                              <span className="block font-mono text-[11px] text-muted">{shortRef(d.calc.id)}</span>
                            </span>
                          </div>
                        </td>
                        <td className={`${TD} text-muted`}>
                          <Covers doc={d} />
                        </td>
                        <td className={`${TD} tabular-nums whitespace-nowrap`}>{fmtDate(d.filedAt)}</td>
                        <td className={`${TD} text-right font-semibold tabular-nums whitespace-nowrap`}>{formatMoney(d.amountUSD)}</td>
                        <td className={TD}>
                          {d.confirmation ? (
                            <span className="inline-flex flex-col gap-0.5">
                              <Badge variant="sage" size="sm">Paid</Badge>
                              <span className="font-mono text-[11px] text-muted">{receiptNumberOf(d.confirmation)}</span>
                            </span>
                          ) : d.amountUSD > 0 ? (
                            <Badge variant="warn" size="sm">Awaiting payment</Badge>
                          ) : (
                            <Badge variant="neutral" size="sm">Nothing due</Badge>
                          )}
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
          <Panel title="Payment history" subtitle="Every payment received from this taxpayer, newest first" padding="none">
            {payments.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<ReceiptText className="w-5 h-5" />}
                  title="No payments yet"
                  description="No payment from this taxpayer has been recorded."
                />
              </div>
            ) : (
              <>
                {/* On a phone: one card per payment (the table needs a wide screen). */}
                <ul className="sm:hidden divide-y divide-line">
                  {payments.map((p) => (
                    <li key={p.key} className={`px-4 py-4 ${p.voided ? 'opacity-60' : ''}`}>
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="font-semibold text-ink text-sm min-w-0">{p.forLabel}</span>
                        <span className="font-semibold text-ink text-sm tabular-nums whitespace-nowrap">
                          {p.voided ? (
                            <span className="inline-flex items-center gap-2">
                              <Badge variant="danger" size="sm">Voided</Badge>
                              <span className="line-through">{formatMoney(p.amountUSD)}</span>
                            </span>
                          ) : (
                            formatMoney(p.amountUSD)
                          )}
                        </span>
                      </div>
                      {p.detail && <div className="mt-0.5 text-xs text-muted break-words">{p.detail}</div>}
                      <div className="mt-1 text-xs text-muted tabular-nums">
                        {fmtDate(p.date)} · <span className="font-mono">{p.receiptNumber || '—'}</span>
                      </div>
                      <div className="mt-0.5 text-xs text-muted">
                        <span className="font-mono">{p.reference || '—'}</span> · {p.mode}
                      </div>
                      <div className="mt-2.5 flex justify-end">
                        <Button variant="ghost" size="sm" icon={<ReceiptText className="w-3.5 h-3.5" />} onClick={() => viewReceipt(p)}>
                          Receipt
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="hidden sm:block overflow-x-auto scrollbar-thin">
                  <table className="premium-table w-full min-w-[880px] text-left border-collapse font-sans">
                    <thead>
                      <tr className="border-b border-line bg-surface2/50">
                        <th scope="col" className={TH}>Date</th>
                        <th scope="col" className={TH}>Receipt</th>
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
                      {payments.map((p) => (
                        <tr key={p.key} className={`border-b border-line last:border-0 hover:bg-surface2/40 transition-premium ${p.voided ? 'opacity-60' : ''}`}>
                          <td className={`${TD} tabular-nums whitespace-nowrap`}>{fmtDate(p.date)}</td>
                          <td className={`${TD} font-mono text-[12px] whitespace-nowrap`}>{p.receiptNumber || '—'}</td>
                          <td className={TD}>
                            <span className="block font-semibold">{p.forLabel}</span>
                            {p.detail && <span className="block text-[11px] text-muted truncate max-w-[260px]" title={p.detail}>{p.detail}</span>}
                          </td>
                          <td className={`${TD} font-mono text-[12px]`}>{p.reference || '—'}</td>
                          <td className={TD}>{p.mode}</td>
                          <td className={`${TD} text-right font-semibold tabular-nums whitespace-nowrap`}>
                            {p.voided ? (
                              <span className="inline-flex items-center gap-2">
                                <Badge variant="danger" size="sm">Voided</Badge>
                                <span className="line-through">{formatMoney(p.amountUSD)}</span>
                              </span>
                            ) : (
                              formatMoney(p.amountUSD)
                            )}
                          </td>
                          <td className={`${TD} text-right`}>
                            <Button variant="ghost" size="sm" icon={<ReceiptText className="w-3.5 h-3.5" />} onClick={() => viewReceipt(p)}>
                              Receipt
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="px-6 py-3.5 border-t border-line bg-surface2/40 flex items-center justify-between gap-3 text-xs">
                  <span className="inline-flex items-center gap-1.5 text-muted">
                    <BadgeCheck className="w-3.5 h-3.5 text-sage" />
                    Total paid
                  </span>
                  <span className="font-display text-base font-bold text-ink tabular-nums">{formatMoney(totals.paid)}</span>
                </div>
              </>
            )}
          </Panel>
        </>
      )}

      {openDoc && selected && (
        <DeclarationDocumentModal doc={openDoc} taxpayer={selected} onClose={() => setOpenDoc(null)} />
      )}
      <DeclarationReceiptModal confirmation={openReceipt} onClose={() => setOpenReceipt(null)} />
      <OfficialReceiptModal payment={openCounter} onClose={() => setOpenCounter(null)} />
    </div>
  );
};

/** One declaration as a document: who, what, how much, and whether it is paid. */
const DeclarationDocumentModal: React.FC<{
  doc: DeclarationDoc;
  taxpayer: Business;
  onClose: () => void;
}> = ({ doc, taxpayer, onClose }) => {
  const sheet = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const kindLabel = RECEIPT_KIND_LABELS[doc.kind];
  const isFoncier = doc.kind === 'foncier';
  const foncier = isFoncier ? (doc.calc as FoncierCalculation) : null;
  const locatif = !isFoncier ? (doc.calc as TaxCalculation) : null;
  const declaredLocation = foncier?.bailleurLocation || locatif?.contribuableLocation || '';
  const address =
    declaredLocation ||
    [taxpayer.physicalAddress, taxpayer.quartier, taxpayer.commune].map((s) => (s || '').trim()).filter(Boolean).join(', ');
  const nif = foncier?.bailleurNif || locatif?.contribuableNif || taxpayer.nif || '';
  const declaredName = foncier?.bailleurName || locatif?.contribuableName || taxpayer.businessName;
  const mode = (foncier?.modePaiement || locatif?.modePaiement || '') as string;
  const c = doc.confirmation;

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
        aria-labelledby="fa-doc-title"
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
              <span className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: 'oklch(78% 0.12 45)' }}>
                {kindLabel}
              </span>
              <h2 id="fa-doc-title" className="font-display text-[22px] font-bold text-white tracking-tight leading-tight">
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
              <div>
                <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent">DPRNK</div>
                <div className="font-display text-lg font-bold mt-0.5">{kindLabel}</div>
                <div className="text-xs text-muted mt-0.5">Declaration</div>
              </div>
              <div className="text-right text-xs">
                <div className="text-muted">Ref.</div>
                <div className="font-mono font-semibold">{shortRef(doc.calc.id)}</div>
                <div className="text-muted mt-1.5">Filed on</div>
                <div className="font-semibold tabular-nums">{fmtDate(doc.filedAt)}</div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
              {field('Taxpayer', declaredName)}
              {field('NIF', nif, true)}
              {field('Address', address)}
              {field('Payment method', mode)}
              {field('Filed by', doc.filedBy)}
              {field('Covers', <Covers doc={doc} />)}
            </div>

            <div className="rounded-[12px] border border-line overflow-hidden">
              {foncier ? (
                foncier.lines.length > 0 ? (
                  <FoncierCalcVerticalTable rows={[foncier]} />
                ) : (
                  <div className="px-5 py-6 text-center text-xs text-muted">No property line recorded on this declaration.</div>
                )
              ) : locatif ? (
                <LocatifCalcVerticalTable rows={[locatif]} />
              ) : null}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded-[12px] bg-surface2/60 border border-line px-5 py-4">
                <div className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-muted">Amount due</div>
                <div className="font-display text-2xl font-bold tabular-nums mt-1">{formatMoney(doc.amountUSD)}</div>
              </div>
              <div
                className={`rounded-[12px] border px-5 py-4 ${
                  c ? 'bg-sage/10 border-sage/30' : doc.amountUSD > 0 ? 'bg-warn/10 border-warn/30' : 'bg-surface2/60 border-line'
                }`}
              >
                <div className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-muted">Payment</div>
                {c ? (
                  <div className="mt-1 text-xs space-y-0.5">
                    <div className="font-semibold text-sage text-sm">Paid</div>
                    <div>
                      Receipt <span className="font-mono font-semibold">{receiptNumberOf(c)}</span>
                    </div>
                    <div className="tabular-nums">{fmtDate(c.confirmedAt)}</div>
                    <div>
                      Reference <span className="font-mono">{c.reference}</span>
                    </div>
                  </div>
                ) : (
                  <div className="mt-1 font-semibold text-sm">{doc.amountUSD > 0 ? 'Awaiting payment' : 'Nothing due'}</div>
                )}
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
            onClick={() => sheet.current && printElement(sheet.current, `${kindLabel} — ${declaredName}`)}
          >
            Print
          </Button>
        </div>
      </div>
    </div>
  );
};
