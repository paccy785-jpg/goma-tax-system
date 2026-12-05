import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, Landmark, BadgeCheck, ArrowLeftRight } from 'lucide-react';
import { subscribeToTaxCalculations, TaxCalculation } from '../services/taxCalculationService';
import { FoncierCalculation, subscribeToFoncierCalculations } from '../services/foncierCalculationService';
import { BankConfirmation, subscribeToBankConfirmations, DECLARATION_KIND_LABELS } from '../services/bankConfirmationService';
import { MUTATION_KIND_LABELS, PropertyTransfer, subscribeToTransfers } from '../services/transferService';

/**
 * One live feed of what happened in the system: declarations saved (foncier and
 * locatif), payments confirmed by the bank, and property transfers. Built from
 * the records themselves, so it is always complete and needs no separate store.
 *
 * Shared by the Notifications tab and the bell menu in the top bar, so both
 * always show the same list.
 */

export type NotificationKind = 'foncier' | 'locatif' | 'paiement' | 'transfert';

export interface Notice {
  id: string;
  kind: NotificationKind;
  at: string;
  title: string;
  detail: string;
  amount?: number;
}

export const KIND_META: Record<NotificationKind, { label: string; icon: React.ReactNode; tint: string }> = {
  foncier: { label: 'Déclaration foncière', icon: <Landmark className="w-4 h-4" />, tint: 'bg-navy/10 text-navy' },
  locatif: { label: 'Déclaration locative', icon: <Calculator className="w-4 h-4" />, tint: 'bg-accent-soft text-accent' },
  paiement: { label: 'Paiement confirmé', icon: <BadgeCheck className="w-4 h-4" />, tint: 'bg-sage/12 text-sage' },
  transfert: { label: 'Transfert de propriété', icon: <ArrowLeftRight className="w-4 h-4" />, tint: 'bg-warn/10 text-warn' },
};

/** "il y a 5 min", "hier à 14:02", "22/10/2026 à 09:15". */
export function when(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const diff = (Date.now() - d.getTime()) / 1000;
  const time = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  if (diff < 60) return 'à l’instant';
  if (diff < 3600) return `il y a ${Math.floor(diff / 60)} min`;
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return `aujourd’hui à ${time}`;
  if (d.toDateString() === yesterday.toDateString()) return `hier à ${time}`;
  return `${d.toLocaleDateString('fr-FR')} à ${time}`;
}

export function useNotificationsFeed(): Notice[] {
  const [fonciers, setFonciers] = useState<FoncierCalculation[]>([]);
  const [locatifs, setLocatifs] = useState<TaxCalculation[]>([]);
  const [payments, setPayments] = useState<BankConfirmation[]>([]);
  const [transfers, setTransfers] = useState<PropertyTransfer[]>([]);
  const [, setTick] = useState(0);

  useEffect(() => subscribeToFoncierCalculations((d) => setFonciers(d || [])), []);
  useEffect(() => subscribeToTaxCalculations((d) => setLocatifs(d || [])), []);
  useEffect(() => subscribeToBankConfirmations((d) => setPayments(d || [])), []);
  useEffect(() => subscribeToTransfers((d) => setTransfers(d || [])), []);
  // Keep "il y a 5 min" current.
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 60000);
    return () => clearInterval(t);
  }, []);

  return useMemo<Notice[]>(() => {
    const list: Notice[] = [
      ...fonciers.map((c) => ({
        id: `f_${c.id}`,
        kind: 'foncier' as const,
        at: c.createdAt,
        title: `Déclaration d’impôt foncier — ${c.bailleurName || 'Bailleur non renseigné'}`,
        detail: `${c.lines.length} ligne${c.lines.length === 1 ? '' : 's'}${c.bailleurNif ? ` • NIF ${c.bailleurNif}` : ''}`,
        amount: c.totalImpotDuUSD,
      })),
      ...locatifs.map((c) => ({
        id: `l_${c.id}`,
        kind: 'locatif' as const,
        at: c.createdAt,
        title: `Déclaration d’impôt locatif — ${c.contribuableName || 'Non renseigné'}`,
        detail: [
          c.contribuableNif ? `NIF ${c.contribuableNif}` : '',
          c.locataires?.length ? `Pour : ${c.locataires.map((l) => l.name).join(', ')}` : '',
        ]
          .filter(Boolean)
          .join(' • '),
        amount: c.soldeUSD,
      })),
      ...payments.map((p) => ({
        id: `p_${p.id}`,
        kind: 'paiement' as const,
        at: p.confirmedAt,
        title: `Paiement confirmé — ${p.contribuableName}`,
        detail: `${DECLARATION_KIND_LABELS[p.kind]} • Réf. ${p.reference}`,
        amount: p.amountUSD,
      })),
      ...transfers.map((t) => ({
        id: `t_${t.id}`,
        kind: 'transfert' as const,
        at: t.createdAt,
        title: `Transfert de propriété — ${t.from.name} → ${t.to.name}`,
        detail: [MUTATION_KIND_LABELS[t.kind] || t.kind, t.numeroParcelle ? `Parcelle ${t.numeroParcelle}` : '']
          .filter(Boolean)
          .join(' • '),
      })),
    ];
    return list.sort((a, b) => (b.at || '').localeCompare(a.at || ''));
  }, [fonciers, locatifs, payments, transfers]);
}
