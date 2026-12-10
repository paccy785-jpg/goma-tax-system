import React, { useMemo, useState } from 'react';
import { BarChart3, ReceiptText, ShieldCheck } from 'lucide-react';
import { normalizeBusinessStatus, type Business } from '../../types';
import type { DgiCalculImpot, MontantDevise } from '../../services/dgiCalculImpotService';
import type { DgiPaymentKind } from '../../services/dgiPaymentConfirmationService';
import { communeOf } from '../../services/reportsService';
import { useLanguage } from '../../i18n/LanguageContext';
import { Badge, EmptyState, Panel } from '../ui';
import { GRID, MONTHS, MONTHS_LONG, SERIES, TD, TH, ViewSwitch, niceCeil, pct, tick } from '../dashboard/DashboardAnalytics';
import { CATEGORIES_SALARIALES, formatMontant } from './DgiCalculImpotView';
import { fcText } from './DgiTvaIbpPaymentCards';
import { KIND_INFO, KINDS, type DgiPaymentRow } from './useDgiPaymentRows';

/**
 * The DGI dashboard's charts — DGI figures only, built from the same rows as
 * the Accountant tab (useDgiPaymentRows), so a figure here is the figure
 * there:
 *
 *  - payments recorded over the last 12 months, by the date on the slip
 *  - by head of tax: payments, what was paid, the share of declarations settled
 *  - where and how it was paid: by commune and by means of payment
 *  - taxpayer compliance: active taxpayers with no declaration to fill in
 *  - the latest receipts, and the salary categories declared for the IPR
 *
 * Money is never added across currencies or across taxes: the IPR is kept per
 * currency (CDF and USD), and the TVA, IBP, IBP-PE, ACOMPTE, SOLDE IBP-PE and IBP-MICRO amounts are in
 * Congolese francs (FC), kept apart, each tax on its own.
 */

/** "yyyy-mm-dd" of the payment slip (quittance, récépissé, attestation), or "". */
export const payDayOf = (r: DgiPaymentRow) => {
  const d = r.payment?.pieceDate || '';
  return /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : '';
};

/** The IPR paid, per currency (never one total across CDF and USD). */
export function iprPaid(rows: DgiPaymentRow[]): { CDF: number; USD: number } {
  const out = { CDF: 0, USD: 0 };
  for (const r of rows) {
    if (r.kind !== 'ipr' || !r.payment) continue;
    for (const m of r.paidMontants || []) {
      if (!Number.isFinite(m.montant)) continue;
      if (m.devise === 'CDF') out.CDF += m.montant;
      else if (m.devise === 'USD') out.USD += m.montant;
    }
  }
  return { CDF: Math.round(out.CDF * 100) / 100, USD: Math.round(out.USD * 100) / 100 };
}

/** "1 500 000 FC · 250$", only the currencies paid; "—" when nothing. */
export const iprText = (t: { CDF: number; USD: number }) => {
  const parts: MontantDevise[] = [];
  if (t.CDF > 0) parts.push({ montant: t.CDF, devise: 'CDF' });
  if (t.USD > 0) parts.push({ montant: t.USD, devise: 'USD' });
  return parts.length ? parts.map(formatMontant).join(' · ') : '—';
};

/** "IPR 3 · TVA 2 · IBP 1 · IBP-PE 0" — counts, safe to set side by side. */
export const kindCounts = (rows: DgiPaymentRow[]) =>
  KINDS.map((k) => `${KIND_INFO[k].code} ${rows.filter((r) => r.kind === k).length}`).join(' · ');

const plural = (lang: 'en' | 'fr', n: number, en: [string, string], fr: [string, string]) =>
  lang === 'fr' ? (n <= 1 ? fr[0] : fr[1]) : n === 1 ? en[0] : en[1];

// ── 1. Payments over the last 12 months ──────────────────────────────────────

interface MonthBar {
  key: string;
  month: number;
  year: number;
  count: number;
  rows: DgiPaymentRow[];
}

