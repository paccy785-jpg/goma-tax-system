import React, { useMemo, useState } from 'react';
import { BarChart3, ReceiptText, ShieldCheck, Table2 } from 'lucide-react';
import { Assessment, Business, Payment } from '../../types';
import {
  computeCommuneRevenue,
  computeComplianceSummary,
  computePeriodRevenue,
  computeTaxTypeRevenue,
  paymentDayOf,
} from '../../services/reportsService';
import { formatMoney } from '../../utils/money';
import { useLanguage } from '../../i18n/LanguageContext';
import { EmptyState, Panel } from '../ui';

/**
 * The dashboard's charts — DPRNK figures only, read from the same ledger
 * (useRevenueLedger) and computed by the same functions as Reports &
 * Settlement (reportsService), so a figure here is the figure there:
 *
 *  - collections over the last 12 months      (computePeriodRevenue)
 *  - collections by head of tax, with recovery (computeTaxTypeRevenue)
 *  - where and how the money was paid          (computeCommuneRevenue, payment method)
 *  - taxpayer compliance and largest arrears   (computeComplianceSummary)
 *  - the latest receipts
 *
 * Voided receipts never count: the report functions drop them, and so does
 * everything computed here.
 */

// Chart colours — a categorical palette checked for colour-blind separation
// and contrast on the panel surface (blue, orange, green, in that fixed order).
export const SERIES = ['#2f63b0', '#dc5f2a', '#1f9e7c'] as const;
export const GRID = 'oklch(91% 0.012 85)';

export const MONTHS: Record<'en' | 'fr', string[]> = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  fr: ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'],
};
export const MONTHS_LONG: Record<'en' | 'fr', string[]> = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  fr: ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'],
};

