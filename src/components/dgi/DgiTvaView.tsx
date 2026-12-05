import React, { useEffect, useState } from 'react';
import { FileText, Plus, Save, Search, X } from 'lucide-react';
import { Button, MetricStrip, Panel } from '../ui';
import { TaxpayerSearch } from '../transfer/TaxpayerSearch';
import { parseFigure } from '../../utils/parseFigure';
import { ANNEES, MOIS, moisLabel } from '../../services/dgiCalculImpotService';
import {
  saveDgiTvaDeclaration,
  subscribeToDgiTvaDeclarations,
  type DgiTvaDeclaration,
  type DgiTvaLigne,
} from '../../services/dgiTvaService';
import type { Business, UserRole } from '../../types';

type Actor = { uid: string; displayName: string; role: UserRole };

/** The columns of the TVA table: the taxpayer, then the form's figures. */
const TVA_HEADERS: { label: string; formula?: string; w: string; right?: boolean }[] = [
  { label: 'Contribuable', w: 'w-[18%]' },
  { label: 'OPERATIONS REALISEES', w: 'w-[24%]' },
  { label: 'Chiffre d’affaires réalisé du mois', w: 'w-[15%]', right: true },
  { label: 'Chiffre d’affaires', formula: '(a)', w: 'w-[15%]', right: true },
  { label: 'Taux TVA', formula: '(a1)', w: 'w-[11%]', right: true },
  { label: 'TVA collectée', formula: '(b) = a*a1', w: 'w-[17%]', right: true },
];

/**
 * The "OPERATIONS REALISEES" list, in the order of the form. Some wordings
 * appear twice, so each option is told apart by its position, not its text.
 */
export const OPERATIONS_REALISEES: string[] = [
  'Livraison de biens',
  'Prestation de services',
  'Livraisons de biens à soi-même',
  'Prestations de services à soi-même',
  'Opérations afférentes aux marchés publics à financement extérieur',
  'Importations effectuées par les entreprises minières en phase d’exploitation',
  'Livraisons de biens',
  'Prestation de services',
  'Livraisons de biens à soi-même',
  'Prestations de services à soi-même',
  'Opérations afférentes aux marchés publics à financement extérieur',
  'Importations effectuées par les entreprises minières en phase d’exploitation',
  'Livraisons de biens',
  'Prestation de services',
  'Opérations afférentes aux marchés publics à financement extérieur',
  'Importations effectuées par les entreprises minières en phase d’exploitation',
  'Exportations et opérations assimilées',
  'Opérations exonérées',
  'Opérations non imposables',
];

/** The "PRESTATIONS REÇUES DES PRESTATAIRES NON ETABLIS EN RDC" list. */
export const PRESTATIONS_NON_ETABLIS: string[] = ['Prestations reçues des prestataires non établis en RDC'];

/** The "DEDUCTIONS/Taxe sur" list, in the order of the form. */
export const DEDUCTIONS_TAXE_SUR: string[] = [
  'Immobilisations',
  'Marchandises',
  'Matières premières',
  'Autres biens et services',
  'Total TVA supportée',
  'Pourcentage de déduction',
  'Total TVA déductible du mois',
  'Report de crédit du mois précédent (déclaration précédente, ligne 34)',
  'Montant de la TVA déductible',
];

/** The "REGULATIONS" list, in the order given. */
export const REGULATIONS: string[] = [
  'Reversement de TVA',
  'Complément de déductions',
  'TVA retenue à la source par les entreprises minières',
  'Récupération de la TVA déductible sur marchés publics à financement extérieur',
];

/** The "CALCUL DE L’IMPÔT" list, in the order given. */
export const CALCUL_DE_L_IMPOT: string[] = [
  'TVA nette à verser',
  'Crédit de TVA',
  'Remboursement de crédit de TVA demandé (montant figurant sur la demande de remboursement)',
  'Credit de TVA reportable',
  'TVA sur marchés publics à financement extérieur',
  'TVA pour compte des tiers',
];

