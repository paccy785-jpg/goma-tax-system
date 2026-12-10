import React, { useEffect, useMemo, useState } from 'react';
import { BadgeCheck, Banknote, Coins, FileText, Landmark, Percent, ShoppingBag, Store } from 'lucide-react';
import { moisLabel } from '../../services/dgiCalculImpotService';
import { impotTotalDuOf } from '../../services/dgiDeclarationService';
import type { DgiPaymentKind } from '../../services/dgiPaymentConfirmationService';
import { formatMontant } from './DgiCalculImpotView';
import { fcText, tvaPeriodeLabel } from './DgiTvaIbpPaymentCards';
import { KIND_INFO, useDgiPaymentRows } from './useDgiPaymentRows';

/**
 * The DGI portal's live feed of what happened — the counterpart of the DPRNK
 * portal's useNotificationsFeed, on the DGI database only: every declaration
 * saved (IPR, TVA, IBP, IBP-PE, ACOMPTE, SOLDE IBP-PE, IBP-MICRO) and every
 * payment confirmed with its reference. Built from the records themselves, so
 * it is always complete and needs no separate store.
 *
 * Shared by the DGI Notifications tab and the DGI bell menu in the top bar,
 * so both always show the same list. Amounts stay tax by tax and currency by
 * currency (the IPR in CDF and/or USD, every other tax in FC) — never added
 * together.
 */

export type DgiNotificationKind = DgiPaymentKind | 'paiement';

export interface DgiNotice {
  id: string;
  kind: DgiNotificationKind;
  at: string;
  title: string;
  /** The detail line, as one text (search, tooltip)… */
  detail: string;
  /** …and as its parts, each shown on its own (so each is translated on its own in English). */
  parts: string[];
  /** The amount as text — one entry per currency for the IPR, in FC for the other taxes. */
  amount?: string;
}

export const DGI_KIND_META: Record<DgiNotificationKind, { label: string; icon: React.ReactNode; tint: string }> = {
  ipr: { label: 'Déclaration IPR', icon: <FileText className="w-4 h-4" />, tint: KIND_INFO.ipr.badge },
  tva: { label: 'Déclaration TVA', icon: <Percent className="w-4 h-4" />, tint: KIND_INFO.tva.badge },
  ibp: { label: 'Déclaration IBP', icon: <Landmark className="w-4 h-4" />, tint: KIND_INFO.ibp.badge },
  ibpPetites: { label: 'Déclaration IBP-PE', icon: <Store className="w-4 h-4" />, tint: KIND_INFO.ibpPetites.badge },
  acompte: { label: 'Bordereau ACOMPTE', icon: <Banknote className="w-4 h-4" />, tint: KIND_INFO.acompte.badge },
  soldeIbpPetites: { label: 'Bordereau SOLDE IBP-PE', icon: <Coins className="w-4 h-4" />, tint: KIND_INFO.soldeIbpPetites.badge },
  ibpMicro: { label: 'Déclaration IBP-MICRO', icon: <ShoppingBag className="w-4 h-4" />, tint: KIND_INFO.ibpMicro.badge },
  paiement: { label: 'Paiement confirmé', icon: <BadgeCheck className="w-4 h-4" />, tint: 'bg-sage/12 text-sage' },
};

const fc = (n: number | null | undefined) => (typeof n === 'number' && Number.isFinite(n) ? fcText(n) : undefined);
const nif = (n?: string) => (n ? `NIF ${n}` : '');
/** The detail of a notice: its parts (empty ones dropped), and the line they make. */
const detailOf = (...parts: string[]) => {
  const kept = parts.filter(Boolean);
  return { detail: kept.join(' • '), parts: kept };
};

