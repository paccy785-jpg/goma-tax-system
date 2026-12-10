import React, { useEffect, useState } from 'react';
import { Calculator, ChevronDown, FileText, Loader2, Lock, Plus, RotateCcw, Search, UserRound, Wallet, X } from 'lucide-react';
import { Button, MetricStrip, Panel } from '../ui';
import { TaxpayerSearch } from '../transfer/TaxpayerSearch';
import { parseFigure } from '../../utils/parseFigure';
import {
  DGI_ACOMPTE_MODES_PAIEMENT,
  acompteDuOf,
  saveDgiAcompteDeclaration,
  subscribeToDgiAcompteDeclarations,
  type DgiAcompteDeclaration,
} from '../../services/dgiAcompteService';
import type { Business, UserRole } from '../../types';

type Actor = { uid: string; displayName: string; role: UserRole };
import { fcText } from './DgiTvaIbpPaymentCards';
import { Row, fieldClass } from './DgiSoldeIbpPetitesView';

/** The full official title — the tile shows only ACOMPTE. */
const TITLE = 'BORDEREAU DE VERSEMENT D’ACOMPTE PROVISIONNEL';

/**
 * The columns of the bordereaux table: every option of the "Nouvelle
 * déclaration" card, in the card's order. "Calcul de l’impôt" is a title over
 * its two columns: (1) Impôt dû au titre de l’exercice précédent and
 * (2) Acompte dû (20% de ligne 1).
 */
const ACOMPTE_HEADERS: { key: string; label: string; w: number; right?: boolean }[] = [
  { key: 'contribuable', label: 'Contribuable', w: 220 },
  { key: 'impotPrecedent', label: 'Impôt dû au titre de l’exercice précédent', w: 310, right: true },
  { key: 'acompteDu', label: 'Acompte dû (20% de ligne 1)', w: 220, right: true },
  { key: 'modePaiement', label: 'Mode de paiement', w: 170 },
  { key: 'montantPaye', label: 'Montant payé', w: 160, right: true },
];

/** The two columns under "Calcul de l’impôt". */
const CALCUL_KEYS = ['impotPrecedent', 'acompteDu'];

/** The width the whole table is laid out at, from the columns above. */
const ACOMPTE_TABLE_WIDTH = ACOMPTE_HEADERS.reduce((w, h) => w + h.w, 0);

/** An amount in FC, or "—" when the bordereau has none. */
const amountText = (n: unknown) => (typeof n === 'number' ? fcText(n) : '—');

/**
 * The "BORDEREAU DE VERSEMENT D’ACOMPTE PROVISIONNEL" subtab of the DGI
 * Declarations tab: its "Déclarations enregistrées" card — the number of
 * bordereaux saved — and its panel: a search by taxpayer name, then the
 * bordereaux table, whose columns are every option of the card.
 */