/** The TVA rate applied to the invoices of non-established providers: d = c × 16 %. */
export const TAUX_TVA_NON_ETABLIS = 16;

/** TVA collectée (d) = c × 16 %, to the cent. NaN when c is not a valid figure. */
export function tvaNonEtablisOf(montantFactures: number): number {
  return Number.isFinite(montantFactures) ? Math.round(montantFactures * TAUX_TVA_NON_ETABLIS) / 100 : NaN;
}

/**
 * Total (g) = e + f, to the cent. An empty figure counts as 0; NaN when either
 * figure is malformed or both are empty.
 */
export function totalDeductionOf(rawE: string, rawF: string): number {
  const e = rawE.trim() === '' ? 0 : parseFigure(rawE);
  const f = rawF.trim() === '' ? 0 : parseFigure(rawF);
  if (rawE.trim() === '' && rawF.trim() === '') return NaN;
  return Number.isFinite(e) && Number.isFinite(f) ? Math.round((e + f) * 100) / 100 : NaN;
}

/** A worked-out figure: whole numbers as is, others always with two decimals (1 600 000,50). */
const figure = (n: number) =>
  n.toLocaleString('fr-FR', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });

/** The TVA rate offered by default on the card, in percent (editable). */
export const TAUX_TVA_DEFAUT = '16';

/** TVA collectée (b) = a × a1 %, to the cent. NaN when a or a1 is not a valid figure. */
export function tvaCollecteeOf(chiffreAffaires: number, tauxTva: number): number {
  return Number.isFinite(chiffreAffaires) && Number.isFinite(tauxTva) ? Math.round(chiffreAffaires * tauxTva) / 100 : NaN;
}

/**
 * The lines of one section (DEDUCTIONS/Taxe sur, REGULATIONS, CALCUL DE
 * L'IMPÔT) as saved: every item whose e or f was typed, in the list's order.
 * null when a typed figure is malformed.
 */
function sectionLines(list: string[], figs: Record<string, { e: string; f: string }>): DgiTvaLigne[] | null {
  const out: DgiTvaLigne[] = [];
  for (const [key, v] of Object.entries(figs).sort((x, y) => Number(x[0]) - Number(y[0]))) {
    if (key === '' || (v.e.trim() === '' && v.f.trim() === '')) continue;
    const total = totalDeductionOf(v.e, v.f);
    if (!Number.isFinite(total)) return null;
    const e = v.e.trim() === '' ? null : parseFigure(v.e);
    const f = v.f.trim() === '' ? null : parseFigure(v.f);
    if ((e !== null && (!Number.isFinite(e) || e < 0)) || (f !== null && (!Number.isFinite(f) || f < 0))) return null;
    out.push({ index: Number(key), libelle: list[Number(key)], importation: e, local: f, total });
  }
  return out;
}

const inputClass =
  'w-full px-3.5 py-2 bg-surface2 border border-line rounded-[10px] text-xs text-ink focus:border-accent focus:outline-none transition-premium font-sans';

/**
 * The "TAXE SUR LA VALEUR AJOUTEE" subtab of the DGI Declarations tab:
 * the TVA table and its "Nouvelle déclaration" button.
 */