export function useDgiNotificationsFeed(): DgiNotice[] {
  const { calculs, tvaDecls, ibpDecls, pmeDecls, acompteDecls, soldeDecls, microDecls, rows } = useDgiPaymentRows();
  const [, setTick] = useState(0);

  // Keep "il y a 5 min" current.
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 60000);
    return () => clearInterval(t);
  }, []);

  return useMemo<DgiNotice[]>(() => {
    const list: DgiNotice[] = [
      ...calculs.map((c) => {
        const montants = impotTotalDuOf(c);
        return {
          id: `ipr_${c.id}`,
          kind: 'ipr' as const,
          at: c.createdAt,
          title: `Déclaration IPR — ${c.contribuableName || 'Non renseigné'}`,
          ...detailOf(`Salaires du mois de ${moisLabel(c.salairesMois)} ${c.annee}`, nif(c.contribuableNif)),
          amount: montants.length ? montants.map(formatMontant).join(' · ') : undefined,
        };
      }),
      ...tvaDecls.map((d) => ({
        id: `tva_${d.id}`,
        kind: 'tva' as const,
        at: d.createdAt,
        title: `Déclaration TVA — ${d.contribuableName || 'Non renseigné'}`,
        ...detailOf(tvaPeriodeLabel(d.periode), nif(d.contribuableNif)),
        amount: fc(d.tvaNetteAVerser),
      })),
      ...ibpDecls.map((d) => ({
        id: `ibp_${d.id}`,
        kind: 'ibp' as const,
        at: d.createdAt,
        title: `Déclaration IBP — ${d.contribuableName || 'Non renseigné'}`,
        ...detailOf(`Exercice ${d.annee}`, nif(d.contribuableNif)),
        amount: fc(d.figures?.soldeAPayer),
      })),
      ...pmeDecls.map((d) => ({
        id: `ibpPetites_${d.id}`,
        kind: 'ibpPetites' as const,
        at: d.createdAt,
        title: `Déclaration IBP-PE — ${d.contribuableName || 'Non renseigné'}`,
        ...detailOf(d.annee !== undefined ? `Année ${d.annee}` : '', d.natureActivite || '', nif(d.contribuableNif)),
        amount: fc(d.montantPaye),
      })),
      ...acompteDecls.map((d) => ({
        id: `acompte_${d.id}`,
        kind: 'acompte' as const,
        at: d.createdAt,
        title: `Bordereau ACOMPTE — ${d.contribuableName || 'Non renseigné'}`,
        ...detailOf('Acompte provisionnel', nif(d.contribuableNif)),
        amount: fc(d.acompteDu),
      })),
      ...soldeDecls.map((d) => ({
        id: `soldeIbpPetites_${d.id}`,
        kind: 'soldeIbpPetites' as const,
        at: d.createdAt,
        title: `Bordereau SOLDE IBP-PE — ${d.contribuableName || 'Non renseigné'}`,
        ...detailOf('Solde de l’IBP — petites entreprises', nif(d.contribuableNif)),
        amount: fc(d.soldeDu),
      })),
      ...microDecls.map((d) => ({
        id: `ibpMicro_${d.id}`,
        kind: 'ibpMicro' as const,
        at: d.createdAt,
        title: `Déclaration IBP-MICRO — ${d.contribuableName || 'Non renseigné'}`,
        ...detailOf('Impôt forfaitaire — micro-entreprises', nif(d.contribuableNif)),
        amount: fc(d.impotForfaitaireAnnuel),
      })),
      // Payments confirmed with their reference — the amount paid, of its tax.
      ...rows
        .filter((r) => r.state === 'paid' && r.confirmation)
        .map((r) => ({
          id: `p_${r.confirmation!.id}`,
          kind: 'paiement' as const,
          at: r.confirmation!.confirmedAt,
          title: `Paiement confirmé — ${r.contribuableName}`,
          ...detailOf(`${KIND_INFO[r.kind].code} • Réf. ${r.confirmation!.reference}`),
          amount:
            r.kind === 'ipr'
              ? (r.paidMontants || []).length
                ? (r.paidMontants || []).map(formatMontant).join(' · ')
                : undefined
              : fc(r.paidFigure),
        })),
    ];
    return list.sort((a, b) => (b.at || '').localeCompare(a.at || ''));
  }, [calculs, tvaDecls, ibpDecls, pmeDecls, acompteDecls, soldeDecls, microDecls, rows]);
}
