import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, FilePen, FileText, Save, Search, X } from 'lucide-react';
import { Button, MetricStrip, Panel } from '../ui';
import { TaxpayerSearch } from '../transfer/TaxpayerSearch';
import { parseFigure } from '../../utils/parseFigure';
import {
  saveDgiIbpPetiteDeclaration,
  subscribeToDgiIbpPetitesDeclarations,
  type DgiIbpPetiteDeclaration,
  type DgiIbpPetitesNature,
} from '../../services/dgiIbpPetitesService';
import { ANNEES } from '../../services/dgiCalculImpotService';
import type { Business, UserRole } from '../../types';

type Actor = { uid: string; displayName: string; role: UserRole };

const inputClass =
  'w-full px-3.5 py-2 bg-surface2 border border-line rounded-[10px] text-xs text-ink focus:border-accent focus:outline-none transition-premium font-sans';

/** The two activities offered by the "Nature d'activités" dropdowns. */
const NATURES_ACTIVITE = ['Ventes', 'Prestations de services'] as const;

/**
 * The IBP rate of each activity, in percent — hardcoded by the small-enterprise
 * regime: 1% on sales, 2% on services. Selecting an activity fills it in.
 */
export const TAUX_PAR_NATURE: Record<string, string> = {
  Ventes: '1',
  'Prestations de services': '2',
};

/** An input with room on the right for a "%" suffix. */
const percentInputClass =
  'w-full pl-3.5 pr-9 py-2 bg-surface2 border border-line rounded-[10px] text-xs text-ink focus:border-accent focus:outline-none transition-premium font-sans tabular-nums';

/** A worked-out figure: whole numbers as is, others with two decimals (1 600 000,50). */
const figureText = (n: number) =>
  Number.isFinite(n)
    ? n.toLocaleString('fr-FR', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })
    : '';

/**
 * The columns of the declarations table: every option of the "Fill in
 * declaration" card, in the card's order, one column each.
 */
const IBP_PETITES_HEADERS: { key: string; label: string; w: number; right?: boolean }[] = [
  { key: 'contribuable', label: 'Contribuable', w: 190 },
  { key: 'annee', label: 'Année', w: 80 },
  { key: 'nature', label: 'Nature d’activités', w: 150 },
  { key: 'chiffreAffaires', label: 'Chiffre d’affaires (a)', w: 140, right: true },
  { key: 'taux', label: 'Taux (b)', w: 90, right: true },
  { key: 'impotDu', label: 'Impôt dû c = (a) × (b)', w: 160, right: true },
  { key: 'quotite60', label: 'Quotité de 60% à payer d = (c × 60%)', w: 190, right: true },
  { key: 'quotite40', label: 'Quotité de 40% restant due e = (c × 40%)', w: 190, right: true },
  { key: 'montantPaye', label: 'Montant payé', w: 130, right: true },
];

/** The width the whole table is laid out at, from the columns above. */
const IBP_PETITES_TABLE_WIDTH = IBP_PETITES_HEADERS.reduce((w, h) => w + h.w, 0);



/**
 * The "DECLARATION DE IBP A CHARGE DES PETITES ENTREPRISES" subtab of the DGI
 * Declarations tab. Same layout as the other declaration subtabs — the metric
 * card, the "Fill in declaration" button and the declarations table, whose
 * columns are every option of the card.
 */
