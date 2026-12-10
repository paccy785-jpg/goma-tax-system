import React, { useEffect, useState } from 'react';
import { Calculator, FileText, Loader2, Lock, Plus, RotateCcw, Search, UserRound, Wallet, X } from 'lucide-react';
import { Button, MetricStrip, Panel } from '../ui';
import { TaxpayerSearch } from '../transfer/TaxpayerSearch';
import { parseFigure } from '../../utils/parseFigure';
import {
  DGI_IBP_MICRO_MODES_PAIEMENT,
  saveDgiIbpMicroDeclaration,
  subscribeToDgiIbpMicroDeclarations,
  type DgiIbpMicroDeclaration,
} from '../../services/dgiIbpMicroService';
import type { Business, UserRole } from '../../types';
import { Row, fieldClass } from './DgiSoldeIbpPetitesView';
import { fcText } from './DgiTvaIbpPaymentCards';

type Actor = { uid: string; displayName: string; role: UserRole };

/** The full official title — the tile shows only IBP-MICRO. */
const TITLE = 'DECLARATION DE L’IMPOT FORFAITAIRE A CHARGE DES MICRO ESES EN MATIERE D’IBP';

/**
 * The columns of the declarations table: every option of the "Nouvelle
 * déclaration" card, titled as on the card and in the card's order.
 */
const IBP_MICRO_HEADERS: { key: string; label: string; w: number; right?: boolean }[] = [
  { key: 'contribuable', label: 'Contribuable', w: 220 },
  { key: 'chiffreAffairesAnnuel', label: 'Chiffre d’affaires annuel', w: 210, right: true },
  { key: 'impotForfaitaireAnnuel', label: 'Impôt forfaitaire annuel à payer', w: 260, right: true },
  { key: 'modePaiement', label: 'Mode de paiement', w: 170 },
  { key: 'montantPaye', label: 'Montant payé', w: 160, right: true },
];

/** The width the whole table is laid out at, from the columns above. */
const IBP_MICRO_TABLE_WIDTH = IBP_MICRO_HEADERS.reduce((w, h) => w + h.w, 0);

/** An amount in FC, or "—" when the declaration has none. */
const amountText = (n: unknown) => (typeof n === 'number' ? fcText(n) : '—');

/**
 * The "DECLARATION DE L'IMPOT FORFAITAIRE A CHARGE DES MICRO ESES EN MATIERE
 * D'IBP" subtab (IBP-MICRO) of the DGI Declarations tab — the same layout as
 * the other subtabs: its "Déclarations enregistrées" card — the number of
 * declarations saved — and its panel: a search by taxpayer name, the
 * declarations table (one column per option of the card) and, for Admin and
 * Cashier, the "Nouvelle déclaration" button.
 */