const MonthlyPayments: React.FC<{ rows: DgiPaymentRow[] }> = ({ rows }) => {
  const { lang } = useLanguage();
  const [table, setTable] = useState(false);
  const [hover, setHover] = useState<number | null>(null);

  const { bars, undated, windowCount, windowIpr } = useMemo(() => {
    const paid = rows.filter((r) => r.payment);
    const now = new Date();
    const list: MonthBar[] = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const inMonth = paid.filter((r) => payDayOf(r).startsWith(key));
      list.push({ key, month: d.getMonth(), year: d.getFullYear(), count: inMonth.length, rows: inMonth });
    }
    const inWindow = list.flatMap((b) => b.rows);
    return {
      bars: list,
      undated: paid.filter((r) => !payDayOf(r)).length,
      windowCount: inWindow.length,
      windowIpr: iprPaid(inWindow),
    };
  }, [rows]);

  const max = Math.max(0, ...bars.map((b) => b.count));
  const top = Math.max(2, niceCeil(max));
  // Counts: only whole-number ticks.
  const ticks = Number.isInteger(top / 2) ? [0, top / 2, top] : [0, top];
  const maxIdx = max > 0 ? bars.findIndex((b) => b.count === max) : -1;
  const label = (b: MonthBar, long = false) =>
    `${(long ? MONTHS_LONG : MONTHS)[lang][b.month]}${b.month === 0 || long ? ` ${b.year}` : ''}`;
  const countText = (n: number) => `${n} ${plural(lang, n, ['payment', 'payments'], ['paiement', 'paiements'])}`;
  const tip = (b: MonthBar) => `${label(b, true)} — ${countText(b.count)} · ${kindCounts(b.rows)}`;

  return (
    <Panel
      title="Payments — last 12 months"
      subtitle="Payments recorded each month, every tax, by the date on the payment slip"
      actions={<ViewSwitch table={table} onChange={setTable} />}
      className="lg:col-span-2"
    >
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 mb-5">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-[0.1em] text-muted">12-month total</div>
          <div className="font-display text-[28px] font-bold text-ink leading-tight">
            <span>{windowCount}</span> <span className="text-[16px] font-semibold text-muted">{windowCount === 1 ? 'payment' : 'payments'}</span>
          </div>
        </div>
        <div className="text-xs text-muted">
          <span>IPR collected</span> <span className="font-semibold text-ink" data-no-i18n>{iprText(windowIpr)}</span>
        </div>
      </div>

      {table ? (
        <div className="overflow-x-auto rounded-[12px] border border-line">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-surface2/60 border-b border-line">
                <th scope="col" className={TH}>Month</th>
                {KINDS.map((k) => (
                  <th key={k} scope="col" className={`${TH} text-right`} data-no-i18n>
                    {KIND_INFO[k].code}
                  </th>
                ))}
                <th scope="col" className={`${TH} text-right`}>Payments</th>
                <th scope="col" className={`${TH} text-right`}>IPR collected</th>
              </tr>
            </thead>
            <tbody>
              {[...bars].reverse().map((b) => (
                <tr key={b.key} className="border-b border-line last:border-0">
                  <td className={TD} data-no-i18n>{label(b, true)}</td>
                  {KINDS.map((k) => (
                    <td key={k} className={`${TD} text-right tabular-nums`}>
                      {b.rows.filter((r) => r.kind === k).length}
                    </td>
                  ))}
                  <td className={`${TD} text-right tabular-nums font-semibold`}>{b.count}</td>
                  <td className={`${TD} text-right tabular-nums whitespace-nowrap`} data-no-i18n>{iprText(iprPaid(b.rows))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex gap-3 pt-3">
          {/* y axis */}
          <div className="relative w-8 shrink-0 h-[200px] text-[11px] text-muted tabular-nums" aria-hidden="true">
            {ticks.map((t) => (
              <span key={t} className="absolute right-0 -translate-y-1/2" style={{ bottom: `${(t / top) * 100}%` }}>
                {tick(t)}
              </span>
            ))}
          </div>
          <div className="flex-1 min-w-0">
            <div className="relative h-[200px]">
              {ticks.map((t) => (
                <div key={t} className="absolute inset-x-0 h-px" style={{ bottom: `${(t / top) * 100}%`, background: GRID }} aria-hidden="true" />
              ))}
              <div className="absolute inset-0 grid grid-cols-12" role="list" aria-label="Payments by month">
                {bars.map((b, i) => {
                  const h = (b.count / top) * 100;
                  const current = i === bars.length - 1;
                  const showValue = b.count > 0 && (current || i === maxIdx);
                  const ipr = iprPaid(b.rows);
                  return (
                    <div key={b.key} role="listitem" className="relative flex justify-center">
                      <button
                        type="button"
                        aria-label={tip(b)}
                        onMouseEnter={() => setHover(i)}
                        onMouseLeave={() => setHover(null)}
                        onFocus={() => setHover(i)}
                        onBlur={() => setHover(null)}
                        className="absolute inset-y-0 inset-x-0.5 cursor-default rounded-[6px] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                        style={{ background: hover === i ? 'oklch(95% 0.012 85 / 0.7)' : 'transparent' }}
                      />
                      {b.count > 0 && (
                        <div
                          className="absolute bottom-0 w-[min(24px,62%)] rounded-t-[4px] pointer-events-none transition-[height] duration-500"
                          style={{ height: `${Math.max(h, 1)}%`, background: SERIES[0], opacity: hover === null || hover === i ? 1 : 0.55 }}
                          aria-hidden="true"
                        />
                      )}
                      {showValue && (
                        <span
                          className="absolute text-[11px] font-semibold text-ink whitespace-nowrap pointer-events-none"
                          style={{ bottom: `calc(${h}% + 4px)` }}
                          aria-hidden="true"
                        >
                          {b.count}
                        </span>
                      )}
                      {hover === i && (
                        <div
                          role="tooltip"
                          data-no-i18n
                          className="absolute z-10 bottom-[calc(100%+6px)] whitespace-nowrap rounded-[10px] bg-navy text-white px-3 py-2 shadow-lg pointer-events-none text-left"
                          style={i > 8 ? { right: 0 } : i < 3 ? { left: 0 } : { left: '50%', transform: 'translateX(-50%)' }}
                        >
                          <div className="text-sm font-bold">{countText(b.count)}</div>
                          <div className="text-[11px] text-white/70">{label(b, true)}</div>
                          {b.count > 0 && <div className="text-[11px] text-white/85 mt-1">{kindCounts(b.rows)}</div>}
                          {(ipr.CDF > 0 || ipr.USD > 0) && (
                            <div className="text-[11px] text-white/85">
                              {lang === 'fr' ? 'IPR encaissé :' : 'IPR collected:'} {iprText(ipr)}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
            {/* x axis */}
            <div className="grid grid-cols-12 mt-2" aria-hidden="true" data-no-i18n>
              {bars.map((b, i) => (
                <span
                  key={b.key}
                  className={`text-center text-[11px] truncate ${i === bars.length - 1 ? 'font-bold text-ink' : 'text-muted'} ${
                    i % 2 === 0 ? 'max-sm:invisible' : ''
                  }`}
                >
                  {label(b)}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {undated > 0 && (
        <p className="mt-4 text-[12px] text-muted">
          <span>Payments without a date</span>: {undated} — <span>counted in the totals, not in any month.</span>
        </p>
      )}
    </Panel>
  );
};

// ── 2. By head of tax ────────────────────────────────────────────────────────

const ByTax: React.FC<{ rows: DgiPaymentRow[] }> = ({ rows }) => {
  const list = useMemo(
    () =>
      KINDS.map((k) => {
        const own = rows.filter((r) => r.kind === k);
        const paid = own.filter((r) => r.payment);
        const figure = paid.reduce((s, r) => s + (Number.isFinite(r.paidFigure) ? (r.paidFigure as number) : 0), 0);
        return {
          kind: k as DgiPaymentKind,
          declarations: own.length,
          payments: paid.length,
          amount: k === 'ipr' ? iprText(iprPaid(paid)) : paid.length ? fcText(Math.round(figure * 100) / 100) : '—',
          settled: own.length ? (paid.length / own.length) * 100 : null,
        };
      }),
    [rows],
  );
  const max = Math.max(0, ...list.map((r) => r.payments));

  return (
    <Panel title="By head of tax" subtitle="Payments recorded, the amount paid, and the share of declarations settled">
      {rows.length === 0 ? (
        <EmptyState
          icon={<BarChart3 className="w-5 h-5" />}
          title="Nothing declared or paid yet"
          description="Declarations and their payments will appear here."
        />
      ) : (
        <>
          <ul className="space-y-5">
            {list.map((r) => {
              const info = KIND_INFO[r.kind];
              return (
                <li key={r.kind}>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[13px] font-semibold text-ink min-w-0" title={info.title}>
                      <span className={`inline-block mr-1.5 px-1.5 py-0.5 rounded-[6px] text-[10px] font-bold ${info.badge}`} data-no-i18n>
                        {info.code}
                      </span>
                      <span>{info.short}</span>
                    </span>
                    <span className="text-[13px] font-bold text-ink whitespace-nowrap">
                      <span>{r.payments}</span> <span>{r.payments === 1 ? 'payment' : 'payments'}</span>
                    </span>
                  </div>
                  <div
                    className="mt-1.5 h-2.5 rounded-full overflow-hidden"
                    style={{ background: 'oklch(95% 0.012 85)' }}
                    role="img"
                    aria-label={`${info.code}: ${r.payments}`}
                  >
                    {r.payments > 0 && max > 0 && (
                      <div className="h-full rounded-full" style={{ width: `${Math.max(2, (r.payments / max) * 100)}%`, background: SERIES[0] }} />
                    )}
                  </div>
                  <div className="mt-1.5 text-[12px] text-muted">
                    <span>Paid</span> <span className="font-semibold text-ink" data-no-i18n>{r.amount}</span> · <span>Declarations</span>{' '}
                    {r.declarations} · <span>Share settled</span>{' '}
                    <span className="font-semibold text-ink">{r.settled === null ? '—' : pct(r.settled)}</span>
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="mt-5 pt-4 border-t border-line text-[11px] text-muted leading-relaxed">
            The IPR is shown per currency. The TVA, IBP, IBP-PE, ACOMPTE, SOLDE IBP-PE and IBP-MICRO amounts are in Congolese francs (FC), each tax on its own.
          </p>
        </>
      )}
    </Panel>
  );
};

// ── 3. Where and how it was paid ─────────────────────────────────────────────

interface Part {
  name: string;
  count: number;
}

/** One whole split into parts (counts): a thin segmented bar and its legend. */
const SplitBar: React.FC<{ title: string; parts: Part[] }> = ({ title, parts }) => {
  const total = parts.reduce((s, p) => s + p.count, 0);
  const shown = parts.filter((p) => p.count > 0);
  return (
    <div>
      <div className="text-[11px] font-bold uppercase tracking-[0.1em] text-muted">{title}</div>
      <div
        className="mt-2 flex h-2 w-full rounded-full overflow-hidden gap-[2px]"
        style={{ background: total > 0 ? 'transparent' : 'oklch(95% 0.012 85)' }}
        role="img"
        aria-label={`${title}: ${parts.map((p) => `${p.name} ${p.count}`).join(', ')}`}
      >
        {shown.map((p) => (
          <div
            key={p.name}
            className="h-full first:rounded-l-full last:rounded-r-full"
            style={{ width: `${(p.count / total) * 100}%`, background: SERIES[parts.indexOf(p)] }}
            title={`${p.name}: ${p.count}`}
          />
        ))}
      </div>
      <ul className="mt-3 space-y-1.5">
        {parts.map((p, i) => (
          <li key={p.name} className="flex items-center gap-2 text-[13px]">
            <span className="w-2.5 h-2.5 rounded-[3px] shrink-0" style={{ background: SERIES[i] }} aria-hidden="true" />
            <span className="text-ink min-w-0 flex-1">{p.name}</span>
            <span className="font-semibold text-ink whitespace-nowrap">
              <span>{p.count}</span> <span>{p.count === 1 ? 'payment' : 'payments'}</span>
            </span>
            <span className="w-14 text-right text-muted tabular-nums whitespace-nowrap">{total > 0 ? pct((p.count / total) * 100) : '—'}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

const WhereAndHow: React.FC<{ rows: DgiPaymentRow[]; taxpayers: Business[] }> = ({ rows, taxpayers }) => {
  const { communes, means } = useMemo(() => {
    const byId = new Map(taxpayers.map((b) => [b.id, b]));
    const paid = rows.filter((r) => r.payment);
    const communeOfRow = (r: DgiPaymentRow) => communeOf(byId.get(r.contribuableId)?.commune);
    const goma = paid.filter((r) => communeOfRow(r) === 'Goma').length;
    const karisimbi = paid.filter((r) => communeOfRow(r) === 'Karisimbi').length;
    const communeParts: Part[] = [
      { name: 'Goma', count: goma },
      { name: 'Karisimbi', count: karisimbi },
    ];
    // A payment by a taxpayer with no commune (or another one) is shown, not dropped.
    if (paid.length - goma - karisimbi > 0) communeParts.push({ name: 'Other / not attributed', count: paid.length - goma - karisimbi });
    const cash = paid.filter((r) => (r.payment?.mode || '').trim() === 'Espèces').length;
    return {
      communes: communeParts,
      means: [
        { name: 'Cash', count: cash },
        { name: 'Other means', count: paid.length - cash },
      ],
    };
  }, [rows, taxpayers]);

  return (
    <Panel title="Where and how it was paid" subtitle="All payments recorded to date, by commune and by means of payment">
      <div className="space-y-7">
        <SplitBar title="By commune" parts={communes} />
        <SplitBar title="By means of payment" parts={means} />
      </div>
    </Panel>
  );
};

// ── 4. Compliance ────────────────────────────────────────────────────────────

const Compliance: React.FC<{ rows: DgiPaymentRow[]; taxpayers: Business[] }> = ({ rows, taxpayers }) => {
  const c = useMemo(() => {
    const toFill = rows.filter((r) => r.state === 'toFill');
    const pendingBy = new Map<string, DgiPaymentRow[]>();
    for (const r of toFill) pendingBy.set(r.contribuableId, [...(pendingBy.get(r.contribuableId) || []), r]);
    const active = taxpayers.filter((b) => normalizeBusinessStatus(b.status) === 'Active');
    const upToDate = active.filter((b) => !pendingBy.has(b.id)).length;
    const byId = new Map(taxpayers.map((b) => [b.id, b]));
    const top = [...pendingBy.entries()]
      .map(([id, list]) => ({
        id,
        name: byId.get(id)?.businessName || list[0].contribuableName,
        commune: communeOf(byId.get(id)?.commune),
        count: list.length,
        codes: KINDS.filter((k) => list.some((r) => r.kind === k)).map((k) => KIND_INFO[k].code).join(', '),
      }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, 3);
    return {
      active: active.length,
      upToDate,
      rate: active.length ? (upToDate / active.length) * 100 : null,
      toFill: toFill.length,
      top,
    };
  }, [rows, taxpayers]);

  return (
    <Panel title="Taxpayer compliance" subtitle="Active taxpayers with no declaration awaiting its payment">
      {c.active === 0 ? (
        <EmptyState icon={<ShieldCheck className="w-5 h-5" />} title="No active taxpayer yet" description="Compliance is measured on active taxpayers." />
      ) : (
        <>
          <div className="flex items-end justify-between gap-4">
            <div className="font-display text-[40px] font-bold text-ink leading-none">{c.rate === null ? '—' : pct(c.rate)}</div>
            <div className="text-right text-[12px] text-muted leading-relaxed">
              <div>
                <span className="font-semibold text-ink">{c.upToDate}</span> <span>up to date</span>
              </div>
              <div>
                <span className="font-semibold text-ink">{c.active - c.upToDate}</span> <span>with a declaration to fill in</span>
              </div>
            </div>
          </div>
          <div
            className="mt-3 h-2 rounded-full overflow-hidden"
            style={{ background: 'oklch(92% 0.03 255)' }}
            role="img"
            aria-label={`${c.rate === null ? '—' : pct(c.rate)}`}
          >
            <div className="h-full rounded-full" style={{ width: `${c.rate ?? 0}%`, background: SERIES[0] }} />
          </div>
          <div className="mt-2 text-[12px] text-muted">
            <span>Declarations to fill in</span> <span className="font-semibold text-ink">{c.toFill}</span>
          </div>

          <div className="mt-5 pt-4 border-t border-line">
            <div className="text-[11px] font-bold uppercase tracking-[0.1em] text-muted mb-2">Most declarations to fill in</div>
            {c.top.length === 0 ? (
              <p className="text-[13px] text-muted">No declaration is awaiting its payment.</p>
            ) : (
              <ul className="space-y-2">
                {c.top.map((d) => (
                  <li key={d.id} className="flex items-baseline gap-3 text-[13px]">
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-ink truncate" data-no-i18n>{d.name}</span>
                      <span className="block text-[11px] text-muted" data-no-i18n>
                        {d.commune === 'Unattributed' ? '—' : d.commune} · {d.codes}
                      </span>
                    </span>
                    <span className="font-bold text-ink whitespace-nowrap">
                      <span>{d.count}</span> <span>{d.count === 1 ? 'declaration' : 'declarations'}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </Panel>
  );
};

// ── 5. Latest receipts ───────────────────────────────────────────────────────

const LatestReceipts: React.FC<{ rows: DgiPaymentRow[] }> = ({ rows }) => {
  const latest = useMemo(
    () =>
      rows
        .filter((r) => r.payment)
        .sort((a, b) => payDayOf(b).localeCompare(payDayOf(a)) || (b.declaredAt || '').localeCompare(a.declaredAt || ''))
        .slice(0, 6),
    [rows],
  );

  return (
    <Panel title="Latest receipts" subtitle="The most recent payments recorded by the accountant" padding="none">
      {latest.length === 0 ? (
        <div className="p-6">
          <EmptyState icon={<ReceiptText className="w-5 h-5" />} title="No payments yet" description="Receipts appear here as soon as a payment is recorded." />
        </div>
      ) : (
        <ul className="divide-y divide-line">
          {latest.map((r) => {
            const day = payDayOf(r);
            const date = day
              ? new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
              : '—';
            const info = KIND_INFO[r.kind];
            return (
              <li key={r.key} className="px-6 py-3 flex items-center gap-3">
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold text-ink truncate" data-no-i18n>
                    {r.contribuableName}
                  </span>
                  <span className="block text-[11px] text-muted truncate">
                    <span>{date}</span> ·{' '}
                    <span className={`px-1 py-px rounded-[4px] text-[10px] font-bold ${info.badge}`} title={info.title} data-no-i18n>
                      {info.code}
                    </span>{' '}
                    · <span>{r.payment?.piece || '—'}</span>
                  </span>
                </span>
                <span className="flex flex-col items-end gap-1 shrink-0">
                  <span className="text-[13px] font-bold text-ink whitespace-nowrap text-right" data-no-i18n>
                    {r.amountLines.map((l) => (
                      <span key={l} className="block">
                        {l}
                      </span>
                    ))}
                  </span>
                  {r.state === 'paid' ? (
                    <Badge variant="sage" size="sm">Paiement confirmé</Badge>
                  ) : (
                    <Badge variant="warn" size="sm">À confirmer</Badge>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
};

// ── 6. Salary categories declared (IPR) ──────────────────────────────────────

const SalaryCategories: React.FC<{ calculs: DgiCalculImpot[] }> = ({ calculs }) => {
  const { counts, total } = useMemo(() => {
    const list = CATEGORIES_SALARIALES.map((c) => ({ categorie: c as string, count: 0 }));
    for (const calc of calculs) {
      for (const l of calc.lignes || []) {
        const row = list.find((c) => c.categorie === l.categorie);
        if (row) row.count += 1;
      }
    }
    return { counts: list, total: list.reduce((s, c) => s + c.count, 0) };
  }, [calculs]);
  const max = Math.max(0, ...counts.map((c) => c.count));

  return (
    <Panel title="Tax Portfolio Health" subtitle="Declared salary categories across all saved tax calculations">
      <ul className="grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
        {counts.map((c) => (
          <li key={c.categorie}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[13px] font-semibold text-ink min-w-0 truncate" title={c.categorie}>
                {c.categorie}
              </span>
              <span className="text-[13px] font-bold text-ink whitespace-nowrap tabular-nums">
                {c.count} <span className="text-[11px] font-normal text-muted">({total ? pct((c.count / total) * 100) : '—'})</span>
              </span>
            </div>
            <div
              className="mt-1.5 h-2 rounded-full overflow-hidden"
              style={{ background: 'oklch(95% 0.012 85)' }}
              role="img"
              aria-label={`${c.categorie}: ${c.count}`}
            >
              {c.count > 0 && max > 0 && (
                <div className="h-full rounded-full" style={{ width: `${Math.max(2, (c.count / max) * 100)}%`, background: SERIES[0] }} />
              )}
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
};

// ── Layout ───────────────────────────────────────────────────────────────────

export const DgiDashboardAnalytics: React.FC<{
  rows: DgiPaymentRow[];
  taxpayers: Business[];
  calculs: DgiCalculImpot[];
}> = ({ rows, taxpayers, calculs }) => (
  <div className="space-y-6">
    <div className="grid gap-6 lg:grid-cols-3">
      <MonthlyPayments rows={rows} />
      <ByTax rows={rows} />
    </div>
    <div className="grid gap-6 lg:grid-cols-3">
      <WhereAndHow rows={rows} taxpayers={taxpayers} />
      <Compliance rows={rows} taxpayers={taxpayers} />
      <LatestReceipts rows={rows} />
    </div>
    <SalaryCategories calculs={calculs} />
  </div>
);
