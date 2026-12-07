import React, { useEffect, useMemo, useState, useRef } from 'react';
import { 
  Building2, 
  DollarSign, 
  Clock, 
  ArrowUpRight, 
  ShieldCheck, 
  CheckCircle2, 
  AlertTriangle, 
  TrendingUp, 
  RefreshCw,
  Receipt,
  Calendar,
  Users
} from 'lucide-react';
import { NavigationItem, UserRole, normalizeAssessmentStatus, normalizeBusinessStatus, normalizeApprovalStatus, Payment, Assessment } from '../types';
import { subscribeToPendingApprovalCount } from '../services/approvalService';
import { emitGlobalToast } from '../contexts/ToastContext';
import { toLocalDateString } from '../utils/date';
import { PageHeader, Button, MetricStrip } from './ui';
import { formatMoney } from '../utils/money';
import { BRAND } from '../branding';
import { useRevenueLedger } from '../hooks/useRevenueLedger';
import { communeOf, isIssuedAssessment, paymentDayOf } from '../services/reportsService';
import { DashboardAnalytics } from './dashboard/DashboardAnalytics';

interface DashboardViewProps {
  userRole: UserRole;
  userName: string;
  onNavigate: (view: NavigationItem) => void;
}

interface DashboardMetrics {
  totalBusinesses: number;
  gomaBusinesses: number;
  karisimbiBusinesses: number;
  activeBusinesses: number;
  revenueThisMonthUSD: number;
  monthLabel: string;
  monthTransactionCount: number;
  totalRevenueUSD: number;
  outstandingCount: number;
  outstandingTotalUSD: number;
  overdueCount: number;
  overdueTotalUSD: number;
  pendingApprovalsCount: number;
  paidAssessmentsCount: number;
  pendingAssessmentsCount: number;
  cancelledAssessmentsCount: number;
}

const MONTH_NAMES_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

