import React, { useMemo } from 'react';
import { Building2, CheckCircle2, Clock, DollarSign, FilePen, TrendingUp, Users } from 'lucide-react';
import { MetricStrip, PageHeader, Skeleton } from '../ui';
import { formatMontant } from './DgiCalculImpotView';
import { DGI_BRAND } from '../../branding';
import { normalizeBusinessStatus, type NavigationItem } from '../../types';
import { useDgiPaymentRows } from './useDgiPaymentRows';
import { DgiDashboardAnalytics, iprPaid, kindCounts, payDayOf } from './DgiDashboardAnalytics';

const MONTH_NAMES_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** "yyyy-mm" of a Date, local time. */
const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/**
 * The DGI portal's dashboard — the layout of the DPRNK Tableau de bord
 * (greeting header, a row of three KPI cards, a row of four, then the
 * charts), fed only by the DGI portal's own records: the taxpayer roll and
 * the declarations of every tax with their payments, read through the
 * same rows as the Accountant tab (useDgiPaymentRows).
 *
 * Money is never added across currencies or across taxes: the IPR is shown
 * per currency (CDF and USD); the TVA, IBP, IBP-PE, ACOMPTE, SOLDE IBP-PE and IBP-MICRO amounts, in
 * Congolese francs (FC), are only ever shown tax by tax. Counts (payments,
 * declarations, taxpayers) are safe to add up and carry the cross-tax KPIs.
 */