export const DgiAcompteView: React.FC<{ canModify: boolean; taxpayers: Business[]; actor: Actor }> = ({
  canModify,
  taxpayers,
  actor,
}) => {
  /** The "Nouvelle déclaration" card. */
  const [open, setOpen] = useState(false);
  /** Saved bordereaux, newest first. */
  const [rows, setRows] = useState<DgiAcompteDeclaration[]>([]);
  const [loading, setLoading] = useState(true);
  /** Table search by taxpayer name. */
  const [nameQuery, setNameQuery] = useState('');
  useEffect(
    () =>
      subscribeToDgiAcompteDeclarations(
        (r) => {
          setRows(r);
          setLoading(false);
        },
        () => setLoading(false),
      ),
    [],
  );
  /** Keep only the bordereaux whose taxpayer name contains every word typed. */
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
            subline: 'Bordereaux de versement d’acompte provisionnel enregistrés',
            icon: <FileText className="w-4 h-4 text-accent" />,
          },
        ]}
      />
      <Panel
        title={<span className="text-[13px] tracking-[0.03em]">BORDEREAU DE VERSEMENT D’ACOMPTE PROVISIONNEL</span>}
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
          <label htmlFor="dgi-acompte-name-search" className="block text-xs font-semibold text-ink mb-1.5">
            Rechercher un contribuable
          </label>
          <div className="relative max-w-md">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-faint pointer-events-none" />
            <input
              id="dgi-acompte-name-search"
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
        {/* The bordereaux saved: one column per option of the card. */}
        <div className="overflow-x-auto scrollbar-thin">
          <table
            className="premium-table premium-table--grid table-fixed w-full text-left border-collapse font-sans"
            style={{ minWidth: ACOMPTE_TABLE_WIDTH }}
          >
            <colgroup>
              {ACOMPTE_HEADERS.map((h) => (
                <col key={h.key} style={{ width: h.w }} />
              ))}
            </colgroup>
            {/* Two header rows: "Calcul de l’impôt" spans its two columns, whose
                titles sit right below it; the other titles span both rows. */}
            <thead>
              <tr className="border-b border-line bg-surface2/50">
                {ACOMPTE_HEADERS.filter((h) => h.key !== 'acompteDu').map((h) =>
                  h.key === 'impotPrecedent' ? (
                    <th
                      key="calcul"
                      scope="colgroup"
                      colSpan={CALCUL_KEYS.length}
                      className="px-4 text-[11px] font-bold tracking-[0.06em] text-faint text-center whitespace-nowrap"
                      style={{ paddingTop: 10, paddingBottom: 10 }}
                    >
                      Calcul de l’impôt
                    </th>
                  ) : (
                    <th
                      key={h.key}
                      scope="col"
                      rowSpan={2}
                      className={`px-4 text-[11px] font-bold tracking-[0.06em] text-faint whitespace-nowrap ${
                        h.right ? 'text-right' : 'text-left'
                      }`}
                    >
                      {h.label}
                    </th>
                  ),
                )}
              </tr>
              <tr className="border-b border-line bg-surface2/50">
                {ACOMPTE_HEADERS.filter((h) => CALCUL_KEYS.includes(h.key)).map((h) => (
                  <th
                    key={h.key}
                    scope="col"
                    className="px-4 text-[11px] font-bold tracking-[0.06em] text-faint text-right whitespace-nowrap"
                    style={{ paddingTop: 10, paddingBottom: 10 }}
                  >
                    {h.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                <tr>
                  <td colSpan={ACOMPTE_HEADERS.length} className="px-4 py-10 text-center text-xs text-muted">
                    Chargement…
                  </td>
                </tr>
              ) : shownRows.length === 0 ? (
                <tr>
                  <td colSpan={ACOMPTE_HEADERS.length} className="px-4 py-10 text-center text-xs text-muted">
                    {nameWords.length > 0 ? 'Aucun contribuable ne correspond à la recherche.' : 'Aucun bordereau enregistré.'}
                  </td>
                </tr>
              ) : (
                shownRows.map((d) => (
                  <tr key={d.id} className="hover:bg-surface2/30 transition-premium">
                    <td className="px-4 py-3 align-middle text-xs text-ink">
                      <div className="font-semibold">{d.contribuableName || '—'}</div>
                      <div className="text-[11px] text-muted mt-0.5">
                        {d.contribuableNif ? `NIF ${d.contribuableNif}` : '—'}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-middle text-xs text-ink text-right tabular-nums whitespace-nowrap">
                      {amountText(d.impotPrecedent)}
                    </td>
                    <td className="px-4 py-3 align-middle text-xs text-ink text-right tabular-nums whitespace-nowrap">
                      {amountText(d.acompteDu)}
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

      {open && <NouvelAcompteCard taxpayers={taxpayers} actor={actor} onClose={() => setOpen(false)} />}
    </div>
  );
};

/**
 * The subtab's "Nouvelle déclaration" card, in the SOLDE IBP-PE card's design:
 *   I.  IDENTIFICATION DU REDEVABLE — the taxpayer search;
 *   II. CALCUL DE L'IMPÔT — "Base de calcul", which unfolds its two lines,
 *       each with its Montant: 1. Impôt dû au titre de l'exercice précédent
 *       (typed in) and 2. Acompte dû (20 % de ligne 1), worked out from line 1;
 *   III. MODE DE PAIEMENT — Chèque certifié, Virement or Autres, then the
 *       Montant payé (typed in).
 * "Enregistrer" saves the bordereau: it is counted on the subtab and waits
 * in the Accountant tab to be filled in.
 */
const NouvelAcompteCard: React.FC<{ taxpayers: Business[]; actor: Actor; onClose: () => void }> = ({
  taxpayers,
  actor,
  onClose,
}) => {
  const [contribuable, setContribuable] = useState<Business | null>(null);
  /** "Base de calcul" — folded until clicked. */
  const [baseOpen, setBaseOpen] = useState(false);
  /** Line 1, kept as typed so commas and dots stay as written. */
  const [impotPrecedent, setImpotPrecedent] = useState('');
  /** III. Mode de paiement — '' until chosen. */
  const [modePaiement, setModePaiement] = useState('');
  /** III. Montant payé, kept as typed. */
  const [montantPaye, setMontantPaye] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const impot = parseFigure(impotPrecedent);
  const impotInvalide = impotPrecedent.trim() !== '' && !(Number.isFinite(impot) && impot >= 0);
  /** Line 2 — Acompte dû = 20 % of line 1. */
  const acompteDu = impotPrecedent.trim() && !impotInvalide ? acompteDuOf(impot) : NaN;
  const montant = parseFigure(montantPaye);
  const montantInvalide = montantPaye.trim() !== '' && !(Number.isFinite(montant) && montant >= 0);

  const reset = () => {
    setContribuable(null);
    setImpotPrecedent('');
    setModePaiement('');
    setMontantPaye('');
    setFormError('');
  };

  const save = async () => {
    if (saving) return;
    if (!contribuable) return setFormError('Choisissez le contribuable.');
    if (!impotPrecedent.trim() || impotInvalide) {
      setBaseOpen(true);
      return setFormError('Saisissez l’impôt dû au titre de l’exercice précédent.');
    }
    if (!modePaiement) return setFormError('Choisissez le mode de paiement.');
    if (!montantPaye.trim() || montantInvalide) return setFormError('Saisissez un montant payé valide.');
    setFormError('');
    setSaving(true);
    try {
      await saveDgiAcompteDeclaration(
        {
          contribuableId: contribuable.id,
          contribuableName: contribuable.businessName || '',
          contribuableNif: contribuable.nif || '',
          contribuableAdresse: [contribuable.physicalAddress, contribuable.quartier, contribuable.commune]
            .filter(Boolean)
            .join(', '),
          impotPrecedent: impot,
          modePaiement,
          montantPaye: montant,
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

  /** A section heading, as "Calcul de l'impôt" on the SOLDE IBP-PE card. */
  const sectionHeading = (id: string, text: string) => (
    <div className="flex items-center gap-3">
      <h4 id={id} className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent whitespace-nowrap">
        {text}
      </h4>
      <span className="h-px flex-1 bg-line" aria-hidden="true" />
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
      onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dgi-acompte-title"
        className="bg-surface rounded-2xl border border-line shadow-2xl w-full max-w-xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Header — navy, as on the SOLDE IBP-PE card. */}
        <div className="px-6 py-4 bg-navy text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-1.5 rounded-lg bg-white/15 shrink-0">
              <Calculator className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 id="dgi-acompte-title" className="text-base font-bold font-display">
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
            <section aria-labelledby="dgi-acompte-ident" className="space-y-4">
              {sectionHeading('dgi-acompte-ident', 'I. Identification du redevable')}
              <div className="grid grid-cols-[28px_1fr] gap-3 items-start">
                <span className="mt-0.5 w-7 h-7 rounded-[8px] bg-accent-soft text-accent flex items-center justify-center">
                  <UserRound className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0">
                  <TaxpayerSearch
                    id="dgi-acompte-contribuable"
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

            {/* II. CALCUL DE L'IMPÔT — "Base de calcul" unfolds its two lines. */}
            <section aria-labelledby="dgi-acompte-calcul" className="space-y-4">
              {sectionHeading('dgi-acompte-calcul', 'II. Calcul de l’impôt')}
              <button
                type="button"
                onClick={() => setBaseOpen((o) => !o)}
                aria-expanded={baseOpen}
                aria-controls="dgi-acompte-base"
                className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-[10px] border text-left text-xs font-semibold text-ink transition-premium cursor-pointer ${
                  baseOpen ? 'border-accent/40 bg-accent-soft/40' : 'border-line bg-surface2 hover:border-accent/40'
                }`}
              >
                <span>Base de calcul</span>
                <ChevronDown className={`w-4 h-4 text-muted shrink-0 transition-transform ${baseOpen ? 'rotate-180' : ''}`} />
              </button>

              {baseOpen && (
                <div id="dgi-acompte-base" className="space-y-5 pl-4 border-l-2 border-accent/30">
                  {/* 1. Impôt dû au titre de l'exercice précédent — its Montant, typed in. */}
                  <Row n={1} label="Impôt dû au titre de l’exercice précédent" hint="Montant" htmlFor="dgi-acompte-impot-precedent">
                    <div className="relative">
                      <input
                        id="dgi-acompte-impot-precedent"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        value={impotPrecedent}
                        onChange={(e) => {
                          setImpotPrecedent(e.target.value);
                          setFormError('');
                        }}
                        placeholder="0,00"
                        aria-invalid={impotInvalide}
                        className={`${fieldClass} pr-10 ${impotInvalide ? '!border-danger' : ''}`}
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted pointer-events-none" data-no-i18n>
                        FC
                      </span>
                    </div>
                    {impotInvalide && <p className="text-[12px] text-danger">Montant invalide.</p>}
                  </Row>

                  {/* 2. Acompte dû (20 % de ligne 1) — its Montant, worked out from line 1. */}
                  <Row n={2} label="Acompte dû (20% de ligne 1)" hint="Montant = (1) × 20 %">
                    <div
                      id="dgi-acompte-acompte-du"
                      aria-readonly="true"
                      title="Acompte dû = 20 % de la ligne 1 — non modifiable"
                      className={`px-3 py-2.5 rounded-[10px] border text-base font-bold tabular-nums flex items-center justify-between gap-2 ${
                        Number.isFinite(acompteDu)
                          ? 'bg-accent-soft border-accent/30 text-accent-dark'
                          : 'bg-surface2 border-line text-faint'
                      }`}
                    >
                      <span>{Number.isFinite(acompteDu) ? fcText(acompteDu) : '—'}</span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted">
                        <Lock className="w-3 h-3" />
                        Verrouillé
                      </span>
                    </div>
                  </Row>
                </div>
              )}
            </section>

            {/* III. MODE DE PAIEMENT — the method, then the Montant payé. */}
            <section aria-labelledby="dgi-acompte-mode" className="space-y-5">
              {sectionHeading('dgi-acompte-mode', 'III. Mode de paiement')}
              <Row n={3} label="Mode de paiement" htmlFor="dgi-acompte-mode-paiement">
                <div className="relative">
                  <Wallet className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-faint pointer-events-none" />
                  <select
                    id="dgi-acompte-mode-paiement"
                    value={modePaiement}
                    onChange={(e) => {
                      setModePaiement(e.target.value);
                      setFormError('');
                    }}
                    className={`${fieldClass} pl-9 cursor-pointer`}
                  >
                    <option value="">Sélectionner le mode de paiement…</option>
                    {DGI_ACOMPTE_MODES_PAIEMENT.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </Row>
              <Row n={4} label="Montant payé" htmlFor="dgi-acompte-montant-paye">
                <div className="relative">
                  <input
                    id="dgi-acompte-montant-paye"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={montantPaye}
                    onChange={(e) => {
                      setMontantPaye(e.target.value);
                      setFormError('');
                    }}
                    placeholder="0,00"
                    aria-invalid={montantInvalide}
                    className={`${fieldClass} pr-10 ${montantInvalide ? '!border-danger' : ''}`}
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted pointer-events-none" data-no-i18n>
                    FC
                  </span>
                </div>
                {montantInvalide && <p className="text-[12px] text-danger">Montant invalide.</p>}
              </Row>
            </section>

            {formError && (
              <p role="alert" className="px-3 py-2 rounded-[10px] bg-danger/10 border border-danger/30 text-[12px] text-danger">
                {formError}
              </p>
            )}

            <p className="text-[11px] text-muted flex items-start gap-1.5 leading-relaxed">
              <Lock className="w-3 h-3 shrink-0 mt-px" />
              Un bordereau enregistré est ajouté aux déclarations enregistrées et ne peut plus être modifié ni supprimé.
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
