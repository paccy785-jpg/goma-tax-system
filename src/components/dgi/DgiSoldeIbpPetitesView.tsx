import React, { useEffect, useState } from 'react';
import { Calculator, FileText, Loader2, Lock, Plus, RotateCcw, Search, UserRound, Wallet, X } from 'lucide-react';
import { Button, MetricStrip, Panel } from '../ui';
import { TaxpayerSearch } from '../transfer/TaxpayerSearch';
import { fcText } from './DgiTvaIbpPaymentCards';
import { parseFigure } from '../../utils/parseFigure';
import {
  DGI_SOLDE_IBP_PETITES_MODES_PAIEMENT,
  saveDgiSoldeIbpPetitesDeclaration,
  soldeDuOf,
  subscribeToDgiSoldeIbpPetitesDeclarations,
  type DgiSoldeIbpPetitesDeclaration,
} from '../../services/dgiSoldeIbpPetitesService';
import type { Business, UserRole } from '../../types';

type Actor = { uid: string; displayName: string; role: UserRole };

/** The full official title — the tile shows only SOLDE IBP-PE. */
const TITLE = 'BORDEREAU DE VERSEMENT DU SOLDE DE IBP A CHARGE DES PETITES ENTREPRISES';

/**
 * The columns of the bordereaux table: every option of the "Nouvelle
 * déclaration" card, titled as on the card and in the card's order.
 */
const SOLDE_HEADERS: { key: string; label: string; w: number; right?: boolean }[] = [
  { key: 'contribuable', label: 'Contribuable', w: 220 },
  { key: 'impotDeclare', label: 'Impôt déclaré', w: 160, right: true },
  { key: 'acomptePaye', label: 'Acompte payé', w: 160, right: true },
  { key: 'soldeDu', label: 'Solde dû', w: 160, right: true },
  { key: 'modePaiement', label: 'Mode de paiement', w: 150 },
  { key: 'montantPaye', label: 'Montant payé', w: 160, right: true },
];

/** The width the whole table is laid out at, from the columns above. */
const SOLDE_TABLE_WIDTH = SOLDE_HEADERS.reduce((w, h) => w + h.w, 0);

/** An amount in FC, or "—" when the bordereau has none. */
const amountText = (n: unknown) => (typeof n === 'number' ? fcText(n) : '—');

/**
 * The "BORDEREAU DE VERSEMENT DU SOLDE DE IBP A CHARGE DES PETITES
 * ENTREPRISES" subtab (SOLDE IBP-PE) of the DGI Declarations tab — the same
 * layout as the ACOMPTE subtab: its "Déclarations enregistrées" card — the
 * number of bordereaux saved — and its panel, with a search by taxpayer name.
 */