export const DgiDashboardView: React.FC<{
  userName: string;
  onNavigate: (view: NavigationItem) => void;
}> = ({ userName }) => {
  const { taxpayers, calculs, rows, loading: rowsLoading, taxpayersLoading, loadError } = useDgiPaymentRows();
  const loading = rowsLoading || taxpayersLoading;

  const now = new Date();
  const thisMonth = monthKey(now);
  const year = String(now.getFullYear());

  /** IPR collected this month (by date de la quittance), per currency. */
  const month = useMemo(() => {
    const inMonth = rows.filter((r) => r.kind === 'ipr' && r.payment && payDayOf(r).startsWith(thisMonth));
    return { ...iprPaid(inMonth), count: inMonth.length };
  }, [rows, thisMonth]);

  /** Taxpayers on the DGI roll. */
  const roll = useMemo(() => {
    const active = taxpayers.filter((b) => normalizeBusinessStatus(b.status) === 'Active').length;
    const goma = taxpayers.filter((b) => (b.commune || '').trim().toLowerCase() === 'goma').length;
    const karisimbi = taxpayers.filter((b) => (b.commune || '').trim().toLowerCase() === 'karisimbi').length;
    return { total: taxpayers.length, active, goma, karisimbi };
  }, [taxpayers]);

  /** The year so far, and where every declaration stands — the Accountant's own states. */
  const totals = useMemo(() => {
    const paidThisYear = rows.filter((r) => r.payment && payDayOf(r).startsWith(year));
    const toFill = rows.filter((r) => r.state === 'toFill');
    const toConfirm = rows.filter((r) => r.state === 'toConfirm');
    const settled = rows.filter((r) => r.payment).length;
    const taxpayersOf = (list: typeof rows) => new Set(list.map((r) => r.contribuableId)).size;
    return {
      paidThisYear,
      confirmedThisYear: paidThisYear.filter((r) => r.state === 'paid').length,
      toFill: toFill.length,
      toFillTaxpayers: taxpayersOf(toFill),
      toConfirm: toConfirm.length,
      toConfirmTaxpayers: taxpayersOf(toConfirm),
      settled,
      declarations: rows.length,
      settledRate: rows.length ? Math.round((settled / rows.length) * 1000) / 10 : null,
    };
  }, [rows, year]);

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  };
  const eyebrow = now
    .toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
    .toUpperCase();
  const firstName = userName ? userName.split(' ')[0] : 'Officer';

  const collectedValue =
    month.CDF > 0 && month.USD > 0 ? (
      <span className="flex flex-col gap-0.5">
        <span>{formatMontant({ montant: month.CDF, devise: 'CDF' })}</span>
        <span>{formatMontant({ montant: month.USD, devise: 'USD' })}</span>
      </span>
    ) : month.CDF > 0 ? (
      formatMontant({ montant: month.CDF, devise: 'CDF' })
    ) : (
      formatMontant({ montant: month.USD, devise: 'USD' })
    );
  const n = (v: number) => (loading ? '...' : v.toLocaleString('en-US'));
  const plural = (v: number, one: string, many: string) => `${v} ${v === 1 ? one : many}`;

  return (
    <div className="space-y-8 font-sans">
      {loadError && <p role="status" className="p-4 border border-warn rounded-xl">{loadError}</p>}

      <PageHeader
        eyebrow={eyebrow}
        title={`${getGreeting()}, ${firstName}.`}
        description={`${DGI_BRAND.shortName} revenue command center for the IPR, TVA, IBP and IBP-PE across Goma and Karisimbi.`}
      />

      {/* First row: this month's IPR collection, active businesses and the
          registered taxpayers. DGI figures only: the dashboard reads the
          DGI database; the DPRNK portal has its own dashboard and database. */}
      <MetricStrip
        columns={3}
        items={[
          {
            // Always the current calendar month, including a genuine zero.
            label: `Collected — ${MONTH_NAMES_EN[now.getMonth()]} ${now.getFullYear()}`,
            value: loading ? '...' : <span data-no-i18n>{collectedValue}</span>,
            trend: plural(month.count, 'receipt', 'receipts'),
            trendType: 'sage',
            subline: 'IPR, by receipt date, per currency',
            icon: <DollarSign className="w-4 h-4 text-sage" />,
          },
          {
            label: 'Active Businesses',
            value: n(roll.active),
            trend: `${roll.total} registered`,
            trendType: 'muted',
            subline: `${roll.goma} Goma • ${roll.karisimbi} Karisimbi`,
            icon: <Building2 className="w-4 h-4 text-accent" />,
          },
          {
            // Every taxpayer on the DGI register (Enregistrement).
            label: 'Registered Taxpayers',
            value: n(roll.total),
            trendType: 'muted',
            subline: 'Taxpayers on the DGI register',
            icon: <Users className="w-4 h-4 text-accent" />,
          },
        ]}
      />

      {/* Second row: the year so far, what the accountant still has to fill in
          or confirm, and how many declarations are settled — counts only, so
          the taxes can be added up without mixing currencies. */}
      <MetricStrip
        columns={4}
        className="!mt-0"
        items={[
          {
            label: `Payments — ${year}`,
            value: n(totals.paidThisYear.length),
            trend: `${totals.confirmedThisYear} confirmed`,
            trendType: 'sage',
            subline: kindCounts(totals.paidThisYear),
            icon: <TrendingUp className="w-4 h-4 text-sage" />,
          },
          {
            label: 'À remplir',
            value: n(totals.toFill),
            trend: plural(totals.toFillTaxpayers, 'taxpayer', 'taxpayers'),
            trendType: totals.toFill > 0 ? 'warn' : 'sage',
            subline: 'Déclarations à remplir par le comptable',
            icon: <FilePen className="w-4 h-4 text-accent" />,
          },
          {
            label: 'À confirmer',
            value: n(totals.toConfirm),
            trend: plural(totals.toConfirmTaxpayers, 'taxpayer', 'taxpayers'),
            trendType: totals.toConfirm > 0 ? 'warn' : 'sage',
            subline: 'Remplies — paiement à confirmer',
            icon: <Clock className="w-4 h-4 text-warn" />,
          },
          {
            label: 'Settlement rate',
            value: loading ? '...' : totals.settledRate === null ? '—' : `${totals.settledRate.toLocaleString('fr-FR')} %`,
            trend: `${totals.settled} / ${totals.declarations} declarations`,
            trendType: 'muted',
            subline: 'Declarations with their payment recorded',
            icon: <CheckCircle2 className="w-4 h-4 text-accent" />,
          },
        ]}
      />

      {loading ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <Skeleton className="h-72 w-full lg:col-span-2" />
          <Skeleton className="h-72 w-full" />
        </div>
      ) : (
        <DgiDashboardAnalytics rows={rows} taxpayers={taxpayers} calculs={calculs} />
      )}
    </div>
  );
};