export const DashboardView: React.FC<DashboardViewProps> = ({
  userRole,
  userName,
  onNavigate,
}) => {
  const [reloadKey, setReloadKey] = useState(0);
  const { businesses, assessments, payments: allPayments, loading: ledgerLoading, error: ledgerError, cached } = useRevenueLedger(reloadKey);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const loadGeneration = useRef(0);
  const [metrics, setMetrics] = useState<DashboardMetrics>({
    totalBusinesses: 0,
    gomaBusinesses: 0,
    karisimbiBusinesses: 0,
    activeBusinesses: 0,
    revenueThisMonthUSD: 0,
    monthLabel: '',
    monthTransactionCount: 0,
    totalRevenueUSD: 0,
    outstandingCount: 0,
    outstandingTotalUSD: 0,
    overdueCount: 0,
    overdueTotalUSD: 0,
    pendingApprovalsCount: 0,
    paidAssessmentsCount: 0,
    pendingAssessmentsCount: 0,
    cancelledAssessmentsCount: 0,
  });

  const [pendingApprovals, setPendingApprovals] = useState(0);
  useEffect(() => subscribeToPendingApprovalCount(setPendingApprovals), []);

  const loadRealDashboardData = async () => {
    const generation = ++loadGeneration.current;
    setLoading(true);
    try {
      // Kept live by one shared listener — no collection read per refresh.
      const pendingReqs = pendingApprovals;

      // Voided receipts are cancelled payments — never count them as revenue.
      const payments = allPayments.filter((p) => !p.isVoided);

      const totalBiz = businesses.length;
      const gomaBiz = businesses.filter(
        (b) => communeOf(b.commune) === 'Goma'
      ).length;
      const karisimbiBiz = businesses.filter((b) => communeOf(b.commune) === 'Karisimbi').length;
      const activeBiz = businesses.filter((b) => normalizeBusinessStatus(b.status) === 'Active').length;

      const now = new Date();
      const currentYearMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const paymentLocalDay = (p: Payment): string => paymentDayOf(p)?.slice(0, 7) || '';
      const activeMonthPayments = payments.filter((p) => {
        return paymentLocalDay(p) === currentYearMonth;
      });

      const calculatedMonthLabel = `${MONTH_NAMES_EN[now.getMonth()]} ${now.getFullYear()}`;

      const revMonthUSD = activeMonthPayments.reduce((sum, p) => sum + (p.amountPaidUSD || 0), 0);
      const totalRevUSD = payments.reduce((sum, p) => sum + (p.amountPaidUSD || 0), 0);

      const todayStr = toLocalDateString(now);
      const outstandingAssessments = assessments.filter((a) => {
        const s = normalizeAssessmentStatus(a.status);
        if (s === 'Paid' || !isIssuedAssessment(a)) {
          return false;
        }
        const remaining = typeof a.remainingBalanceUSD === 'number'
          ? a.remainingBalanceUSD
          : Math.max(0, (a.amountDueUSD || 0) - (a.amountPaidUSD || 0));
        return remaining > 0.001;
      });

      const outCount = outstandingAssessments.length;
      const outTotalUSD = outstandingAssessments.reduce((sum, a) => {
        const rem = typeof a.remainingBalanceUSD === 'number'
          ? a.remainingBalanceUSD
          : Math.max(0, (a.amountDueUSD || 0) - (a.amountPaidUSD || 0));
        return sum + rem;
      }, 0);

      const overdueAssessments = outstandingAssessments.filter(
        (a) => normalizeAssessmentStatus(a.status) === 'Overdue' || (a.dueDate && a.dueDate < todayStr)
      );

      const ovCount = overdueAssessments.length;
      const ovTotalUSD = overdueAssessments.reduce((sum, a) => {
        const rem = typeof a.remainingBalanceUSD === 'number'
          ? a.remainingBalanceUSD
          : Math.max(0, (a.amountDueUSD || 0) - (a.amountPaidUSD || 0));
        return sum + rem;
      }, 0);

      const paidCount = assessments.filter((a) => normalizeAssessmentStatus(a.status) === 'Paid').length;
      const pendingCount = outCount - ovCount;
      const cancelledCount = assessments.filter((a) => normalizeAssessmentStatus(a.status) === 'Cancelled').length;

      setMetrics({
        totalBusinesses: totalBiz,
        gomaBusinesses: gomaBiz,
        karisimbiBusinesses: karisimbiBiz,
        activeBusinesses: activeBiz,
        revenueThisMonthUSD: revMonthUSD,
        monthLabel: calculatedMonthLabel,
        monthTransactionCount: activeMonthPayments.length,
        totalRevenueUSD: totalRevUSD,
        outstandingCount: outCount,
        outstandingTotalUSD: outTotalUSD,
        overdueCount: ovCount,
        overdueTotalUSD: ovTotalUSD,
        pendingApprovalsCount: pendingReqs,
        paidAssessmentsCount: paidCount,
        pendingAssessmentsCount: Math.max(0, pendingCount),
        cancelledAssessmentsCount: cancelledCount,
      });


    } catch (err: any) {
      if (generation !== loadGeneration.current) return;
      setError('Impossible de charger le tableau de bord. Réessayez.');
      console.error('[Dashboard real data load error]', err);
      emitGlobalToast(`Failed to load dashboard metrics: ${err?.message || 'Database error'}`, 'error', 'Database Error');
    } finally {
      if (generation === loadGeneration.current) setLoading(false);
    }
  };

  useEffect(() => {
    if (ledgerLoading || ledgerError) return;
    setError('');
    void loadRealDashboardData();
    return () => { loadGeneration.current++; };
  }, [businesses, assessments, allPayments, pendingApprovals, ledgerLoading, ledgerError]);

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  };

  const getTodayEyebrow = () => {
    const now = new Date();
    return now.toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).toUpperCase();
  };

  const firstName = userName ? userName.split(' ')[0] : 'Officer';

  // This year's collections, and the recovery rate — the same figures as
  // Reports & Settlement (computeTaxTypeRevenue sums every head of tax).
  const yearTotals = useMemo(() => {
    const year = String(new Date().getFullYear());
    const live = allPayments.filter((p) => !p.isVoided && (paymentDayOf(p) || '').startsWith(year));
    // Recovery: of every notice issued (declarations, notes de perception,
    // patente notices), the share already paid — a payment with no notice
    // behind it cannot inflate it.
    let assessed = 0;
    let collected = 0;
    for (const a of assessments) {
      if (!isIssuedAssessment(a)) continue;
      const due = a.amountDueUSD || 0;
      if (due <= 0) continue;
      assessed += due;
      collected += Math.min(due, Math.max(0, a.amountPaidUSD || 0));
    }
    return {
      year,
      collectedUSD: live.reduce((s, p) => s + (p.amountPaidUSD || 0), 0),
      receipts: live.length,
      assessedUSD: assessed,
      recoveredUSD: collected,
      recoveryRate: assessed > 0 ? Math.round((collected / assessed) * 1000) / 10 : null,
    };
  }, [allPayments, assessments]);

  if (ledgerLoading || loading || ledgerError || error) return (
    <div className="space-y-4" role="status">
      <PageHeader title="Tableau de bord" />
      <p>{ledgerError || error || 'Chargement du registre complet…'}</p>
      {(ledgerError || error) && <Button onClick={() => setReloadKey((k) => k + 1)}>Réessayer</Button>}
    </div>
  );

  return (
    <div className="space-y-8 font-sans">
      {cached && <p role="status" className="p-4 border border-warn rounded-xl">Données locales non confirmées par le serveur : les totaux peuvent être incomplets.</p>}
      
      {/* Page Header */}
      <PageHeader
        eyebrow={getTodayEyebrow()}
        title={`${getGreeting()}, ${firstName}.`}
        description={`${BRAND.shortName} revenue command center for recorded taxes across Goma and Karisimbi.`}
      />

      {/* Metric Strip: this month's collection, active businesses and the
          registered taxpayers. DPRNK figures only: the dashboard reads the
          DPRNK database; the DGI portal has its own dashboard and database. */}
      <MetricStrip
        columns={3}
        items={[
          {
            // Always report the current calendar month, including a genuine zero.
            label: `Collected — ${metrics.monthLabel || 'This Month'}`,
            value: loading ? '...' : `${formatMoney(metrics.revenueThisMonthUSD)}`,
            trend: `${metrics.monthTransactionCount} receipts`,
            trendType: 'sage',
            subline: 'Tendered in USD',
            icon: <DollarSign className="w-4 h-4 text-sage" />,
          },
          {
            label: 'Active Businesses',
            value: loading ? '...' : metrics.activeBusinesses.toLocaleString('en-US'),
            trend: `${metrics.totalBusinesses} registered`,
            trendType: 'muted',
            subline: `${metrics.gomaBusinesses} Goma • ${metrics.karisimbiBusinesses} Karisimbi`,
            icon: <Building2 className="w-4 h-4 text-accent" />,
          },
          {
            // Every taxpayer on the register (Enregistrement).
            label: 'Registered Taxpayers',
            value: loading ? '...' : metrics.totalBusinesses.toLocaleString('en-US'),
            trendType: 'muted',
            subline: 'Taxpayers on the DPRNK register',
            icon: <Users className="w-4 h-4 text-accent" />,
          },
        ]}
      />

      {/* Second row: the year so far, what is still owed, what is late, and
          how much of what was assessed has been recovered. */}
      <MetricStrip
        columns={4}
        className="!mt-0"
        items={[
          {
            label: `Collected — ${yearTotals.year}`,
            value: formatMoney(yearTotals.collectedUSD),
            trend: `${yearTotals.receipts} ${yearTotals.receipts === 1 ? 'receipt' : 'receipts'}`,
            trendType: 'sage',
            subline: 'Year to date, all heads of tax',
            icon: <TrendingUp className="w-4 h-4 text-sage" />,
          },
          {
            label: 'Outstanding balance',
            value: formatMoney(metrics.outstandingTotalUSD),
            trend: `${metrics.outstandingCount} ${metrics.outstandingCount === 1 ? 'unpaid notice' : 'unpaid notices'}`,
            trendType: metrics.outstandingCount > 0 ? 'warn' : 'sage',
            subline: 'Declarations and notes not yet paid',
            icon: <Clock className="w-4 h-4 text-warn" />,
          },
          {
            label: 'Overdue',
            value: formatMoney(metrics.overdueTotalUSD),
            trend: `${metrics.overdueCount} past deadline`,
            trendType: metrics.overdueCount > 0 ? 'danger' : 'sage',
            subline: 'Past their payment deadline',
            icon: <AlertTriangle className="w-4 h-4 text-danger" />,
          },
          {
            label: 'Recovery rate',
            value: yearTotals.recoveryRate === null ? '—' : `${yearTotals.recoveryRate.toLocaleString('fr-FR')} %`,
            trend: `${formatMoney(yearTotals.recoveredUSD)} / ${formatMoney(yearTotals.assessedUSD)}`,
            trendType: 'muted',
            subline: 'Paid on the notices issued',
            icon: <CheckCircle2 className="w-4 h-4 text-accent" />,
          },
        ]}
      />

      <DashboardAnalytics businesses={businesses} assessments={assessments} payments={allPayments} />
    </div>
  );
};