export const DgiIbpMicroView: React.FC<{ canModify: boolean; taxpayers: Business[]; actor: Actor }> = ({
  canModify,
  taxpayers,
  actor,
}) => {
  /** The "Nouvelle déclaration" card. */
  const [open, setOpen] = useState(false);
  /** Saved declarations, newest first. */
  const [rows, setRows] = useState<DgiIbpMicroDeclaration[]>([]);
  const [loading, setLoading] = useState(true);
  /** Table search by taxpayer name. */
  const [nameQuery, setNameQuery] = useState('');
  useEffect(
    () =>
      subscribeToDgiIbpMicroDeclarations(
        (r) => {
          setRows(r);
          setLoading(false);
        },
        () => setLoading(false),
      ),
    [],
  );
  /** Keep only the declarations whose taxpayer name contains every word typed. */
  const fold = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const nameWords = fold(nameQuery.trim()).split(/\s+/).filter(Boolean);
  const shownRows =
    nameWords.length === 0 ? rows : rows.filter((d) => nameWords.every((w) => fold(d.contribuableName || '').includes(w)));

  return (
    <div className="space-y-4">
      {/* Registered declarations — the same card as the other subtabs. */}
      <MetricStrip
        columns={1}
        className="!mt-0"
        items={[
          {
            label: 'Déclarations enregistrées',
            value: loading ? '…' : rows.length.toLocaleString('fr-FR'),
            trendType: 'muted',
            subline: 'Déclarations de l’impôt forfaitaire à charge des micro-entreprises en matière d’IBP enregistrées',
            icon: <FileText className="w-4 h-4 text-accent" />,
          },
        ]}
      />
      <Panel
        title={<span className="text-[13px] tracking-[0.03em]">{TITLE}</span>}
        padding="none"
        actions={
          canModify ? (
            <Button variant="primary" size="md" icon={<Plus className="w-4 h-4" />} onClick={() => setOpen(true)}>
              Nouvelle déclaration
            </Button>
          ) : undefined
        }
      >
        {/* Search by taxpayer name — no text inside the field, as on the other subtabs. */}
        <div className="px-6 py-4 border-b border-line">
          <label htmlFor="dgi-ibp-micro-name-search" className="block text-xs font-semibold text-ink mb-1.5">
            Rechercher un contribuable
          </label>
          <div className="relative max-w-md">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-faint pointer-events-none" />
            <input
              id="dgi-ibp-micro-name-search"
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
        {/* The declarations saved: one column per option of the card. */}
        <div className="overflow-x-auto scrollbar-thin">
          <table
            className="premium-table premium-table--grid table-fixed w-full text-left border-collapse font-sans"
            style={{ minWidth: IBP_MICRO_TABLE_WIDTH }}
          >
            <colgroup>
              {IBP_MICRO_HEADERS.map((h) => (
                <col key={h.key} style={{ width: h.w }} />
              ))}
            </colgroup>
            <thead>
              <tr className="border-b border-line bg-surface2/50">
                {IBP_MICRO_HEADERS.map((h) => (
                  <th
                    key={h.key}
                    scope="col"
                    className={`px-4 text-[11px] font-bold tracking-[0.06em] text-faint whitespace-nowrap ${
                      h.right ? 'text-right' : 'text-left'
                    }`}
                  >
                    {h.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                <tr>
                  <td colSpan={IBP_MICRO_HEADERS.length} className="px-4 py-10 text-center text-xs text-muted">
                    Chargement…
                  </td>
                </tr>
              ) : shownRows.length === 0 ? (
                <tr>
                  <td colSpan={IBP_MICRO_HEADERS.length} className="px-4 py-10 text-center text-xs text-muted">
                    {nameWords.length > 0 ? 'Aucun contribuable ne correspond à la recherche.' : 'Aucune déclaration enregistrée.'}
                  </td>
                </tr>
              ) : (
                shownRows.map((d) => (
                  <tr key={d.id} className="hover:bg-surface2/30 transition-premium">
                    <td className="px-4 py-3 align-middle text-xs text-ink">
                      <div className="font-semibold truncate" title={d.contribuableName}>
                        {d.contribuableName || '—'}
                      </div>
                      <div className="text-[11px] text-muted mt-0.5">
                        {d.contribuableNif ? `NIF ${d.contribuableNif}` : '—'}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-middle text-xs text-ink text-right tabular-nums whitespace-nowrap">
                      {amountText(d.chiffreAffairesAnnuel)}
                    </td>
                    <td className="px-4 py-3 align-middle text-xs text-ink text-right tabular-nums whitespace-nowrap">
                      {amountText(d.impotForfaitaireAnnuel)}
                    </td>
                    <td className="px-4 py-3 align-middle text-xs text-ink">{d.modePaiement || '—'}</td>
                    <td className="px-4 py-3 align-middle text-xs text-ink text-right tabular-nums whitespace-nowrap font-bold">
                      {amountText(d.montantPaye)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Panel>

      {open && <NouvelleIbpMicroCard taxpayers={taxpayers} actor={actor} onClose={() => setOpen(false)} />}
    </div>
  );
};

/** The FC suffix inside an amount field. */
const FcSuffix = () => (
  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted pointer-events-none" data-no-i18n>
    FC
  </span>
);

/**
 * The IBP-MICRO subtab's "Nouvelle déclaration" card — the premium design of
 * the ACOMPTE and SOLDE IBP-PE cards:
 *   I. IDENTIFICATION DU REDEVABLE — the taxpayer search;
 *   II. CHIFFRE D’AFFAIRES ANNUEL — its amount, typed in;
 *   III. IMPÔT FORFAITAIRE ANNUEL A PAYER — its amount, typed in;
 *   IV. MODE DE PAIEMENT — Espèces, Chèque certifié or Virement, then the
 *       Montant payé (typed in).
 * "Enregistrer" saves the declaration: it is counted on the subtab.
 */
const NouvelleIbpMicroCard: React.FC<{ taxpayers: Business[]; actor: Actor; onClose: () => void }> = ({
  taxpayers,
  actor,
  onClose,
}) => {
  const [contribuable, setContribuable] = useState<Business | null>(null);
  /** II and III, kept as typed so commas and dots stay as written. */
  const [chiffreAffaires, setChiffreAffaires] = useState('');
  const [impotForfaitaire, setImpotForfaitaire] = useState('');
  /** IV. Mode de paiement — '' until chosen. */
  const [modePaiement, setModePaiement] = useState('');
  /** IV. Montant payé, kept as typed. */
  const [montantPaye, setMontantPaye] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  /** A typed amount: its value, and whether what was typed is not one. */
  const amount = (raw: string) => {
    const n = parseFigure(raw);
    return { n, invalid: raw.trim() !== '' && !(Number.isFinite(n) && n >= 0) };
  };
  const ca = amount(chiffreAffaires);
  const impot = amount(impotForfaitaire);
  const montant = amount(montantPaye);

  const reset = () => {
    setContribuable(null);
    setChiffreAffaires('');
    setImpotForfaitaire('');
    setModePaiement('');
    setMontantPaye('');
    setFormError('');
  };

  const save = async () => {
    if (saving) return;
    if (!contribuable) return setFormError('Choisissez le contribuable.');
    if (!chiffreAffaires.trim() || ca.invalid) return setFormError('Saisissez le chiffre d’affaires annuel.');
    if (!impotForfaitaire.trim() || impot.invalid) return setFormError('Saisissez l’impôt forfaitaire annuel à payer.');
    if (!modePaiement) return setFormError('Choisissez le mode de paiement.');
    if (!montantPaye.trim() || montant.invalid) return setFormError('Saisissez un montant payé valide.');
    setFormError('');
    setSaving(true);
    try {
      await saveDgiIbpMicroDeclaration(
        {
          contribuableId: contribuable.id,
          contribuableName: contribuable.businessName || '',
          contribuableNif: contribuable.nif || '',
          contribuableAdresse: [contribuable.physicalAddress, contribuable.quartier, contribuable.commune]
            .filter(Boolean)
            .join(', '),
          chiffreAffairesAnnuel: ca.n,
          impotForfaitaireAnnuel: impot.n,
          modePaiement,
          montantPaye: montant.n,
        },
        actor,
      );
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'L’enregistrement a échoué. Réessayez.');
      setSaving(false);
    }
  };

  // Not while saving, so a refusal is always shown.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  /** A section heading, as on the ACOMPTE card. */
  const sectionHeading = (id: string, text: string) => (
    <div className="flex items-center gap-3">
      <h4 id={id} className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent whitespace-nowrap">
        {text}
      </h4>
      <span className="h-px flex-1 bg-line" aria-hidden="true" />
    </div>
  );

  /** An amount field in FC, typed in. */
  const amountField = (id: string, value: string, set: (v: string) => void, invalid: boolean, labelledBy: string) => (
    <>
      <div className="relative">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          onChange={(e) => {
            set(e.target.value);
            setFormError('');
          }}
          placeholder="0,00"
          aria-invalid={invalid}
          aria-describedby={labelledBy}
          className={`${fieldClass} pr-10 ${invalid ? '!border-danger' : ''}`}
        />
        <FcSuffix />
      </div>
      {invalid && <p className="text-[12px] text-danger">Montant invalide.</p>}
    </>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
      onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dgi-ibp-micro-title"
        className="bg-surface rounded-2xl border border-line shadow-2xl w-full max-w-xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Header — navy, as on the ACOMPTE and SOLDE IBP-PE cards. */}
        <div className="px-6 py-4 bg-navy text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-1.5 rounded-lg bg-white/15 shrink-0">
              <Calculator className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 id="dgi-ibp-micro-title" className="text-base font-bold font-display">
                Nouvelle déclaration
              </h3>
              <p className="text-[11px] text-white/70 uppercase tracking-[0.06em] leading-snug">{TITLE}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Fermer"
            className="p-1 rounded-md text-white/80 hover:text-white hover:bg-white/10 cursor-pointer shrink-0 disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto">
          <fieldset disabled={saving} className="p-6 space-y-5 min-w-0">
            {/* I. IDENTIFICATION DU REDEVABLE — the taxpayer search. */}
            <section aria-labelledby="dgi-ibp-micro-ident" className="space-y-4">
              {sectionHeading('dgi-ibp-micro-ident', 'I. Identification du redevable')}
              <div className="grid grid-cols-[28px_1fr] gap-3 items-start">
                <span className="mt-0.5 w-7 h-7 rounded-[8px] bg-accent-soft text-accent flex items-center justify-center">
                  <UserRound className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0">
                  <TaxpayerSearch
                    id="dgi-ibp-micro-contribuable"
                    label="Contribuable"
                    hint="Nom, NIF ou commune"
                    taxpayers={taxpayers}
                    value={contribuable}
                    onChange={(b) => {
                      setContribuable(b);
                      setFormError('');
                    }}
                    showAllOnFocus
                  />
                </div>
              </div>
            </section>

            {/* II. CHIFFRE D'AFFAIRES ANNUEL — its amount, typed in. */}
            <section aria-labelledby="dgi-ibp-micro-ca-h" className="space-y-4">
              {sectionHeading('dgi-ibp-micro-ca-h', 'II. Chiffre d’affaires annuel')}
              <Row n={1} label="Montant" htmlFor="dgi-ibp-micro-chiffre-affaires">
                {amountField('dgi-ibp-micro-chiffre-affaires', chiffreAffaires, setChiffreAffaires, ca.invalid, 'dgi-ibp-micro-ca-h')}
              </Row>
            </section>

            {/* III. IMPÔT FORFAITAIRE ANNUEL A PAYER — its amount, typed in. */}
            <section aria-labelledby="dgi-ibp-micro-impot-h" className="space-y-4">
              {sectionHeading('dgi-ibp-micro-impot-h', 'III. Impôt forfaitaire annuel à payer')}
              <Row n={2} label="Montant" htmlFor="dgi-ibp-micro-impot-forfaitaire">
                {amountField('dgi-ibp-micro-impot-forfaitaire', impotForfaitaire, setImpotForfaitaire, impot.invalid, 'dgi-ibp-micro-impot-h')}
              </Row>
            </section>

            {/* IV. MODE DE PAIEMENT — the method, then the Montant payé. */}
            <section aria-labelledby="dgi-ibp-micro-mode-h" className="space-y-5">
              {sectionHeading('dgi-ibp-micro-mode-h', 'IV. Mode de paiement')}
              <Row n={3} label="Mode de paiement" htmlFor="dgi-ibp-micro-mode-paiement">
                <div className="relative">
                  <Wallet className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-faint pointer-events-none" />
                  <select
                    id="dgi-ibp-micro-mode-paiement"
                    value={modePaiement}
                    onChange={(e) => {
                      setModePaiement(e.target.value);
                      setFormError('');
                    }}
                    className={`${fieldClass} pl-9 cursor-pointer`}
                  >
                    <option value="">Sélectionner le mode de paiement…</option>
                    {DGI_IBP_MICRO_MODES_PAIEMENT.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </Row>
              <Row n={4} label="Montant payé" htmlFor="dgi-ibp-micro-montant-paye">
                {amountField('dgi-ibp-micro-montant-paye', montantPaye, setMontantPaye, montant.invalid, 'dgi-ibp-micro-mode-h')}
              </Row>
            </section>

            {formError && (
              <p role="alert" className="px-3 py-2 rounded-[10px] bg-danger/10 border border-danger/30 text-[12px] text-danger">
                {formError}
              </p>
            )}

            <p className="text-[11px] text-muted flex items-start gap-1.5 leading-relaxed">
              <Lock className="w-3 h-3 shrink-0 mt-px" />
              Une déclaration enregistrée est ajoutée aux déclarations enregistrées et ne peut plus être modifiée ni supprimée.
            </p>
          </fieldset>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-line bg-surface2/50 flex items-center justify-between gap-2 shrink-0">
          <Button variant="ghost" size="sm" icon={<RotateCcw className="w-3.5 h-3.5" />} onClick={reset} disabled={saving}>
            Réinitialiser
          </Button>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={onClose} disabled={saving}>
              Fermer
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={save}
              disabled={saving}
              icon={saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Lock className="w-3.5 h-3.5" />}
            >
              {saving ? 'Enregistrement…' : 'Enregistrer'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