export const DgiSoldeIbpPetitesView: React.FC<{ canModify: boolean; taxpayers: Business[]; actor: Actor }> = ({
  canModify,
  taxpayers,
  actor,
}) => {
  /** The "Nouvelle déclaration" card. */
  const [open, setOpen] = useState(false);
  /** Saved bordereaux, newest first. */
  const [rows, setRows] = useState<DgiSoldeIbpPetitesDeclaration[]>([]);
  const [loading, setLoading] = useState(true);
  /** Table search by taxpayer name. */
  const [nameQuery, setNameQuery] = useState('');
  useEffect(
    () =>
      subscribeToDgiSoldeIbpPetitesDeclarations(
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
            subline: 'Bordereaux de versement du solde de l’IBP à charge des petites entreprises enregistrés',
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
          <label htmlFor="dgi-solde-ibp-pe-name-search" className="block text-xs font-semibold text-ink mb-1.5">
            Rechercher un contribuable
          </label>
          <div className="relative max-w-md">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-faint pointer-events-none" />
            <input
              id="dgi-solde-ibp-pe-name-search"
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
            style={{ minWidth: SOLDE_TABLE_WIDTH }}
          >
            <colgroup>
              {SOLDE_HEADERS.map((h) => (
                <col key={h.key} style={{ width: h.w }} />
              ))}
            </colgroup>
            <thead>
              <tr className="border-b border-line bg-surface2/50">
                {SOLDE_HEADERS.map((h) => (
                  <th
                    key={h.key}
                    scope="col"
                    className={`px-4 py-3.5 text-[11px] font-bold tracking-[0.06em] text-faint align-bottom ${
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
                  <td colSpan={SOLDE_HEADERS.length} className="px-4 py-10 text-center text-xs text-muted">
                    Chargement…
                  </td>
                </tr>
              ) : shownRows.length === 0 ? (
                <tr>
                  <td colSpan={SOLDE_HEADERS.length} className="px-4 py-10 text-center text-xs text-muted">
                    {nameWords.length > 0 ? 'Aucun contribuable ne correspond à la recherche.' : 'Aucun bordereau enregistré.'}
                  </td>
                </tr>
              ) : (
                shownRows.map((d) => (
                  <tr key={d.id} className="hover:bg-surface2/30 transition-premium">
                    <td className="px-4 py-3 align-top text-xs text-ink">
                      <div className="font-semibold">{d.contribuableName || '—'}</div>
                      <div className="text-[11px] text-muted mt-0.5">
                        {d.contribuableNif ? `NIF ${d.contribuableNif}` : '—'}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-ink text-right tabular-nums whitespace-nowrap">
                      {amountText(d.impotDeclare)}
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-ink text-right tabular-nums whitespace-nowrap">
                      {amountText(d.acomptePaye)}
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-ink text-right tabular-nums whitespace-nowrap">
                      {amountText(d.soldeDu)}
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-ink">{d.modePaiement || '—'}</td>
                    <td className="px-4 py-3 align-top text-xs text-ink text-right tabular-nums whitespace-nowrap font-bold">
                      {amountText(d.montantPaye)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Panel>

      {open && <NouveauSoldeCard taxpayers={taxpayers} actor={actor} onClose={() => setOpen(false)} />}
    </div>
  );
};

/** The fields of the card — as on the DPRNK Calcul d'impôts card (shared with the ACOMPTE card). */
export const fieldClass =
  'w-full px-3 py-2.5 text-sm rounded-[10px] border border-line bg-surface text-ink placeholder:text-faint focus:border-accent focus:outline-none transition-premium font-sans tabular-nums';

/** One numbered line of the card: its number, its label (and hint), its field. */
export const Row: React.FC<{ n: number; label: string; hint?: string; htmlFor?: string; children: React.ReactNode }> = ({
  n,
  label,
  hint,
  htmlFor,
  children,
}) => (
  <div className="grid grid-cols-[28px_1fr] gap-3 items-start">
    <span className="mt-0.5 w-7 h-7 rounded-[8px] bg-surface2 text-ink text-[12px] font-bold flex items-center justify-center font-mono">
      {n}
    </span>
    <div className="space-y-1.5 min-w-0">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={htmlFor} className="text-xs font-semibold text-ink">
          {label}
        </label>
        {hint && <span className="text-[11px] font-mono text-faint shrink-0">{hint}</span>}
      </div>
      {children}
    </div>
  </div>
);

/**
 * The subtab's "Nouvelle déclaration" card: the taxpayer, then CALCUL DE
 * L'IMPÔT — Impôt déclaré and Acompte payé, typed in, and Solde dû, worked out
 * as Impôt déclaré − Acompte payé — then the Mode de paiement (Espèces) and,
 * at the bottom, the Montant payé: the Solde dû.
 */
const NouveauSoldeCard: React.FC<{ taxpayers: Business[]; actor: Actor; onClose: () => void }> = ({
  taxpayers,
  actor,
  onClose,
}) => {
  const [contribuable, setContribuable] = useState<Business | null>(null);
  /** Kept as typed, so commas and dots stay as written. */
  const [impotDeclare, setImpotDeclare] = useState('');
  const [acomptePaye, setAcomptePaye] = useState('');
  /** Mode de paiement — '' until chosen. */
  const [modePaiement, setModePaiement] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const impot = parseFigure(impotDeclare);
  const acompte = parseFigure(acomptePaye);
  const impotInvalide = impotDeclare.trim() !== '' && !(Number.isFinite(impot) && impot >= 0);
  const acompteInvalide = acomptePaye.trim() !== '' && !(Number.isFinite(acompte) && acompte >= 0);
  /** Solde dû = Impôt déclaré − Acompte payé, to the cent. */
  const soldeDu = impotDeclare.trim() && acomptePaye.trim() ? soldeDuOf(impot, acompte) : NaN;
  const soldeNegatif = Number.isFinite(soldeDu) && soldeDu < 0;
  /** Montant payé = Solde dû (nothing while the Solde dû is not a valid figure). */
  const montantPaye = Number.isFinite(soldeDu) && !soldeNegatif ? soldeDu : NaN;

  const save = async () => {
    if (saving) return;
    if (!contribuable) return setFormError('Choisissez le contribuable.');
    if (!impotDeclare.trim() || impotInvalide) return setFormError('Saisissez un impôt déclaré valide.');
    if (!acomptePaye.trim() || acompteInvalide) return setFormError('Saisissez un acompte payé valide.');
    if (soldeNegatif) return setFormError('L’acompte payé dépasse l’impôt déclaré.');
    if (!modePaiement) return setFormError('Choisissez le mode de paiement.');
    setFormError('');
    setSaving(true);
    try {
      await saveDgiSoldeIbpPetitesDeclaration(
        {
          contribuableId: contribuable.id,
          contribuableName: contribuable.businessName || '',
          contribuableNif: contribuable.nif || '',
          contribuableAdresse: [contribuable.physicalAddress, contribuable.quartier, contribuable.commune]
            .filter(Boolean)
            .join(', '),
          impotDeclare: impot,
          acomptePaye: acompte,
          modePaiement,
        },
        actor,
      );
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'L’enregistrement a échoué. Réessayez.');
      setSaving(false);
    }
  };

  /** Réinitialiser — empties the card, as on the DPRNK Calcul d'impôts card. */
  const reset = () => {
    setContribuable(null);
    setImpotDeclare('');
    setAcomptePaye('');
    setModePaiement('');
    setFormError('');
  };

  // Not while saving, so a refusal is always shown.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
      onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dgi-solde-ibp-pe-title"
        className="bg-surface rounded-2xl border border-line shadow-2xl w-full max-w-xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Header — navy, as on the DPRNK Calcul d'impôts card. */}
        <div className="px-6 py-4 bg-navy text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-1.5 rounded-lg bg-white/15 shrink-0">
              <Calculator className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 id="dgi-solde-ibp-pe-title" className="text-base font-bold font-display">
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
            className="p-1 rounded-md text-white/80 hover:text-white hover:bg-white/10 cursor-pointer disabled:opacity-50 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto">
          <fieldset disabled={saving} className="p-6 space-y-5 min-w-0">
            {/* Contribuable — the taxpayer search. */}
            <div className="grid grid-cols-[28px_1fr] gap-3 items-start">
              <span className="mt-0.5 w-7 h-7 rounded-[8px] bg-accent-soft text-accent flex items-center justify-center">
                <UserRound className="w-3.5 h-3.5" />
              </span>
              <div className="min-w-0">
                <TaxpayerSearch
                  id="dgi-solde-ibp-pe-contribuable"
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

            {/* CALCUL DE L'IMPÔT */}
            <section aria-labelledby="dgi-solde-ibp-pe-calcul" className="space-y-5">
              <div className="flex items-center gap-3">
                <h4
                  id="dgi-solde-ibp-pe-calcul"
                  className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent whitespace-nowrap"
                >
                  Calcul de l’impôt
                </h4>
                <span className="h-px flex-1 bg-line" aria-hidden="true" />
              </div>

              <Row n={1} label="Impôt déclaré" hint="FC" htmlFor="dgi-solde-ibp-pe-impot">
                <input
                  id="dgi-solde-ibp-pe-impot"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={impotDeclare}
                  onChange={(e) => {
                    setImpotDeclare(e.target.value);
                    setFormError('');
                  }}
                  placeholder="0,00"
                  aria-invalid={impotInvalide}
                  className={`${fieldClass} ${impotInvalide ? '!border-danger' : ''}`}
                />
                {impotInvalide && <p className="text-[12px] text-danger">Montant invalide.</p>}
              </Row>

              <Row n={2} label="Acompte payé" hint="FC" htmlFor="dgi-solde-ibp-pe-acompte">
                <input
                  id="dgi-solde-ibp-pe-acompte"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={acomptePaye}
                  onChange={(e) => {
                    setAcomptePaye(e.target.value);
                    setFormError('');
                  }}
                  placeholder="0,00"
                  aria-invalid={acompteInvalide}
                  className={`${fieldClass} ${acompteInvalide ? '!border-danger' : ''}`}
                />
                {acompteInvalide && <p className="text-[12px] text-danger">Montant invalide.</p>}
              </Row>

              {/* Solde dû — worked out, highlighted like the DPRNK "Solde à payer". */}
              <Row n={3} label="Solde dû" hint="(1) − (2)">
                <div
                  id="dgi-solde-ibp-pe-solde"
                  aria-readonly="true"
                  aria-invalid={soldeNegatif}
                  className={`px-3 py-2.5 rounded-[10px] border text-base font-bold tabular-nums ${
                    !Number.isFinite(soldeDu)
                      ? 'bg-surface2 border-line text-faint'
                      : soldeNegatif
                        ? 'bg-danger/10 border-danger/40 text-danger'
                        : 'bg-accent-soft border-accent/30 text-accent-dark'
                  }`}
                >
                  {Number.isFinite(soldeDu) ? fcText(soldeDu) : '—'}
                </div>
                {soldeNegatif && <p className="text-[12px] text-danger">L’acompte payé dépasse l’impôt déclaré.</p>}
              </Row>
            </section>

            {/* Mode de paiement — cash only. */}
            <Row n={4} label="Mode de paiement" htmlFor="dgi-solde-ibp-pe-mode">
              <div className="relative">
                <Wallet className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-faint pointer-events-none" />
                <select
                  id="dgi-solde-ibp-pe-mode"
                  value={modePaiement}
                  onChange={(e) => {
                    setModePaiement(e.target.value);
                    setFormError('');
                  }}
                  className={`${fieldClass} pl-9 cursor-pointer`}
                >
                  <option value="">Sélectionner le mode de paiement…</option>
                  {DGI_SOLDE_IBP_PETITES_MODES_PAIEMENT.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </Row>

            {/* Montant payé — the Solde dû, locked. */}
            <Row n={5} label="Montant payé" hint="= (3)">
              <div
                id="dgi-solde-ibp-pe-montant-paye"
                aria-readonly="true"
                title="Montant payé = Solde dû — non modifiable"
                className="px-3 py-2.5 rounded-[10px] bg-surface2 border border-line text-sm font-semibold text-ink tabular-nums flex items-center justify-between gap-2 cursor-not-allowed select-none"
              >
                <span>{Number.isFinite(montantPaye) ? fcText(montantPaye) : '—'}</span>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted">
                  <Lock className="w-3 h-3" />
                  Verrouillé
                </span>
              </div>
            </Row>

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