export const DgiTvaView: React.FC<{ canModify: boolean; taxpayers: Business[]; actor: Actor }> = ({
  canModify,
  taxpayers,
  actor,
}) => {
  const [open, setOpen] = useState(false);
  /** Table search by taxpayer name. */
  const [nameQuery, setNameQuery] = useState('');
  /** Saved TVA declarations, newest first. */
  const [rows, setRows] = useState<DgiTvaDeclaration[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  useEffect(
    () =>
      subscribeToDgiTvaDeclarations(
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
    <>
      {/* Registered declarations — the TVA declarations saved from the card. */}
      <MetricStrip
        columns={1}
        className="!mt-0"
        items={[
          {
            label: 'Déclarations enregistrées',
            value: loading ? '…' : rows.length.toLocaleString('fr-FR'),
            trendType: 'muted',
            subline: 'Déclarations de TVA enregistrées',
            icon: <FileText className="w-4 h-4 text-accent" />,
          },
        ]}
      />

      <Panel
        title={<span className="text-[13px] tracking-[0.03em]">DECLARATION DE LA TAXE SUR LA VALEUR AJOUTEE</span>}
        padding="none"
        actions={
          canModify ? (
            <Button variant="primary" size="md" icon={<Plus className="w-4 h-4" />} onClick={() => setOpen(true)}>
              Nouvelle déclaration
            </Button>
          ) : undefined
        }
      >
        {/* Search by taxpayer name — no text inside the field. */}
        <div className="px-6 py-4 border-b border-line">
          <label htmlFor="dgi-tva-name-search" className="block text-xs font-semibold text-ink mb-1.5">
            Rechercher un contribuable
          </label>
          <div className="relative max-w-md">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-faint pointer-events-none" />
            <input
              id="dgi-tva-name-search"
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
          <table className="premium-table premium-table--grid w-full min-w-[1000px] text-left border-collapse font-sans">
            {/* The column titles stay in French, as on the official form. */}
            <thead>
              <tr className="border-b border-line bg-surface2/50">
                {TVA_HEADERS.map((h) => (
                  <th
                    key={h.label}
                    scope="col"
                    className={`${h.w} px-4 py-3.5 text-[11px] font-bold uppercase tracking-[0.06em] text-faint align-bottom ${
                      h.right ? 'text-right' : 'text-left'
                    }`}
                  >
                    {h.label}
                    {/* The formula letters keep their lowercase, as on the form. */}
                    {h.formula && <span className="normal-case"> {h.formula}</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                <tr>
                  <td colSpan={TVA_HEADERS.length} className="px-4 py-10 text-center text-xs text-muted">
                    Chargement…
                  </td>
                </tr>
              ) : shownRows.length === 0 ? (
                <tr>
                  <td colSpan={TVA_HEADERS.length} className="px-4 py-10 text-center text-xs text-muted">
                    {loadError ||
                      (nameWords.length > 0
                        ? 'Aucun contribuable ne correspond à la recherche.'
                        : 'Aucune opération enregistrée.')}
                  </td>
                </tr>
              ) : (
                shownRows.map((d) => (
                  <tr key={d.id} className="hover:bg-surface2/30 transition-premium">
                    <td className="px-4 py-3 align-top text-xs text-ink">
                      <div className="font-semibold break-words">{d.contribuableName || '—'}</div>
                      <div className="text-[11px] text-muted mt-0.5">
                        {d.contribuableNif ? `NIF ${d.contribuableNif}` : '—'}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-ink break-words">{d.operation || '—'}</td>
                    {/* The month the turnover was realised in. */}
                    <td className="px-4 py-3 align-top text-xs text-ink text-right whitespace-nowrap">
                      {moisLabel(d.mois)} <span className="tabular-nums" data-no-i18n>{d.annee}</span>
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-ink text-right tabular-nums whitespace-nowrap">
                      {figure(d.chiffreAffaires)}
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-ink text-right tabular-nums whitespace-nowrap">
                      {figure(d.tauxTva)} %
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-ink text-right tabular-nums whitespace-nowrap font-bold">
                      {figure(d.tvaCollectee)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Panel>

      {open && <NouvelleDeclarationTvaCard taxpayers={taxpayers} actor={actor} onClose={() => setOpen(false)} />}
    </>
  );
};

/**
 * The "Nouvelle déclaration" card of the TVA subtab: the taxpayer search, the
 * "OPERATIONS REALISEES" dropdown and the "PRESTATIONS REÇUES DES
 * PRESTATAIRES NON ETABLIS EN RDC" dropdown.
 */
const NouvelleDeclarationTvaCard: React.FC<{ taxpayers: Business[]; actor: Actor; onClose: () => void }> = ({
  taxpayers,
  actor,
  onClose,
}) => {
  const [contribuable, setContribuable] = useState<Business | null>(null);
  /** "Mois" (1–12) and "Année" of the declaration — one per taxpayer and month. */
  const [mois, setMois] = useState('');
  const [annee, setAnnee] = useState('');
  /** The position of the chosen operation in OPERATIONS_REALISEES, as text ('' = none). */
  const [operation, setOperation] = useState('');
  /** Chiffre d'affaires (a) and Taux TVA (a1, %), kept as typed. */
  const [chiffreAffaires, setChiffreAffaires] = useState('');
  const [tauxTva, setTauxTva] = useState(TAUX_TVA_DEFAUT);
  const caA = parseFigure(chiffreAffaires);
  const tauxA1 = parseFigure(tauxTva);
  const caInvalide = chiffreAffaires.trim() !== '' && !Number.isFinite(caA);
  const tauxInvalide = tauxTva.trim() !== '' && (!Number.isFinite(tauxA1) || tauxA1 > 100);
  const tvaB = tvaCollecteeOf(caA, tauxA1);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  /** The position of the chosen item in PRESTATIONS_NON_ETABLIS, as text ('' = none). */
  const [prestationNonEtabli, setPrestationNonEtabli] = useState('');
  /** "Montant des factures (c)", kept as typed so commas and dots stay as written. */
  const [montantFactures, setMontantFactures] = useState('');
  /** The position of the chosen item in DEDUCTIONS_TAXE_SUR, as text ('' = none). */
  const [deduction, setDeduction] = useState('');
  /**
   * importation (e) and Local (f) of each DEDUCTIONS/Taxe sur item, kept as
   * typed. Each item keeps its own figures, so switching items and back brings
   * them back.
   */
  const [deductionFigures, setDeductionFigures] = useState<Record<string, { e: string; f: string }>>({});
  const dedFig = deductionFigures[deduction] ?? { e: '', f: '' };
  const setDedFig = (k: 'e' | 'f', v: string) =>
    setDeductionFigures((m) => ({ ...m, [deduction]: { ...(m[deduction] ?? { e: '', f: '' }), [k]: v } }));
  const eInvalide = dedFig.e.trim() !== '' && !Number.isFinite(parseFigure(dedFig.e));
  const fInvalide = dedFig.f.trim() !== '' && !Number.isFinite(parseFigure(dedFig.f));
  const totalG = totalDeductionOf(dedFig.e, dedFig.f);

  /** The position of the chosen item in REGULATIONS, as text ('' = none). */
  const [regulation, setRegulation] = useState('');
  /** Importation (e) and Local (f) of each REGULATIONS item, kept as typed, item by item. */
  const [regulationFigures, setRegulationFigures] = useState<Record<string, { e: string; f: string }>>({});
  const regFig = regulationFigures[regulation] ?? { e: '', f: '' };
  const setRegFig = (k: 'e' | 'f', v: string) =>
    setRegulationFigures((m) => ({ ...m, [regulation]: { ...(m[regulation] ?? { e: '', f: '' }), [k]: v } }));
  const regEInvalide = regFig.e.trim() !== '' && !Number.isFinite(parseFigure(regFig.e));
  const regFInvalide = regFig.f.trim() !== '' && !Number.isFinite(parseFigure(regFig.f));
  const regTotalG = totalDeductionOf(regFig.e, regFig.f);

  /** The position of the chosen item in CALCUL_DE_L_IMPOT, as text ('' = none). */
  const [calcul, setCalcul] = useState('');
  /** Importation (e) and Local (f) of each CALCUL DE L’IMPÔT item, kept as typed, item by item. */
  const [calculFigures, setCalculFigures] = useState<Record<string, { e: string; f: string }>>({});
  const calFig = calculFigures[calcul] ?? { e: '', f: '' };
  const setCalFig = (k: 'e' | 'f', v: string) =>
    setCalculFigures((m) => ({ ...m, [calcul]: { ...(m[calcul] ?? { e: '', f: '' }), [k]: v } }));
  const calEInvalide = calFig.e.trim() !== '' && !Number.isFinite(parseFigure(calFig.e));
  const calFInvalide = calFig.f.trim() !== '' && !Number.isFinite(parseFigure(calFig.f));
  const calTotalG = totalDeductionOf(calFig.e, calFig.f);
  const montantC = parseFigure(montantFactures);
  const montantInvalide = montantFactures.trim() !== '' && !Number.isFinite(montantC);
  const tvaD = tvaNonEtablisOf(montantC);

  const save = async () => {
    if (saving) return;
    if (!contribuable) return setFormError('Choisissez le contribuable.');
    if (!mois) return setFormError('Choisissez le mois.');
    if (!annee) return setFormError('Choisissez l’année.');
    if (operation === '') return setFormError('Choisissez l’opération réalisée.');
    if (!Number.isFinite(caA) || caA < 0) return setFormError('Saisissez un chiffre d’affaires (a) valide.');
    if (!Number.isFinite(tauxA1) || tauxA1 < 0 || tauxA1 > 100) {
      return setFormError('Saisissez un taux de TVA (a1) valide (0 à 100 %).');
    }
    const deductions = sectionLines(DEDUCTIONS_TAXE_SUR, deductionFigures);
    const regularisations = sectionLines(REGULATIONS, regulationFigures);
    const calculImpot = sectionLines(CALCUL_DE_L_IMPOT, calculFigures);
    if (!deductions || !regularisations || !calculImpot) return setFormError('Corrigez les montants signalés en rouge.');
    if (prestationNonEtabli !== '' && montantInvalide) return setFormError('Corrigez les montants signalés en rouge.');
    setFormError('');
    setSaving(true);
    try {
      await saveDgiTvaDeclaration(
        {
          contribuableId: contribuable.id,
          contribuableName: contribuable.businessName || '',
          contribuableNif: contribuable.nif || '',
          contribuableAdresse: [contribuable.physicalAddress, contribuable.quartier, contribuable.commune]
            .filter(Boolean)
            .join(', '),
          mois: Number(mois),
          annee: Number(annee),
          operationIndex: Number(operation),
          operation: OPERATIONS_REALISEES[Number(operation)],
          chiffreAffaires: caA,
          tauxTva: tauxA1,
          tvaCollectee: tvaB,
          prestationNonEtabli:
            prestationNonEtabli === ''
              ? null
              : {
                  libelle: PRESTATIONS_NON_ETABLIS[Number(prestationNonEtabli)],
                  montantFactures: Number.isFinite(montantC) ? montantC : null,
                  tvaCollectee: Number.isFinite(tvaD) ? tvaD : null,
                },
          deductions,
          regularisations,
          calculImpot,
          tvaNetteAVerser: null,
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
        {/* Header */}
        <div className="shrink-0 px-6 py-4.5 border-b border-line flex items-center justify-between gap-3 bg-surface">
          <div className="min-w-0">
            <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent font-sans">
              Taxe sur la valeur ajoutée
            </span>
            <h2 className="font-display text-lg font-bold text-ink tracking-tight">Nouvelle déclaration</h2>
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

        {/* Body — scrolls on its own between the fixed header and footer. */}
        <div className="flex-1 min-h-0 scroll-y-smooth">
          <fieldset disabled={saving} className="p-6 space-y-5 min-w-0">
            <TaxpayerSearch
              id="dgi-tva-contribuable"
              label="Contribuable"
              hint="Nom, NIF ou commune"
              taxpayers={taxpayers}
              value={contribuable}
              onChange={setContribuable}
              showAllOnFocus
            />
            {/* Mois and Année — one TVA declaration per taxpayer and month. */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="dgi-tva-mois" className="block text-xs font-semibold text-ink mb-1">
                  Mois
                </label>
                <select
                  id="dgi-tva-mois"
                  value={mois}
                  onChange={(e) => setMois(e.target.value)}
                  className={`${inputClass} cursor-pointer`}
                >
                  <option value="">— Sélectionner —</option>
                  {MOIS.map((m, i) => (
                    <option key={m} value={String(i + 1)}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="dgi-tva-annee" className="block text-xs font-semibold text-ink mb-1">
                  Année
                </label>
                <select
                  id="dgi-tva-annee"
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
            </div>
            <div>
              <label htmlFor="dgi-tva-operation" className="block text-xs font-semibold text-ink mb-1">
                OPERATIONS REALISEES
              </label>
              <select
                id="dgi-tva-operation"
                value={operation}
                onChange={(e) => setOperation(e.target.value)}
                className={`${inputClass} cursor-pointer`}
              >
                <option value="">— Sélectionner —</option>
                {OPERATIONS_REALISEES.map((op, i) => (
                  <option key={i} value={String(i)}>
                    {op}
                  </option>
                ))}
              </select>
            </div>

            {/* Chiffre d'affaires (a), Taux TVA (a1), TVA collectée (b) = a*a1 —
                the figures of the operation, as in the declarations table. */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="dgi-tva-ca" className="block text-xs font-semibold text-ink mb-1">
                  Chiffre d’affaires <span className="normal-case">(a)</span>
                </label>
                <input
                  id="dgi-tva-ca"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={chiffreAffaires}
                  onChange={(e) => setChiffreAffaires(e.target.value)}
                  placeholder="0.00"
                  aria-invalid={caInvalide}
                  className={`${inputClass} ${caInvalide ? '!border-danger' : ''} tabular-nums`}
                />
                {caInvalide && <p className="mt-1 text-[11px] text-danger">Montant invalide.</p>}
              </div>
              <div>
                <label htmlFor="dgi-tva-taux" className="block text-xs font-semibold text-ink mb-1">
                  Taux TVA <span className="normal-case">(a1)</span>
                </label>
                <div className="relative">
                  <input
                    id="dgi-tva-taux"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={tauxTva}
                    onChange={(e) => setTauxTva(e.target.value)}
                    aria-invalid={tauxInvalide}
                    className={`${inputClass} pr-9 ${tauxInvalide ? '!border-danger' : ''} tabular-nums`}
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted pointer-events-none">%</span>
                </div>
                {tauxInvalide && <p className="mt-1 text-[11px] text-danger">Taux invalide (0 à 100 %).</p>}
              </div>
              <div>
                <label htmlFor="dgi-tva-collectee-b" className="block text-xs font-semibold text-ink mb-1">
                  TVA collectée <span className="normal-case">(b) = a*a1</span>
                </label>
                {/* Worked out from (a) and (a1); not typed. */}
                <input
                  id="dgi-tva-collectee-b"
                  type="text"
                  readOnly
                  tabIndex={-1}
                  value={Number.isFinite(tvaB) ? figure(tvaB) : ''}
                  placeholder="0"
                  className={`${inputClass} tabular-nums font-semibold bg-surface2/60 cursor-default`}
                />
              </div>
            </div>
            <div>
              <label htmlFor="dgi-tva-prestation-non-etabli" className="block text-xs font-semibold text-ink mb-1">
                PRESTATIONS REÇUES DES PRESTATAIRES NON ETABLIS EN RDC
              </label>
              <select
                id="dgi-tva-prestation-non-etabli"
                value={prestationNonEtabli}
                onChange={(e) => setPrestationNonEtabli(e.target.value)}
                className={`${inputClass} cursor-pointer`}
              >
                <option value="">— Sélectionner —</option>
                {PRESTATIONS_NON_ETABLIS.map((p, i) => (
                  <option key={i} value={String(i)}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            {/* Shown once "Prestations reçues des prestataires non établis en RDC" is chosen. */}
            {prestationNonEtabli !== '' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="dgi-tva-montant-factures" className="block text-xs font-semibold text-ink mb-1">
                    Montant des factures (c)
                  </label>
                  <input
                    id="dgi-tva-montant-factures"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={montantFactures}
                    onChange={(e) => setMontantFactures(e.target.value)}
                    placeholder="0.00"
                    aria-invalid={montantInvalide}
                    className={`${inputClass} ${montantInvalide ? '!border-danger' : ''} tabular-nums`}
                  />
                  {montantInvalide && <p className="mt-1 text-[11px] text-danger">Montant invalide.</p>}
                </div>
                <div>
                  <label htmlFor="dgi-tva-collectee-d" className="block text-xs font-semibold text-ink mb-1">
                    TVA collectée (d) = c * 16%
                  </label>
                  {/* Worked out from (c); not typed. */}
                  <input
                    id="dgi-tva-collectee-d"
                    type="text"
                    readOnly
                    tabIndex={-1}
                    value={Number.isFinite(tvaD) ? figure(tvaD) : ''}
                    placeholder="0"
                    className={`${inputClass} tabular-nums font-semibold bg-surface2/60 cursor-default`}
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="dgi-tva-deduction" className="block text-xs font-semibold text-ink mb-1">
                DEDUCTIONS/Taxe sur
              </label>
              <select
                id="dgi-tva-deduction"
                value={deduction}
                onChange={(e) => setDeduction(e.target.value)}
                className={`${inputClass} cursor-pointer`}
              >
                <option value="">— Sélectionner —</option>
                {DEDUCTIONS_TAXE_SUR.map((d, i) => (
                  <option key={i} value={String(i)}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            {/* Shown once a DEDUCTIONS/Taxe sur item is chosen. */}
            {deduction !== '' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="dgi-tva-importation-e" className="block text-xs font-semibold text-ink mb-1">
                    importation (e)
                  </label>
                  <input
                    id="dgi-tva-importation-e"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={dedFig.e}
                    onChange={(ev) => setDedFig('e', ev.target.value)}
                    placeholder="0.00"
                    aria-invalid={eInvalide}
                    className={`${inputClass} ${eInvalide ? '!border-danger' : ''} tabular-nums`}
                  />
                  {eInvalide && <p className="mt-1 text-[11px] text-danger">Montant invalide.</p>}
                </div>
                <div>
                  <label htmlFor="dgi-tva-local-f" className="block text-xs font-semibold text-ink mb-1">
                    Local (f)
                  </label>
                  <input
                    id="dgi-tva-local-f"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={dedFig.f}
                    onChange={(ev) => setDedFig('f', ev.target.value)}
                    placeholder="0.00"
                    aria-invalid={fInvalide}
                    className={`${inputClass} ${fInvalide ? '!border-danger' : ''} tabular-nums`}
                  />
                  {fInvalide && <p className="mt-1 text-[11px] text-danger">Montant invalide.</p>}
                </div>
                <div>
                  <label htmlFor="dgi-tva-total-g" className="block text-xs font-semibold text-ink mb-1">
                    Total (g) = e+f
                  </label>
                  {/* Worked out from (e) and (f); not typed. */}
                  <input
                    id="dgi-tva-total-g"
                    type="text"
                    readOnly
                    tabIndex={-1}
                    value={Number.isFinite(totalG) ? figure(totalG) : ''}
                    placeholder="0"
                    className={`${inputClass} tabular-nums font-semibold bg-surface2/60 cursor-default`}
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="dgi-tva-regulation" className="block text-xs font-semibold text-ink mb-1">
                REGULATIONS
              </label>
              <select
                id="dgi-tva-regulation"
                value={regulation}
                onChange={(e) => setRegulation(e.target.value)}
                className={`${inputClass} cursor-pointer`}
              >
                <option value="">— Sélectionner —</option>
                {REGULATIONS.map((r, i) => (
                  <option key={i} value={String(i)}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            {/* Shown once a REGULATIONS item is chosen. */}
            {regulation !== '' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="dgi-tva-reg-importation-e" className="block text-xs font-semibold text-ink mb-1">
                    Importation (e)
                  </label>
                  <input
                    id="dgi-tva-reg-importation-e"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={regFig.e}
                    onChange={(ev) => setRegFig('e', ev.target.value)}
                    placeholder="0.00"
                    aria-invalid={regEInvalide}
                    className={`${inputClass} ${regEInvalide ? '!border-danger' : ''} tabular-nums`}
                  />
                  {regEInvalide && <p className="mt-1 text-[11px] text-danger">Montant invalide.</p>}
                </div>
                <div>
                  <label htmlFor="dgi-tva-reg-local-f" className="block text-xs font-semibold text-ink mb-1">
                    Local (f)
                  </label>
                  <input
                    id="dgi-tva-reg-local-f"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={regFig.f}
                    onChange={(ev) => setRegFig('f', ev.target.value)}
                    placeholder="0.00"
                    aria-invalid={regFInvalide}
                    className={`${inputClass} ${regFInvalide ? '!border-danger' : ''} tabular-nums`}
                  />
                  {regFInvalide && <p className="mt-1 text-[11px] text-danger">Montant invalide.</p>}
                </div>
                <div>
                  <label htmlFor="dgi-tva-reg-total-g" className="block text-xs font-semibold text-ink mb-1">
                    Total (g) = e+f
                  </label>
                  {/* Worked out from (e) and (f); not typed. */}
                  <input
                    id="dgi-tva-reg-total-g"
                    type="text"
                    readOnly
                    tabIndex={-1}
                    value={Number.isFinite(regTotalG) ? figure(regTotalG) : ''}
                    placeholder="0"
                    className={`${inputClass} tabular-nums font-semibold bg-surface2/60 cursor-default`}
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="dgi-tva-calcul" className="block text-xs font-semibold text-ink mb-1">
                CALCUL DE L’IMPÔT
              </label>
              <select
                id="dgi-tva-calcul"
                value={calcul}
                onChange={(e) => setCalcul(e.target.value)}
                className={`${inputClass} cursor-pointer`}
              >
                <option value="">— Sélectionner —</option>
                {CALCUL_DE_L_IMPOT.map((c, i) => (
                  <option key={i} value={String(i)}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            {/* Shown once a CALCUL DE L’IMPÔT item is chosen. */}
            {calcul !== '' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="dgi-tva-cal-importation-e" className="block text-xs font-semibold text-ink mb-1">
                    Importation (e)
                  </label>
                  <input
                    id="dgi-tva-cal-importation-e"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={calFig.e}
                    onChange={(ev) => setCalFig('e', ev.target.value)}
                    placeholder="0.00"
                    aria-invalid={calEInvalide}
                    className={`${inputClass} ${calEInvalide ? '!border-danger' : ''} tabular-nums`}
                  />
                  {calEInvalide && <p className="mt-1 text-[11px] text-danger">Montant invalide.</p>}
                </div>
                <div>
                  <label htmlFor="dgi-tva-cal-local-f" className="block text-xs font-semibold text-ink mb-1">
                    Local (f)
                  </label>
                  <input
                    id="dgi-tva-cal-local-f"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={calFig.f}
                    onChange={(ev) => setCalFig('f', ev.target.value)}
                    placeholder="0.00"
                    aria-invalid={calFInvalide}
                    className={`${inputClass} ${calFInvalide ? '!border-danger' : ''} tabular-nums`}
                  />
                  {calFInvalide && <p className="mt-1 text-[11px] text-danger">Montant invalide.</p>}
                </div>
                <div>
                  <label htmlFor="dgi-tva-cal-total-g" className="block text-xs font-semibold text-ink mb-1">
                    Total (g) = e+f
                  </label>
                  {/* Worked out from (e) and (f); not typed. */}
                  <input
                    id="dgi-tva-cal-total-g"
                    type="text"
                    readOnly
                    tabIndex={-1}
                    value={Number.isFinite(calTotalG) ? figure(calTotalG) : ''}
                    placeholder="0"
                    className={`${inputClass} tabular-nums font-semibold bg-surface2/60 cursor-default`}
                  />
                </div>
              </div>
            )}
          </fieldset>
        </div>

        {/* Footer */}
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
