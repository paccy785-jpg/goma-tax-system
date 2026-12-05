import React, { useEffect, useState } from 'react';
import { ChevronDown, FilePen, FileText, Save, Search, X } from 'lucide-react';
import { Button, MetricStrip, Panel } from '../ui';
import { TaxpayerSearch } from '../transfer/TaxpayerSearch';
import { parseFigure } from '../../utils/parseFigure';
import { ANNEES } from '../../services/dgiCalculImpotService';
import {
  DGI_IBP_FIGURE_KEYS,
  saveDgiIbpDeclaration,
  subscribeToDgiIbpDeclarations,
  type DgiIbpDeclaration,
  type DgiIbpFigureKey,
} from '../../services/dgiIbpService';
import type { Business, UserRole } from '../../types';

type Actor = { uid: string; displayName: string; role: UserRole };

const inputClass =
  'w-full px-3.5 py-2 bg-surface2 border border-line rounded-[10px] text-xs text-ink focus:border-accent focus:outline-none transition-premium font-sans';

/** The figures of the "CALCUL DE L’IMPÔT" section, in the order given. */
export const IBP_FIGURES = [
  { key: 'chiffreAffaires', label: 'CHIFFRE D’AFFAIRES' },
  { key: 'resultatFiscal', label: 'RESULTAT FISCAL DEFINITIF' },
  { key: 'impotDu', label: 'IMPÔT DÛ' },
  { key: 'aDeduire', label: 'A DEDUIRE' },
  { key: 'soldeAPayer', label: 'SOLDE A PAYER' },
  { key: 'tropPercu', label: 'TROP PERCU' },
] as const;
/**
 * Opened by clicking RESULTAT FISCAL DEFINITIF (a heading, not a field), in
 * the order given.
 */
export const RESULTAT_DETAILS = [
  { key: 'beneficeImposable', label: 'BENEFICE IMPOSABLE' },
  { key: 'perteFiscale', label: 'PERTE FISCALE' },
] as const;
/**
 * Opened by clicking IMPÔT DÛ (a heading, not a field), in the order given.
 */
export const IMPOT_DU_DETAILS = [
  { key: 'impotDroitCommun', label: '30% x ligne (2.1) (Droit commun)' },
  { key: 'impotRegimeMinier', label: '30% x ligne (2.1) (Régime minier)' },
  { key: 'impotMinimum', label: '* 1/100 de la ligne (1) (impôt minimum)' },
  { key: 'impotAutres', label: 'Autres' },
] as const;
/**
 * Opened by clicking A DEDUIRE (a heading, not a field), in the order given.
 * SOUS-TOTAL is worked out: (a) + (b) + (c).
 */
export const A_DEDUIRE_DETAILS = [
  { key: 'acompte1', label: '1er ACOMPTE PAYE (a)' },
  { key: 'acompte2', label: '2ème ACOMPTE PAYE (b)' },
  { key: 'acompte3', label: '3ème ACOMPTE PAYE (c)' },
  { key: 'acomptesSousTotal', label: 'SOUS-TOTAL (a)+(b)+(c)' },
] as const;
/** The headings that open their own fields when clicked, and those fields. */
const OPENING_HEADINGS = {
  resultatFiscal: RESULTAT_DETAILS,
  impotDu: IMPOT_DU_DETAILS,
  aDeduire: A_DEDUIRE_DETAILS,
} as const;

/**
 * SOUS-TOTAL (a)+(b)+(c), to the cent. An empty acompte counts as 0; NaN
 * when one is malformed or all three are empty.
 */
export function sousTotalAcomptes(raws: string[]): number {
  if (raws.every((r) => r.trim() === '')) return NaN;
  let sum = 0;
  for (const r of raws) {
    if (r.trim() === '') continue;
    const n = parseFigure(r);
    if (!Number.isFinite(n)) return NaN;
    sum += n;
  }
  return Math.round(sum * 100) / 100;
}