/** A clean axis maximum (1, 2, 2.5 or 5 × a power of ten) at or above `v`. */
export function niceCeil(v: number): number {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

/** Axis tick: in full under 10 000, compact above (10K, 1.5M). */
export function tick(v: number): string {
  if (v >= 1_000_000) return `${+(v / 1_000_000).toFixed(1)}M`;
  if (v >= 10_000) return `${+(v / 1_000).toFixed(1)}K`;
  return Math.round(v).toLocaleString('fr-FR').replace(/ | /g, ' ');
}

export const pct = (v: number) => `${(Math.round(v * 10) / 10).toLocaleString('fr-FR')} %`;

/** "Chart / Table" switch in a panel header: every chart has its table. */
export const ViewSwitch: React.FC<{ table: boolean; onChange: (table: boolean) => void }> = ({ table, onChange }) => (
  <div role="group" aria-label="Display" className="inline-flex items-center p-0.5 rounded-[10px] bg-surface2 border border-line text-[12px]">
    {[
      { t: false, label: 'Chart', icon: <BarChart3 className="w-3.5 h-3.5" /> },
      { t: true, label: 'Table', icon: <Table2 className="w-3.5 h-3.5" /> },
    ].map((o) => (
      <button
        key={o.label}
        type="button"
        aria-pressed={table === o.t}
        onClick={() => onChange(o.t)}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] font-semibold transition-premium cursor-pointer ${
          table === o.t ? 'bg-surface text-ink shadow-2xs' : 'text-muted hover:text-ink'
        }`}
      >
        {o.icon}
        {o.label}
      </button>
    ))}
  </div>
);

export const TH = 'px-4 py-2.5 text-[11px] font-bold uppercase tracking-[0.07em] text-faint text-left whitespace-nowrap';
export const TD = 'px-4 py-2.5 text-xs text-ink';

// ── 1. Collections over the last 12 months ───────────────────────────────────

interface MonthBar {
  key: string;
  month: number;
  year: number;
  totalUSD: number;
  count: number;
}

const MonthlyCollections: React.FC<{ payments: Payment[] }> = ({ payments }) => {
  const { lang } = useLanguage();
  const [table, setTable] = useState(false);
  const [hover, setHover] = useState<number | null>(null);

  const { bars, undated, windowTotal, windowCount } = useMemo(() => {
    const period = computePeriodRevenue(payments);
    const byKey = new Map(period.monthly.map((m) => [m.monthKey, m]));
    const now = new Date();
    const list: MonthBar[] = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const m = byKey.get(key);
      list.push({ key, month: d.getMonth(), year: d.getFullYear(), totalUSD: m?.totalUSD || 0, count: m?.transactionCount || 0 });
    }
    return {
      bars: list,
      undated: period.undated,
      windowTotal: list.reduce((s, b) => s + b.totalUSD, 0),
      windowCount: list.reduce((s, b) => s + b.count, 0),
    };
  }, [payments]);

  const max = Math.max(0, ...bars.map((b) => b.totalUSD));
  const top = niceCeil(max);
  const ticks = [0, top / 2, top];
  const maxIdx = max > 0 ? bars.findIndex((b) => b.totalUSD === max) : -1;
  const label = (b: MonthBar, long = false) =>
    `${(long ? MONTHS_LONG : MONTHS)[lang][b.month]}${b.month === 0 || long ? ` ${b.year}` : ''}`;
  const tip = (b: MonthBar) =>
    `${label(b, true)} — ${formatMoney(b.totalUSD)} · ${b.count} ${lang === 'fr' ? (b.count === 1 ? 'reçu' : 'reçus') : b.count === 1 ? 'receipt' : 'receipts'}`;

  return (
    <Panel
      title="Collections — last 12 months"
      subtitle="Money received each month, all heads of tax, voided receipts excluded"
      actions={<ViewSwitch table={table} onChange={setTable} />}
      className="lg:col-span-2"
    >
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 mb-5">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-[0.1em] text-muted">12-month total</div>
          <div className="font-display text-[28px] font-bold text-ink leading-tight">{formatMoney(windowTotal)}</div>
        </div>
        <div className="text-xs text-muted">
          <span>{windowCount}</span> <span>{windowCount === 1 ? 'receipt' : 'receipts'}</span>
          {windowCount > 0 && (
            <>
              {' · '}
              <span>Average month</span> {formatMoney(windowTotal / 12)}
            </>
          )}
        </div>
      </div>

      {table ? (
        <div className="overflow-x-auto rounded-[12px] border border-line">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-surface2/60 border-b border-line">
                <th scope="col" className={TH}>Month</th>
                <th scope="col" className={`${TH} text-right`}>Receipts</th>
                <th scope="col" className={`${TH} text-right`}>Collected</th>
              </tr>
            </thead>
            <tbody>
              {[...bars].reverse().map((b) => (
                <tr key={b.key} className="border-b border-line last:border-0">
                  <td className={TD} data-no-i18n>{label(b, true)}</td>
                  <td className={`${TD} text-right tabular-nums`}>{b.count}</td>
                  <td className={`${TD} text-right tabular-nums font-semibold`}>{formatMoney(b.totalUSD)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex gap-3 pt-3">
          {/* y axis */}
          <div className="relative w-12 shrink-0 h-[200px] text-[11px] text-muted tabular-nums" aria-hidden="true">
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
              <div className="absolute inset-0 grid grid-cols-12" role="list" aria-label="Collections by month">
                {bars.map((b, i) => {
                  const h = (b.totalUSD / top) * 100;
                  const current = i === bars.length - 1;
                  const showValue = b.totalUSD > 0 && (current || i === maxIdx);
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
                      {b.totalUSD > 0 && (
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
                          {tick(b.totalUSD)}
                        </span>
                      )}
                      {hover === i && (
                        <div
                          role="tooltip"
                          data-no-i18n
                          className="absolute z-10 bottom-[calc(100%+6px)] whitespace-nowrap rounded-[10px] bg-navy text-white px-3 py-2 shadow-lg pointer-events-none text-left"
                          style={i > 8 ? { right: 0 } : i < 3 ? { left: 0 } : { left: '50%', transform: 'translateX(-50%)' }}
                        >
                          <div className="text-sm font-bold">{formatMoney(b.totalUSD)}</div>
                          <div className="text-[11px] text-white/70">
                            {label(b, true)} · {b.count}{' '}
                            {lang === 'fr' ? (b.count === 1 ? 'reçu' : 'reçus') : b.count === 1 ? 'receipt' : 'receipts'}
                          </div>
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

      {undated.count > 0 && (
        <p className="mt-4 text-[12px] text-muted">
          <span>Receipts without a date</span>: {undated.count} ({formatMoney(undated.totalUSD)}) —{' '}
          <span>counted in the totals, not in any month.</span>
        </p>
      )}
    </Panel>
  );
};

// ── 2. By head of tax ────────────────────────────────────────────────────────

const ByHeadOfTax: React.FC<{ payments: Payment[]; assessments: Assessment[] }> = ({ payments, assessments }) => {
  const rows = useMemo(() => computeTaxTypeRevenue(payments, assessments), [payments, assessments]);
  const max = Math.max(0, ...rows.map((r) => r.totalCollectedUSD));

  return (
    <Panel title="By head of tax" subtitle="Collected, and the share of the amount assessed that was recovered">
      {rows.length === 0 ? (
        <EmptyState icon={<BarChart3 className="w-5 h-5" />} title="Nothing assessed or collected yet" description="Declarations, notes de perception and receipts will appear here." />
      ) : (
        <ul className="space-y-5">
          {rows.map((r) => (
            <li key={r.taxTypeCode}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-[13px] font-semibold text-ink min-w-0">{r.label}</span>
                <span className="text-[13px] font-bold text-ink whitespace-nowrap">{formatMoney(r.totalCollectedUSD)}</span>
              </div>
              <div
                className="mt-1.5 h-2.5 rounded-full overflow-hidden"
                style={{ background: 'oklch(95% 0.012 85)' }}
                role="img"
                aria-label={`${r.label}: ${formatMoney(r.totalCollectedUSD)}`}
              >
                {r.totalCollectedUSD > 0 && max > 0 && (
                  <div className="h-full rounded-full" style={{ width: `${Math.max(2, (r.totalCollectedUSD / max) * 100)}%`, background: SERIES[0] }} />
                )}
              </div>
              <div className="mt-1.5 text-[12px] text-muted">
                <span>Assessed</span> {formatMoney(r.totalAssessedUSD)} · <span>Recovery</span>{' '}
                <span className="font-semibold text-ink">{r.recoveryRatePercent === null ? '—' : pct(r.recoveryRatePercent)}</span>
                {' · '}
                {r.paymentCount} <span>{r.paymentCount === 1 ? 'payment' : 'payments'}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
};

// ── 3. Where and how it was paid ─────────────────────────────────────────────

interface Part {
  name: string;
  amount: number;
}

/** One whole split into parts: a thin segmented bar and its legend. */
const SplitBar: React.FC<{ title: string; parts: Part[] }> = ({ title, parts }) => {
  const total = parts.reduce((s, p) => s + p.amount, 0);
  const shown = parts.filter((p) => p.amount > 0);
  return (
    <div>
      <div className="text-[11px] font-bold uppercase tracking-[0.1em] text-muted">{title}</div>
      <div
        className="mt-2 flex h-2 w-full rounded-full overflow-hidden gap-[2px]"
        style={{ background: total > 0 ? 'transparent' : 'oklch(95% 0.012 85)' }}
        role="img"
        aria-label={`${title}: ${parts.map((p) => `${p.name} ${formatMoney(p.amount)}`).join(', ')}`}
      >
        {shown.map((p) => (
          <div
            key={p.name}
            className="h-full first:rounded-l-full last:rounded-r-full"
            style={{ width: `${(p.amount / total) * 100}%`, background: SERIES[parts.indexOf(p)] }}
            title={`${p.name}: ${formatMoney(p.amount)}`}
          />
        ))}
      </div>
      <ul className="mt-3 space-y-1.5">
        {parts.map((p, i) => (
          <li key={p.name} className="flex items-center gap-2 text-[13px]">
            <span className="w-2.5 h-2.5 rounded-[3px] shrink-0" style={{ background: SERIES[i] }} aria-hidden="true" />
            <span className="text-ink min-w-0 flex-1">{p.name}</span>
            <span className="font-semibold text-ink whitespace-nowrap">{formatMoney(p.amount)}</span>
            <span className="w-14 text-right text-muted tabular-nums whitespace-nowrap">{total > 0 ? pct((p.amount / total) * 100) : '—'}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

const WhereAndHow: React.FC<{ payments: Payment[]; businesses: Business[]; assessments: Assessment[] }> = ({
  payments,
  businesses,
  assessments,
}) => {
  const { communes, channels } = useMemo(() => {
    const rows = computeCommuneRevenue(payments, businesses, assessments);
    const amount = (c: string) => rows.find((r) => r.commune === c)?.totalUSD || 0;
    const known = amount('Goma') + amount('Karisimbi');
    const all = rows.reduce((s, r) => s + r.totalUSD, 0);
    const communeParts: Part[] = [
      { name: 'Goma', amount: amount('Goma') },
      { name: 'Karisimbi', amount: amount('Karisimbi') },
    ];
    // Money from a taxpayer with no commune (or another one) is shown, not dropped.
    if (all - known > 0.004) communeParts.push({ name: 'Other / not attributed', amount: all - known });

    const live = payments.filter((p) => !p.isVoided);
    const cash = live.filter((p) => p.paymentMethod === 'Cash_Guichet').reduce((s, p) => s + (p.amountPaidUSD || 0), 0);
    const other = live.filter((p) => p.paymentMethod !== 'Cash_Guichet').reduce((s, p) => s + (p.amountPaidUSD || 0), 0);
    return {
      communes: communeParts,
      channels: [
        { name: 'Bank & other means', amount: other },
        { name: 'Cash at the counter', amount: cash },
      ],
    };
  }, [payments, businesses, assessments]);

  return (
    <Panel title="Where and how it was paid" subtitle="All collections to date, by commune and by means of payment">
      <div className="space-y-7">
        <SplitBar title="By commune" parts={communes} />
        <SplitBar title="By means of payment" parts={channels} />
      </div>
    </Panel>
  );
};

// ── 4. Compliance ────────────────────────────────────────────────────────────

const Compliance: React.FC<{ businesses: Business[]; assessments: Assessment[] }> = ({ businesses, assessments }) => {
  const c = useMemo(() => computeComplianceSummary(businesses, assessments), [businesses, assessments]);
  const rate = c.complianceRatePercent;
  const inArrears = c.activeBusinesses - c.upToDateBusinesses;
  const top = c.delinquentDetails.filter((d) => d.totalDebtUSD > 0).slice(0, 3);

  return (
    <Panel title="Taxpayer compliance" subtitle="Active taxpayers with nothing past its payment deadline">
      {c.activeBusinesses === 0 ? (
        <EmptyState icon={<ShieldCheck className="w-5 h-5" />} title="No active taxpayer yet" description="Compliance is measured on active taxpayers." />
      ) : (
        <>
          <div className="flex items-end justify-between gap-4">
            <div className="font-display text-[40px] font-bold text-ink leading-none">{rate === null ? '—' : pct(rate)}</div>
            <div className="text-right text-[12px] text-muted leading-relaxed">
              <div>
                <span className="font-semibold text-ink">{c.upToDateBusinesses}</span> <span>up to date</span>
              </div>
              <div>
                <span className="font-semibold text-ink">{inArrears}</span> <span>in arrears</span>
              </div>
            </div>
          </div>
          <div
            className="mt-3 h-2 rounded-full overflow-hidden"
            style={{ background: 'oklch(92% 0.03 255)' }}
            role="img"
            aria-label={`${rate === null ? '—' : pct(rate)}`}
          >
            <div className="h-full rounded-full" style={{ width: `${rate ?? 0}%`, background: SERIES[0] }} />
          </div>
          <div className="mt-2 text-[12px] text-muted">
            <span>Overdue balance</span> <span className="font-semibold text-ink">{formatMoney(c.totalOverdueUSD)}</span>
          </div>

          <div className="mt-5 pt-4 border-t border-line">
            <div className="text-[11px] font-bold uppercase tracking-[0.1em] text-muted mb-2">Largest arrears</div>
            {top.length === 0 ? (
              <p className="text-[13px] text-muted">No taxpayer has an overdue balance.</p>
            ) : (
              <ul className="space-y-2">
                {top.map((d) => (
                  <li key={d.businessId} className="flex items-baseline gap-3 text-[13px]">
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-ink truncate" data-no-i18n>{d.businessName}</span>
                      <span className="block text-[11px] text-muted">
                        <span data-no-i18n>{d.commune === 'Unattributed' ? '—' : d.commune}</span> · {d.maxDaysOverdue}{' '}
                        <span>{d.maxDaysOverdue === 1 ? 'day overdue' : 'days overdue'}</span>
                      </span>
                    </span>
                    <span className="font-bold text-ink whitespace-nowrap">{formatMoney(d.totalDebtUSD)}</span>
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

const HEAD_SHORT: Record<string, string> = { IF: 'Property tax', IRL: 'Rental tax', NP: 'Note de perception', PATENTE: 'Patente' };

const LatestReceipts: React.FC<{ payments: Payment[] }> = ({ payments }) => {
  const latest = useMemo(() => {
    const when = (p: Payment) => p.paidAt || paymentDayOf(p) || '';
    return payments
      .filter((p) => !p.isVoided && when(p))
      .sort((a, b) => when(b).localeCompare(when(a)))
      .slice(0, 6);
  }, [payments]);

  return (
    <Panel title="Latest receipts" subtitle="The most recent payments received" padding="none">
      {latest.length === 0 ? (
        <div className="p-6">
          <EmptyState icon={<ReceiptText className="w-5 h-5" />} title="No payments yet" description="Receipts appear here as soon as a payment is recorded." />
        </div>
      ) : (
        <ul className="divide-y divide-line">
          {latest.map((p) => {
            const day = paymentDayOf(p);
            const date = day
              ? new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
              : '—';
            const head = (p.taxTypeCode && p.taxTypeCode.trim()) || 'PATENTE';
            return (
              <li key={p.id} className="px-6 py-3 flex items-center gap-3">
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold text-ink truncate" data-no-i18n>
                    {p.taxpayerName || p.businessName || '—'}
                  </span>
                  <span className="block text-[11px] text-muted truncate">
                    <span>{date}</span> · <span>{HEAD_SHORT[head] || head}</span> ·{' '}
                    <span className="font-mono" data-no-i18n>{p.receiptNumber || '—'}</span>
                  </span>
                </span>
                <span className="text-[13px] font-bold text-ink whitespace-nowrap">{formatMoney(p.amountPaidUSD)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
};

// ── Layout ───────────────────────────────────────────────────────────────────

export const DashboardAnalytics: React.FC<{
  businesses: Business[];
  assessments: Assessment[];
  payments: Payment[];
}> = ({ businesses, assessments, payments }) => (
  <div className="space-y-6">
    <div className="grid gap-6 lg:grid-cols-3">
      <MonthlyCollections payments={payments} />
      <ByHeadOfTax payments={payments} assessments={assessments} />
    </div>
    <div className="grid gap-6 lg:grid-cols-3">
      <WhereAndHow payments={payments} businesses={businesses} assessments={assessments} />
      <Compliance businesses={businesses} assessments={assessments} />
      <LatestReceipts payments={payments} />
    </div>
  </div>
);