export const DgiIbpPetitesView: React.FC<{ canModify: boolean; taxpayers: Business[]; actor: Actor }> = ({
  canModify,
  taxpayers,
  actor,
}) => {
  const [open, setOpen] = useState(false);
  /** Table search by taxpayer name. */
  const [nameQuery, setNameQuery] = useState('');
  const [rows, setRows] = useState<DgiIbpPetiteDeclaration[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  useEffect(
    () =>
      subscribeToDgiIbpPetitesDeclarations(
        (r) => {
          setRows(r);
          setLoading(false);
        },
        () => {
          setLoadError('Impossible de charger les déclarations.');
          setLoading(false);
        },
      ),
    [],
  );

  /** Keep only the declarations whose taxpayer name contains every word typed. */
  const fold = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const nameWords = useMemo(() => fold(nameQuery.trim()).split(/\s+/).filter(Boolean), [nameQuery]);
  const shownRows =
    nameWords.length === 0 ? rows : rows.filter((d) => nameWords.every((w) => fold(d.contribuableName || '').includes(w)));

  return (
    <div className="space-y-4">
      {/*
        Registered declarations — the same card as the other subtabs: the
        number of IBP-PE declarations saved from the "Fill in declaration"
        card.
      */}
      <MetricStrip
        columns={1}
        className="!mt-0"
        items={[
          {
            label: 'Déclarations enregistrées',
            value: loading ? '…' : rows.length.toLocaleString('fr-FR'),
            trendType: 'muted',
            subline: 'Déclarations de l’impôt sur les bénéfices et profits (petites entreprises) enregistrées',
            icon: <FileText className="w-4 h-4 text-accent" />,
          },
        ]}
      />
      {canModify && (
        <div className="flex justify-end">
          <Button variant="primary" size="md" icon={<FilePen className="w-4 h-4" />} onClick={() => setOpen(true)}>
            Nouvelle déclaration
          </Button>
        </div>
      )}

      {/* The declarations table, laid out like the other declaration tables:
          Contribuable and every option of the card across the top, one row per
          declaration. Fixed widths and a rule between columns keep it readable. */}
      {/* Titled with the declaration's full official name, since its tile
          shows only the code — as on the other subtabs. */}
      <Panel
        title={<span className="text-[13px] tracking-[0.03em]">DECLARATION DE IBP A CHARGE DES PETITES ENTREPRISES</span>}
        padding="none"
      >
        {/* Search by taxpayer name — no text inside the field. */}
        <div className="px-6 py-4 border-b border-line">
          <label htmlFor="dgi-ibp-petites-name-search" className="block text-xs font-semibold text-ink mb-1.5">
            Rechercher un contribuable
          </label>
          <div className="relative max-w-md">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-faint pointer-events-none" />
            <input
              id="dgi-ibp-petites-name-search"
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
        <div className="overflow-x-auto scrollbar-thin">
          <table
            className="premium-table premium-table--grid table-fixed w-full text-left border-collapse font-sans"
            style={{ minWidth: IBP_PETITES_TABLE_WIDTH }}
          >
            <colgroup>
              {IBP_PETITES_HEADERS.map((h) => (
                <col key={h.key} style={{ width: h.w }} />
              ))}
            </colgroup>
            {/* The column titles stay in French, as on the card and the form. */}
            <thead>
              <tr className="border-b border-line bg-surface2/50">
                {IBP_PETITES_HEADERS.map((h) => (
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
                  <td colSpan={IBP_PETITES_HEADERS.length} className="px-4 py-10 text-center text-xs text-muted">
                    Chargement…
                  </td>
                </tr>
              ) : shownRows.length === 0 ? (
                <tr>
                  <td colSpan={IBP_PETITES_HEADERS.length} className="px-4 py-10 text-center text-xs text-muted">
                    {loadError ||
                      (nameWords.length > 0
                        ? 'Aucun contribuable ne correspond à la recherche.'
                        : 'Aucune déclaration enregistrée.')}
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
                    <td className="px-4 py-3 align-top text-xs text-ink tabular-nums">{d.annee ?? '—'}</td>
                    <td className="px-4 py-3 align-top text-xs text-ink">{d.natureActivite || '—'}</td>
                    <td className="px-4 py-3 align-top text-xs text-ink text-right tabular-nums whitespace-nowrap">
                      {figureText(d.chiffreAffaires)}
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-ink text-right tabular-nums whitespace-nowrap">
                      {figureText(d.taux)} %
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-ink text-right tabular-nums whitespace-nowrap">
                      {figureText(d.impotDu)}
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-ink text-right tabular-nums whitespace-nowrap">
                      {figureText(d.quotite60)}
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-ink text-right tabular-nums whitespace-nowrap">
                      {figureText(d.quotite40)}
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-ink text-right tabular-nums whitespace-nowrap font-bold">
                      {figureText(d.montantPaye)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Panel>

      {open && (
        <FillIbpPetitesDeclarationCard
          taxpayers={taxpayers}
          actor={actor}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
};

/**
 * The subtab's "Fill in declaration" card: the taxpayer, the nature of the
 * activity (which fills in the rate) and the turnover, then the folded
 * "Calcul de l'impôt" breakdown and the Montant payé summary.
 */
const FillIbpPetitesDeclarationCard: React.FC<{ taxpayers: Business[]; actor: Actor; onClose: () => void }> = ({
  taxpayers,
  actor,
  onClose,
}) => {
  const [contribuable, setContribuable] = useState<Business | null>(null);
  /** "Année" — the year declared, as on the IPR card ('' until chosen). */
  const [annee, setAnnee] = useState('');
  /** 'Ventes' | 'Prestations de services'; '' until one is chosen. */
  const [natureActivite, setNatureActivite] = useState('');
  /** "Chiffre d'affaires", kept as typed so commas and dots stay as written. */
  const [chiffreAffaires, setChiffreAffaires] = useState('');
  const chiffreInvalide = chiffreAffaires.trim() !== '' && !Number.isFinite(parseFigure(chiffreAffaires));
  /** "Taux (b)", in percent — filled from the selected activity. */
  const [taux, setTaux] = useState('');
  /** CALCUL DE L'IMPÔT is folded until clicked. */
  const [calculOpen, setCalculOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // a = chiffre d'affaires, b = taux (%): c = a × b, d = c × 60 %, e = c × 40 %.
  const a = parseFigure(chiffreAffaires);
  const b = parseFigure(taux);
  const impotDu = Number.isFinite(a) && Number.isFinite(b) ? Math.round(a * b) / 100 : NaN;
  const quotite60 = Number.isFinite(impotDu) ? Math.round(impotDu * 60) / 100 : NaN;
  const quotite40 = Number.isFinite(impotDu) ? Math.round(impotDu * 40) / 100 : NaN;
  /** Montant payé = the sum of the two quotités (60 % + 40 %), to the cent. */
  const montantPaye =
    Number.isFinite(quotite60) && Number.isFinite(quotite40)
      ? Math.round((quotite60 + quotite40) * 100) / 100
      : NaN;

  /** Selecting an activity, in either dropdown, fills in its hardcoded rate. */
  const changeNature = (v: string) => {
    setNatureActivite(v);
    setTaux(TAUX_PAR_NATURE[v] ?? '');
  };

  const save = async () => {
    if (saving) return;
    if (!contribuable) return setFormError('Choisissez le contribuable.');
    if (!annee) return setFormError('Choisissez l’année.');
    if (!natureActivite) return setFormError('Choisissez la nature d’activités.');
    if (!Number.isFinite(a) || a < 0) return setFormError('Saisissez un chiffre d’affaires valide.');
    if (!Number.isFinite(montantPaye)) return setFormError('Le calcul de l’impôt est introuvable.');
    setFormError('');
    setSaving(true);
    try {
      await saveDgiIbpPetiteDeclaration(
        {
          contribuableId: contribuable.id,
          contribuableName: contribuable.businessName || '',
          contribuableNif: contribuable.nif || '',
          contribuableAdresse: [contribuable.physicalAddress, contribuable.quartier, contribuable.commune]
            .filter(Boolean)
            .join(', '),
          annee: Number(annee),
          natureActivite: natureActivite as DgiIbpPetitesNature,
          chiffreAffaires: a,
          taux: b,
          impotDu,
          quotite60,
          quotite40,
          montantPaye,
        },
        actor,
      );
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'L’enregistrement a échoué. Réessayez.');
      setSaving(false);
    }
  };

  // Not while saving: closing mid-save hid the outcome (a refusal, such as a
  // second declaration for the same taxpayer, was never shown).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy/60 backdrop-blur-xs"
      onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}
    >
      <div className="bg-surface rounded-[18px] border border-line shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="shrink-0 px-6 py-4.5 border-b border-line flex items-center justify-between gap-3 bg-surface">
          <div className="min-w-0">
            <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent font-sans">
              Impôt sur les bénéfices et profits — petites entreprises
            </span>
            <h2 className="font-display text-lg font-bold text-ink tracking-tight">Fill in declaration</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Fermer"
            className="p-1.5 rounded-[8px] text-muted hover:text-ink hover:bg-surface2 transition-premium cursor-pointer shrink-0 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body — the taxpayer, the activity nature (which fills in the rate),
            and the turnover. */}
        <div className="flex-1 min-h-0 scroll-y-smooth">
          <div className="p-6 space-y-5 min-w-0">
            <TaxpayerSearch
              id="dgi-ibp-petites-contribuable"
              label="Contribuable"
              hint="Nom, NIF ou commune"
              taxpayers={taxpayers}
              value={contribuable}
              onChange={setContribuable}
              showAllOnFocus
            />

            {/* Année — the year declared: one declaration per taxpayer and year. */}
            <div>
              <label htmlFor="dgi-ibp-petites-annee" className="block text-xs font-semibold text-ink mb-1">
                Année
              </label>
              <select
                id="dgi-ibp-petites-annee"
                value={annee}
                onChange={(e) => {
                  setAnnee(e.target.value);
                  setFormError('');
                }}
                className={`${inputClass} cursor-pointer`}
              >
                <option value="">— Sélectionner —</option>
                {ANNEES.map((a) => (
                  <option key={a} value={String(a)}>
                    {a}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="dgi-ibp-petites-nature" className="block text-xs font-semibold text-ink mb-1">
                Nature d’activités
              </label>
              <select
                id="dgi-ibp-petites-nature"
                value={natureActivite}
                onChange={(e) => changeNature(e.target.value)}
                className={`${inputClass} cursor-pointer`}
              >
                <option value="">— Sélectionner —</option>
                {NATURES_ACTIVITE.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>

            {/* Chiffre d'affaires — shown once a Nature d'activités is selected. */}
            {natureActivite !== '' && (
              <div>
                <label htmlFor="dgi-ibp-petites-chiffre-affaires" className="block text-xs font-semibold text-ink mb-1">
                  Chiffre d’affaires
                </label>
                <input
                  id="dgi-ibp-petites-chiffre-affaires"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={chiffreAffaires}
                  onChange={(e) => setChiffreAffaires(e.target.value)}
                  placeholder="0.00"
                  aria-invalid={chiffreInvalide}
                  className={`${inputClass} ${chiffreInvalide ? '!border-danger' : ''} tabular-nums`}
                />
                {chiffreInvalide && <p className="mt-1 text-[11px] text-danger">Montant invalide.</p>}
              </div>
            )}

            {/* CALCUL DE L'IMPÔT — a heading that folds/unfolds the breakdown.
                Nature is a two-activity dropdown that fills in Taux; Chiffre
                d'affaires echoes the field above; c, d and e are worked out. */}
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => setCalculOpen((o) => !o)}
                aria-expanded={calculOpen}
                aria-controls="dgi-ibp-petites-calcul"
                className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-[10px] border text-left text-xs font-semibold text-ink transition-premium cursor-pointer ${
                  calculOpen ? 'border-accent/40 bg-accent-soft/40' : 'border-line bg-surface2 hover:border-accent/40'
                }`}
              >
                <span>Calcul de l’impôt</span>
                <ChevronDown className={`w-4 h-4 text-muted shrink-0 transition-transform ${calculOpen ? 'rotate-180' : ''}`} />
              </button>

              {calculOpen && (
                <div id="dgi-ibp-petites-calcul" className="grid grid-cols-1 sm:grid-cols-2 gap-4 pl-4 border-l-2 border-accent/30">
                  {/* Nature d'activités — dropdown of the two activities; picking one
                      fills in its rate. */}
                  <div>
                    <label htmlFor="dgi-ibp-petites-calc-nature" className="block text-xs font-semibold text-ink mb-1">
                      Nature d’activités
                    </label>
                    <select
                      id="dgi-ibp-petites-calc-nature"
                      value={natureActivite}
                      onChange={(e) => changeNature(e.target.value)}
                      className={`${inputClass} cursor-pointer`}
                    >
                      <option value="">— Sélectionner —</option>
                      {NATURES_ACTIVITE.map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Chiffre d'affaires (a) — echo of the field above. */}
                  <div>
                    <label htmlFor="dgi-ibp-petites-calc-ca" className="block text-xs font-semibold text-ink mb-1">
                      Chiffre d’affaires (a)
                    </label>
                    <input
                      id="dgi-ibp-petites-calc-ca"
                      type="text"
                      readOnly
                      tabIndex={-1}
                      value={Number.isFinite(a) ? figureText(a) : ''}
                      placeholder="0"
                      className={`${inputClass} bg-surface2/60 cursor-default tabular-nums`}
                    />
                  </div>

                  {/* Taux (b) — filled from the selected activity, not editable. */}
                  <div>
                    <label htmlFor="dgi-ibp-petites-calc-taux" className="block text-xs font-semibold text-ink mb-1">
                      Taux (b)
                    </label>
                    <div className="relative">
                      <input
                        id="dgi-ibp-petites-calc-taux"
                        type="text"
                        readOnly
                        tabIndex={-1}
                        value={taux}
                        placeholder="0"
                        className={`${percentInputClass} bg-surface2/60 cursor-default`}
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted pointer-events-none">
                        %
                      </span>
                    </div>
                  </div>

                  {/* Impôt dû c = (a) × (b) */}
                  <div>
                    <label htmlFor="dgi-ibp-petites-calc-impot" className="block text-xs font-semibold text-ink mb-1">
                      Impôt dû c = (a) × (b)
                    </label>
                    <input
                      id="dgi-ibp-petites-calc-impot"
                      type="text"
                      readOnly
                      tabIndex={-1}
                      value={Number.isFinite(impotDu) ? figureText(impotDu) : ''}
                      placeholder="0"
                      className={`${inputClass} tabular-nums font-semibold bg-surface2/60 cursor-default`}
                    />
                  </div>

                  {/* Quotité de 60% à payer d = (c × 60%) */}
                  <div>
                    <label htmlFor="dgi-ibp-petites-calc-q60" className="block text-xs font-semibold text-ink mb-1">
                      Quotité de 60% à payer d = (c × 60%)
                    </label>
                    <input
                      id="dgi-ibp-petites-calc-q60"
                      type="text"
                      readOnly
                      tabIndex={-1}
                      value={Number.isFinite(quotite60) ? figureText(quotite60) : ''}
                      placeholder="0"
                      className={`${inputClass} tabular-nums font-semibold bg-surface2/60 cursor-default`}
                    />
                  </div>

                  {/* Quotité de 40% restant due e = (c × 40%) */}
                  <div>
                    <label htmlFor="dgi-ibp-petites-calc-q40" className="block text-xs font-semibold text-ink mb-1">
                      Quotité de 40% restant due e = (c × 40%)
                    </label>
                    <input
                      id="dgi-ibp-petites-calc-q40"
                      type="text"
                      readOnly
                      tabIndex={-1}
                      value={Number.isFinite(quotite40) ? figureText(quotite40) : ''}
                      placeholder="0"
                      className={`${inputClass} tabular-nums font-semibold bg-surface2/60 cursor-default`}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Montant payé — the sum of the calculation's two quotités. */}
            <div>
              <label htmlFor="dgi-ibp-petites-montant-paye" className="block text-xs font-semibold text-ink mb-1">
                Montant payé
              </label>
              <input
                id="dgi-ibp-petites-montant-paye"
                type="text"
                readOnly
                tabIndex={-1}
                value={Number.isFinite(montantPaye) ? figureText(montantPaye) : ''}
                placeholder="0"
                className={`${inputClass} tabular-nums font-semibold bg-surface2/60 cursor-default`}
              />
            </div>
          </div>
        </div>

        <div className="shrink-0 px-6 py-3.5 border-t border-line bg-surface2/40 flex items-center justify-end gap-3">
          {formError && <p className="mr-auto text-[11px] text-danger">{formError}</p>}
          <Button variant="ghost" size="md" onClick={onClose} disabled={saving}>
            Annuler
          </Button>
          <Button variant="primary" size="md" icon={<Save className="w-4 h-4" />} onClick={save} disabled={saving}>
            {saving ? 'Enregistrement…' : 'Enregistrer'}
          </Button>
        </div>
      </div>
    </div>
  );
};