/** A worked-out figure: whole numbers as is, others with two decimals (1 600 000,50). */
const figureText = (n: number) =>
  n.toLocaleString('fr-FR', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
type OpeningHeading = keyof typeof OPENING_HEADINGS;
type IbpFigureKey =
  | Exclude<(typeof IBP_FIGURES)[number]['key'], OpeningHeading>
  | (typeof RESULTAT_DETAILS)[number]['key']
  | (typeof IMPOT_DU_DETAILS)[number]['key']
  | Exclude<(typeof A_DEDUIRE_DETAILS)[number]['key'], 'acomptesSousTotal'>;

/**
 * The table's columns: every option of the "Fill in declaration" card, in its
 * order, each heading carrying the fields it opens (null when it is a figure).
 */
const IBP_TABLE_COLUMNS: {
  key: string;
  label: string;
  details: readonly { key: string; label: string }[] | null;
}[] = IBP_FIGURES.map((f) => ({
  key: f.key,
  label: f.label,
  details: f.key in OPENING_HEADINGS ? OPENING_HEADINGS[f.key as OpeningHeading] : null,
}));

/** Each column's width, in px: wide enough for its title to wrap in two lines. */
const IBP_COLUMN_WIDTHS: Record<string, number> = {
  contribuable: 200,
  chiffreAffaires: 150,
  beneficeImposable: 130,
  perteFiscale: 110,
  impotDroitCommun: 130,
  impotRegimeMinier: 130,
  impotMinimum: 130,
  impotAutres: 110,
  acompte1: 120,
  acompte2: 120,
  acompte3: 120,
  acomptesSousTotal: 150,
  soldeAPayer: 140,
  tropPercu: 120,
};

/** The width the whole table is laid out at, from the columns above. */
const IBP_TABLE_WIDTH =
  IBP_COLUMN_WIDTHS.contribuable +
  IBP_TABLE_COLUMNS.reduce(
    (w, c) =>
      w +
      (c.details
        ? c.details.reduce((n, d) => n + (IBP_COLUMN_WIDTHS[d.key] ?? 120), 0)
        : IBP_COLUMN_WIDTHS[c.key] ?? 120),
    0,
  );

/** Contribuable, then each option (a heading counts for the fields it opens). */
const IBP_TABLE_COLUMN_COUNT =
  1 + IBP_TABLE_COLUMNS.reduce((n, c) => n + (c.details ? c.details.length : 1), 0);

/** A header cell, with the column's rule drawn by `border-l`. */
const ibpTh =
  'px-3 py-2.5 text-center text-[10px] font-bold uppercase leading-[1.35] tracking-[0.05em] text-faint align-middle';
/** A heading of the card (RESULTAT FISCAL DEFINITIF, IMPÔT DÛ, A DEDUIRE). */
const ibpGroupTh =
  'px-3 py-2.5 text-center text-[11px] font-bold uppercase leading-[1.35] tracking-[0.05em] text-ink align-middle';

/**
 * The "IMPÔT SUR LES BENEFICES ET PROFITS A CHARGE DES GRANDES ET MOYENNES
 * ENTREPRISES" subtab of the DGI Declarations tab: its "Fill in declaration"
 * button, and its declarations — laid out horizontally like the other
 * declaration tables, with every option of that card as a column.
 */
export const DgiIbpView: React.FC<{ canModify: boolean; taxpayers: Business[]; actor: Actor }> = ({
  canModify,
  taxpayers,
  actor,
}) => {
  const [open, setOpen] = useState(false);
  /** Table search by taxpayer name. */
  const [nameQuery, setNameQuery] = useState('');
  /** Saved IBP declarations, newest first. */
  const [rows, setRows] = useState<DgiIbpDeclaration[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  useEffect(
    () =>
      subscribeToDgiIbpDeclarations(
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
  const nameWords = fold(nameQuery.trim()).split(/\s+/).filter(Boolean);
  const shownRows =
    nameWords.length === 0 ? rows : rows.filter((d) => nameWords.every((w) => fold(d.contribuableName || '').includes(w)));

  return (
    <div className="space-y-4">
      {/* Registered declarations — the IBP declarations saved from the card. */}
      <MetricStrip
        columns={1}
        className="!mt-0"
        items={[
          {
            label: 'Déclarations enregistrées',
            value: loading ? '…' : rows.length.toLocaleString('fr-FR'),
            trendType: 'muted',
            subline: 'Déclarations de l’impôt sur les bénéfices et profits enregistrées',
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
          Contribuable and every option of the "Fill in declaration" card
          across the top, one row per declaration. Fixed widths and a rule
          between each column keep the grid readable. */}
      {/* Titled with the tax's full official name, since its tile shows only
          the code — as on the other subtabs. */}
      <Panel
        title={<span className="text-[13px] tracking-[0.03em]">IMPÔT SUR LES BENEFICES ET PROFITS A CHARGE DES GRANDES ET MOYENNES ENTREPRISES</span>}
        padding="none"
      >
        {/* Search by taxpayer name — no text inside the field. */}
        <div className="px-6 py-4 border-b border-line">
          <label htmlFor="dgi-ibp-name-search" className="block text-xs font-semibold text-ink mb-1.5">
            Rechercher un contribuable
          </label>
          <div className="relative max-w-md">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-faint pointer-events-none" />
            <input
              id="dgi-ibp-name-search"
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
            style={{ minWidth: IBP_TABLE_WIDTH }}
          >
            <colgroup>
              <col style={{ width: IBP_COLUMN_WIDTHS.contribuable }} />
              {IBP_TABLE_COLUMNS.flatMap((c) =>
                c.details
                  ? c.details.map((d, i) => <col key={`${c.key}-${i}`} style={{ width: IBP_COLUMN_WIDTHS[d.key] }} />)
                  : [<col key={c.key} style={{ width: IBP_COLUMN_WIDTHS[c.key] }} />],
              )}
            </colgroup>
            {/* The column titles stay in French, as on the official form. A
                heading (RESULTAT FISCAL DEFINITIF, IMPÔT DÛ, A DEDUIRE) spans
                the fields it opens, in a second header row. */}
            <thead>
              <tr className="border-b border-line bg-surface2/50">
                <th scope="col" rowSpan={2} className={`${ibpGroupTh} text-left`}>
                  Contribuable
                </th>
                {IBP_TABLE_COLUMNS.map((c) =>
                  c.details ? (
                    <th
                      key={c.key}
                      scope="colgroup"
                      colSpan={c.details.length}
                      className={ibpGroupTh}
                    >
                      {c.label}
                    </th>
                  ) : (
                    <th key={c.key} scope="col" rowSpan={2} className={ibpGroupTh}>
                      {c.label}
                    </th>
                  ),
                )}
              </tr>
              <tr className="border-b border-line bg-surface2/50">
                {IBP_TABLE_COLUMNS.flatMap((c) =>
                  c.details
                    ? c.details.map((d, i) => (
                        <th key={`${c.key}-${i}`} scope="col" className={ibpTh}>
                          {d.label}
                        </th>
                      ))
                    : [],
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                <tr>
                  <td colSpan={IBP_TABLE_COLUMN_COUNT} className="px-4 py-10 text-center text-xs text-muted">
                    Chargement…
                  </td>
                </tr>
              ) : shownRows.length === 0 ? (
                <tr>
                  <td colSpan={IBP_TABLE_COLUMN_COUNT} className="px-4 py-10 text-center text-xs text-muted">
                    {loadError ||
                      (nameWords.length > 0
                        ? 'Aucun contribuable ne correspond à la recherche.'
                        : 'Aucune déclaration enregistrée.')}
                  </td>
                </tr>
              ) : (
                shownRows.map((d) => (
                  <tr key={d.id} className="hover:bg-surface2/30 transition-premium">
                    <td className="px-3 py-3 align-top text-xs text-ink">
                      <div className="font-semibold break-words">{d.contribuableName || '—'}</div>
                      <div className="text-[11px] text-muted mt-0.5">
                        <span>Année</span> <span className="tabular-nums" data-no-i18n>{d.annee}</span>
                      </div>
                    </td>
                    {IBP_TABLE_COLUMNS.flatMap((c) => (c.details ? c.details.map((x) => x.key) : [c.key])).map((k) => {
                      const n = d.figures?.[k as DgiIbpFigureKey];
                      return (
                        <td
                          key={k}
                          className={`px-3 py-3 align-top text-xs text-ink text-right tabular-nums whitespace-nowrap ${
                            k === 'soldeAPayer' ? 'font-bold' : ''
                          }`}
                        >
                          {typeof n === 'number' ? figureText(n) : '—'}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Panel>

      {open && <FillIbpDeclarationCard taxpayers={taxpayers} actor={actor} onClose={() => setOpen(false)} />}
    </div>
  );
};

/**
 * The subtab's "Fill in declaration" card, in the order given: the taxpayer,
 * then CALCUL DE L’IMPÔT — CHIFFRE D’AFFAIRES, RESULTAT FISCAL DEFINITIF,
 * IMPÔT DÛ.
 */
const FillIbpDeclarationCard: React.FC<{ taxpayers: Business[]; actor: Actor; onClose: () => void }> = ({
  taxpayers,
  actor,
  onClose,
}) => {
  const [contribuable, setContribuable] = useState<Business | null>(null);
  /** "Année" — the year declared: one IBP declaration per taxpayer and year. */
  const [annee, setAnnee] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  /** The figures, kept as typed so commas, dots and spaces stay as written. */
  const [figures, setFigures] = useState<Record<IbpFigureKey, string>>({
    chiffreAffaires: '',
    beneficeImposable: '',
    perteFiscale: '',
    impotDroitCommun: '',
    impotRegimeMinier: '',
    impotMinimum: '',
    impotAutres: '',
    acompte1: '',
    acompte2: '',
    acompte3: '',
    soldeAPayer: '',
    tropPercu: '',
  });
  /**
   * The headings whose fields are showing: RESULTAT FISCAL DEFINITIF opens
   * BENEFICE IMPOSABLE and PERTE FISCALE; IMPÔT DÛ opens its four lines. A
   * second click folds them; what was typed is kept.
   */
  const [opened, setOpened] = useState<Record<OpeningHeading, boolean>>({ resultatFiscal: false, impotDu: false, aDeduire: false });
  const sousTotal = sousTotalAcomptes([figures.acompte1, figures.acompte2, figures.acompte3]);

  /** One amount field of the card. */
  const figureField = (key: IbpFigureKey, label: string) => {
    const raw = figures[key];
    const invalid = raw.trim() !== '' && !Number.isFinite(parseFigure(raw));
    return (
      <div key={key}>
        <label htmlFor={`dgi-ibp-${key}`} className="block text-xs font-semibold text-ink mb-1">
          {label}
        </label>
        <input
          id={`dgi-ibp-${key}`}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={raw}
          onChange={(e) => setFigures((m) => ({ ...m, [key]: e.target.value }))}
          placeholder="0.00"
          aria-invalid={invalid}
          className={`${inputClass} ${invalid ? '!border-danger' : ''} tabular-nums`}
        />
        {invalid && <p className="mt-1 text-[11px] text-danger">Montant invalide.</p>}
      </div>
    );
  };

  const save = async () => {
    if (saving) return;
    if (!contribuable) return setFormError('Choisissez le contribuable.');
    if (!annee) return setFormError('Choisissez l’année.');
    const out = {} as Record<DgiIbpFigureKey, number | null>;
    for (const k of DGI_IBP_FIGURE_KEYS) {
      if (k === 'acomptesSousTotal') {
        out[k] = Number.isFinite(sousTotal) ? sousTotal : null;
        continue;
      }
      const raw = figures[k].trim();
      const n = parseFigure(raw);
      if (raw === '') out[k] = null;
      else if (!Number.isFinite(n) || n < 0) return setFormError('Corrigez les montants signalés en rouge.');
      else out[k] = n;
    }
    if (out.chiffreAffaires === null) return setFormError('Saisissez le chiffre d’affaires.');
    setFormError('');
    setSaving(true);
    try {
      await saveDgiIbpDeclaration(
        {
          contribuableId: contribuable.id,
          contribuableName: contribuable.businessName || '',
          contribuableNif: contribuable.nif || '',
          contribuableAdresse: [contribuable.physicalAddress, contribuable.quartier, contribuable.commune]
            .filter(Boolean)
            .join(', '),
          annee: Number(annee),
          figures: out,
        },
        actor,
      );
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'L’enregistrement a échoué. Réessayez.');
      setSaving(false);
    }
  };

  // Not while saving: closing mid-save would hide the outcome.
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
              Impôt sur les bénéfices et profits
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

        <div className="flex-1 min-h-0 scroll-y-smooth">
          <fieldset disabled={saving} className="p-6 space-y-5 min-w-0">
            <TaxpayerSearch
              id="dgi-ibp-contribuable"
              label="Contribuable"
              hint="Nom, NIF ou commune"
              taxpayers={taxpayers}
              value={contribuable}
              onChange={setContribuable}
              showAllOnFocus
            />

            {/* Année — the year declared: one IBP declaration per taxpayer and year. */}
            <div>
              <label htmlFor="dgi-ibp-annee" className="block text-xs font-semibold text-ink mb-1">
                Année
              </label>
              <select
                id="dgi-ibp-annee"
                value={annee}
                onChange={(e) => setAnnee(e.target.value)}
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

            {/* CALCUL DE L’IMPÔT */}
            <section className="rounded-[14px] border border-line p-4 space-y-4">
              <h3 className="text-[12px] font-bold uppercase tracking-[0.08em] text-ink">
                CALCUL DE L’IMPÔT
              </h3>
              {IBP_FIGURES.map((f) => {
                if (!(f.key in OPENING_HEADINGS)) return figureField(f.key as IbpFigureKey, f.label);
                const heading = f.key as OpeningHeading;
                const isOpen = opened[heading];
                const details = OPENING_HEADINGS[heading];
                return (
                  <div key={f.key} className="space-y-3">
                    {/* Nothing to type in the heading itself — a click opens its fields. */}
                    <button
                      type="button"
                      onClick={() => setOpened((o) => ({ ...o, [heading]: !o[heading] }))}
                      aria-expanded={isOpen}
                      aria-controls={`dgi-ibp-${heading}-details`}
                      className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-[10px] border text-left text-xs font-semibold text-ink transition-premium cursor-pointer ${
                        isOpen ? 'border-accent/40 bg-accent-soft/40' : 'border-line bg-surface2 hover:border-accent/40'
                      }`}
                    >
                      <span>{f.label}</span>
                      <ChevronDown className={`w-4 h-4 text-muted shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {isOpen && (
                      <div id={`dgi-ibp-${heading}-details`} className="grid grid-cols-1 sm:grid-cols-2 gap-4 pl-4 border-l-2 border-accent/30">
                        {details.map((d) =>
                          d.key === 'acomptesSousTotal' ? (
                            <div key={d.key}>
                              <label htmlFor="dgi-ibp-acomptesSousTotal" className="block text-xs font-semibold text-ink mb-1">
                                {d.label}
                              </label>
                              {/* Worked out from (a), (b) and (c); not typed. */}
                              <input
                                id="dgi-ibp-acomptesSousTotal"
                                type="text"
                                readOnly
                                tabIndex={-1}
                                value={Number.isFinite(sousTotal) ? figureText(sousTotal) : ''}
                                placeholder="0"
                                className={`${inputClass} tabular-nums font-semibold bg-surface2/60 cursor-default`}
                              />
                            </div>
                          ) : (
                            figureField(d.key, d.label)
                          ),
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
          </fieldset>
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
