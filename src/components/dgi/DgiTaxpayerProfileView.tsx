import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Banknote, Coins, FileText, Landmark, Percent, Printer, ShoppingBag, Store } from 'lucide-react';
import { Button, PageHeader } from '../ui';
import { TaxpayerSearch } from '../transfer/TaxpayerSearch';
import { subscribeToBusinesses } from '../../services/dbService';
import { moisLabel, subscribeToDgiCalculsImpot, type DgiCalculImpot } from '../../services/dgiCalculImpotService';
import { impotTotalDuOf, subscribeToDgiDeclarations, type DgiDeclaration } from '../../services/dgiDeclarationService';
import { formatMontant } from './DgiCalculImpotView';
import {
  CALCUL_DE_L_IMPOT,
  DEDUCTIONS_TAXE_SUR,
  OPERATIONS_REALISEES,
  PRESTATIONS_NON_ETABLIS,
  REGULATIONS,
} from './DgiTvaView';
import { A_DEDUIRE_DETAILS, IBP_FIGURES, IMPOT_DU_DETAILS, RESULTAT_DETAILS } from './DgiIbpView';
import { DGI_IBP_MODES_PAIEMENT } from '../../services/dgiIbpService';
import { TAUX_PAR_NATURE } from './DgiIbpPetitesView';
import {
  DGI_IBP_PETITES_NATURES,
  subscribeToDgiIbpPetitesDeclarations,
  type DgiIbpPetiteDeclaration,
} from '../../services/dgiIbpPetitesService';
import { DGI_MODES_PAIEMENT } from '../../services/dgiDeclarationService';
import {
  subscribeToDgiTvaDeclarations,
  subscribeToDgiTvaPaiements,
  type DgiTvaDeclaration,
  type DgiTvaLigne,
  type DgiTvaPaiement,
} from '../../services/dgiTvaService';
import {
  subscribeToDgiIbpDeclarations,
  subscribeToDgiIbpPaiements,
  type DgiIbpDeclaration,
  type DgiIbpPaiement,
} from '../../services/dgiIbpService';
import {
  subscribeToDgiAcompteDeclarations,
  subscribeToDgiAcomptePaiements,
  type DgiAcompteDeclaration,
  type DgiAcomptePaiement,
} from '../../services/dgiAcompteService';
import {
  subscribeToDgiSoldeIbpPetitesDeclarations,
  subscribeToDgiSoldeIbpPetitesPaiements,
  type DgiSoldeIbpPetitesDeclaration,
  type DgiSoldeIbpPetitesPaiement,
} from '../../services/dgiSoldeIbpPetitesService';
import {
  subscribeToDgiIbpMicroDeclarations,
  subscribeToDgiIbpMicroPaiements,
  type DgiIbpMicroDeclaration,
  type DgiIbpMicroPaiement,
} from '../../services/dgiIbpMicroService';
import { fcText, figureText, tvaPeriodeLabel } from './DgiTvaIbpPaymentCards';
import { printOnePage } from '../../utils/printOnePage';
import { DepartementFinancesSeal } from '../DepartementFinancesSeal';
import { paymentsForCalcul } from '../../utils/dgiRecords';
import type { Business } from '../../types';

/** The full title of the document: the compact "IPR" button's tooltip. */
const DOC_TITLE = 'IMPÔTS PROFESSIONNEL ET EXCEPTIONNEL SUR LES RÉMUNÉRATIONS';

/** The title printed on the document itself. */
const DOC_HEADING = 'DECLARATION MENSUELLE DES IMPÔTS PROFESSIONNEL ET EXCEPTIONNEL SUR LES RÉMUNÉRATIONS';

/** The title of the blank TVA declaration, as printed on the document. */
const TVA_DOC_HEADING = 'DECLARATION DE LA TAXE SUR LA VALEUR AJOUTEE';

/** The full title of the IBP declaration: the compact "IBP" button's tooltip. */
const IBP_DOC_TITLE = 'IMPÔT SUR LES BENEFICES ET PROFITS A CHARGE DES GRANDES ET MOYENNES ENTREPRISES';

/** The title of the blank IBP declaration, as printed on the document. */
const IBP_DOC_HEADING =
  'DECLARATION DE L’IMPÔT SUR LES BENEFICES ET PROFITS A CHARGE DES GRANDES ET MOYENNES ENTREPRISES';

/** The title of the IBP-PE declaration: its button's tooltip and the document's heading. */
const IBP_PE_DOC_TITLE = 'DECLARATION DE IBP A CHARGE DES PETITES ENTREPRISES';

/** The full title of the ACOMPTE bordereau: the compact "ACOMPTE" button's tooltip. */
const ACOMPTE_DOC_TITLE = 'BORDEREAU DE VERSEMENT D’ACOMPTE PROVISIONNEL';

/** The full title of the SOLDE IBP-PE bordereau: the compact "SOLDE IBP-PE" button's tooltip. */
const SOLDE_PE_DOC_TITLE = 'BORDEREAU DE VERSEMENT DU SOLDE DE IBP A CHARGE DES PETITES ENTREPRISES';

/**
 * The full title of the IBP-MICRO declaration: the compact "IBP-MICRO"
 * button's tooltip and the document's heading.
 */
const MICRO_DOC_TITLE = 'DECLARATION DE L’IMPOT FORFAITAIRE A CHARGE DES MICRO ESES EN MATIERE D’IBP';

/** The documents of this tab, each filled for the taxpayer searched. */
type DocKind = 'iper' | 'tva' | 'ibp' | 'ibpPe' | 'acompte' | 'soldePe' | 'micro';

/** The PDF's title, before the taxpayer's name. */
const DOC_PRINT_TITLES: Record<DocKind, string> = {
  iper: 'IPER',
  tva: 'TVA',
  ibp: 'IBP',
  ibpPe: 'IBP-PE',
  acompte: 'ACOMPTE',
  soldePe: 'SOLDE IBP-PE',
  micro: 'IBP-MICRO',
};

/** Width the document is laid out at, on screen and in the PDF. */
const LAYOUT_W = 860;

/** yyyy-mm-dd → dd/mm/yyyy, without going through a time zone. */
const frDay = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.split('-').reverse().join('/') : d || '—');

/** "—" for an empty value. */
const v = (x?: string | number | null) => (x === undefined || x === null || String(x).trim() === '' ? '—' : String(x));

/**
 * The Tax Payer Profile tab of the DGI portal: a search of the registered
 * taxpayers (the field carries no placeholder or hint text), the "Imprimer le
 * PDF" button, and one compact button per declaration — its short code, its
 * full title on hover. Every document is filled for the taxpayer searched,
 * from the records the app already holds — nothing is written by hand:
 *   IPR    — the Calcul d'impôt (Declarations tab) and its payment (Accountant);
 *   TVA    — the TVA declaration of a month and its payment;
 *   IBP    — the IBP declaration (grandes et moyennes entreprises) of a year
 *            and its payment;
 *   IBP-PE — the IBP-PE declaration (petites entreprises) of a year;
 *   ACOMPTE — the bordereau de versement d’acompte provisionnel: the header
 *            and title so far, its body to come;
 *   SOLDE IBP-PE — the bordereau de versement du solde de l’IBP (petites
 *            entreprises);
 *   IBP-MICRO — the déclaration de l’impôt forfaitaire à charge des micro
 *            entreprises en matière d’IBP: the header and title so far, its
 *            body to come.
 * Each opens on the taxpayer's latest declaration of that tax; a "Déclaration"
 * picker chooses another period. Section I (Identification du redevable),
 * Service and Numéro de dépôt come from the taxpayer's enrolment.
 */
export const DgiTaxpayerProfileView: React.FC = () => {
  const [taxpayers, setTaxpayers] = useState<Business[]>([]);
  const [calculs, setCalculs] = useState<DgiCalculImpot[]>([]);
  const [comptable, setComptable] = useState<DgiDeclaration[]>([]);
  const [tvaDecls, setTvaDecls] = useState<DgiTvaDeclaration[]>([]);
  const [tvaPaiements, setTvaPaiements] = useState<DgiTvaPaiement[]>([]);
  const [ibpDecls, setIbpDecls] = useState<DgiIbpDeclaration[]>([]);
  const [ibpPaiements, setIbpPaiements] = useState<DgiIbpPaiement[]>([]);
  const [ibpPeDecls, setIbpPeDecls] = useState<DgiIbpPetiteDeclaration[]>([]);
  const [acompteDecls, setAcompteDecls] = useState<DgiAcompteDeclaration[]>([]);
  const [acomptePaiements, setAcomptePaiements] = useState<DgiAcomptePaiement[]>([]);
  const [soldePeDecls, setSoldePeDecls] = useState<DgiSoldeIbpPetitesDeclaration[]>([]);
  const [soldePePaiements, setSoldePePaiements] = useState<DgiSoldeIbpPetitesPaiement[]>([]);
  const [microDecls, setMicroDecls] = useState<DgiIbpMicroDeclaration[]>([]);
  const [microPaiements, setMicroPaiements] = useState<DgiIbpMicroPaiement[]>([]);
  const [selected, setSelected] = useState<Business | null>(null);
  /** The document on screen — each filled for the taxpayer chosen — or none. */
  const [doc, setDoc] = useState<DocKind | null>(null);
  /** The declaration chosen in each document ('' = the most recent). */
  const [chosen, setChosen] = useState<Record<DocKind, string>>({ iper: '', tva: '', ibp: '', ibpPe: '', acompte: '', soldePe: '', micro: '' });
  const [searchError, setSearchError] = useState('');
  const [printPending, setPrintPending] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);

  // Live: the registered taxpayers, and every declaration and payment the
  // documents are filled from (one shared listener per collection).
  useEffect(() => subscribeToBusinesses((b) => setTaxpayers(b || [])), []);
  useEffect(() => subscribeToDgiCalculsImpot(setCalculs), []);
  useEffect(() => subscribeToDgiDeclarations(setComptable), []);
  useEffect(() => subscribeToDgiTvaDeclarations(setTvaDecls), []);
  useEffect(() => subscribeToDgiTvaPaiements(setTvaPaiements), []);
  useEffect(() => subscribeToDgiIbpDeclarations(setIbpDecls), []);
  useEffect(() => subscribeToDgiIbpPaiements(setIbpPaiements), []);
  useEffect(() => subscribeToDgiIbpPetitesDeclarations(setIbpPeDecls), []);
  useEffect(() => subscribeToDgiAcompteDeclarations(setAcompteDecls), []);
  useEffect(() => subscribeToDgiAcomptePaiements(setAcomptePaiements), []);
  useEffect(() => subscribeToDgiSoldeIbpPetitesDeclarations(setSoldePeDecls), []);
  useEffect(() => subscribeToDgiSoldeIbpPetitesPaiements(setSoldePePaiements), []);
  useEffect(() => subscribeToDgiIbpMicroDeclarations(setMicroDecls), []);
  useEffect(() => subscribeToDgiIbpMicroPaiements(setMicroPaiements), []);

  // The taxpayer's own records, newest first (every list arrives newest first).
  const mine = <T extends { contribuableId: string }>(rows: T[]) =>
    selected ? rows.filter((r) => r.contribuableId === selected.id) : [];
  const mesCalculs = useMemo(() => mine(calculs), [calculs, selected]);
  const mesComptables = useMemo(() => mine(comptable), [comptable, selected]);
  const mesTva = useMemo(() => mine(tvaDecls), [tvaDecls, selected]);
  const mesIbp = useMemo(() => mine(ibpDecls), [ibpDecls, selected]);
  const mesIbpPe = useMemo(() => mine(ibpPeDecls), [ibpPeDecls, selected]);
  const mesSoldePe = useMemo(() => mine(soldePeDecls), [soldePeDecls, selected]);
  const mesMicro = useMemo(() => mine(microDecls), [microDecls, selected]);
  const mesAcompte = useMemo(
    () => (selected ? acompteDecls.filter((r) => r.contribuableId === selected.id) : []),
    [acompteDecls, selected],
  );

  // The declaration shown in each document: the one chosen, else the most recent.
  const pick = <T extends { id: string }>(rows: T[], kind: DocKind) =>
    rows.find((r) => r.id === chosen[kind]) || rows[0] || null;
  const calcul = pick(mesCalculs, 'iper');
  const tva = pick(mesTva, 'tva');
  const ibp = pick(mesIbp, 'ibp');
  const ibpPe = pick(mesIbpPe, 'ibpPe');
  const soldePe = pick(mesSoldePe, 'soldePe');
  const acompte = pick(mesAcompte, 'acompte');
  const micro = pick(mesMicro, 'micro');
  /** The accountant's payment of the bordereau shown (Accountant tab → "Fill in declaration"). */
  const soldePePaiement = soldePe ? soldePePaiements.find((p) => p.declarationId === soldePe.id) || null : null;
  /** The accountant's payment of the ACOMPTE bordereau shown — its récépissé. */
  const acomptePaiement = acompte ? acomptePaiements.find((p) => p.declarationId === acompte.id) || null : null;
  /** The accountant's payment of the IBP-MICRO declaration shown — its quittance. */
  const microPaiement = micro ? microPaiements.find((p) => p.declarationId === micro.id) || null : null;
  // The payment of that declaration (the Accountant tab) — of that declaration
  // only, so a document never carries another period's payment.
  const tvaPaiement = tva ? tvaPaiements.find((p) => p.declarationId === tva.id) || null : null;
  const ibpPaiement = ibp ? ibpPaiements.find((p) => p.declarationId === ibp.id) || null : null;

  /** The periods offered by the "Déclaration" picker of the document on screen. */
  const periods: { id: string; label: string }[] =
    doc === 'iper'
      ? mesCalculs.map((c) => ({ id: c.id, label: `${moisLabel(c.salairesMois)} ${c.annee}` }))
      : doc === 'tva'
        ? mesTva.map((d) => ({ id: d.id, label: tvaPeriodeLabel(d.periode) }))
        : doc === 'ibp'
          ? mesIbp.map((d) => ({ id: d.id, label: `Année ${d.annee}` }))
          : doc === 'ibpPe'
            ? mesIbpPe.map((d) => ({ id: d.id, label: d.annee ? `Année ${d.annee}` : `Déclaration du ${frDay(d.createdAt?.slice(0, 10))}` }))
            : doc === 'soldePe'
              ? mesSoldePe.map((d) => ({ id: d.id, label: `Solde dû ${fcText(d.soldeDu)}` }))
              : doc === 'acompte'
                ? mesAcompte.map((d) => ({ id: d.id, label: `Déclaration du ${frDay(d.createdAt?.slice(0, 10))}` }))
                : doc === 'micro'
                  ? mesMicro.map((d) => ({ id: d.id, label: `Déclaration du ${frDay(d.createdAt?.slice(0, 10))}` }))
                  : [];
  const shownId =
    doc === 'iper'
      ? calcul?.id
      : doc === 'tva'
        ? tva?.id
        : doc === 'ibp'
          ? ibp?.id
          : doc === 'ibpPe'
            ? ibpPe?.id
            : doc === 'acompte'
              ? acompte?.id
              : doc === 'micro'
                ? micro?.id
                : soldePe?.id;

  const choose = (b: Business | null) => {
    setSelected(b);
    setChosen({ iper: '', tva: '', ibp: '', ibpPe: '', acompte: '', soldePe: '', micro: '' });
    setSearchError('');
    // Every document belongs to a taxpayer: close it when none is chosen.
    if (!b) setDoc(null);
  };

  // Each button opens its document for the taxpayer searched.
  const openDoc = (kind: DocKind) => {
    if (!selected) {
      setSearchError('Choisissez un contribuable.');
      return;
    }
    setDoc(kind);
  };

  // Print once the document is on screen (it may have just been opened): the
  // document displayed, else the IPR declaration.
  const print = () => {
    if (!selected) {
      setSearchError('Choisissez un contribuable.');
      return;
    }
    setDoc(doc ?? 'iper');
    setPrintPending(true);
  };
  useEffect(() => {
    if (!printPending || !doc) return;
    const sheet = sheetRef.current;
    if (!sheet) return;
    setPrintPending(false);
    const name = (selected?.businessName || 'Contribuable').trim();
    printOnePage(sheet, { layoutWidth: LAYOUT_W, title: `${DOC_PRINT_TITLES[doc]} — ${name}` });
  }, [printPending, doc, selected]);

  /** One compact button per declaration: its code, its full title on hover. */
  const docButton = (kind: DocKind, code: string, title: string, icon: React.ReactNode, idle: 'ghost' | 'navy') => (
    <Button
      variant={doc === kind ? 'primary' : idle}
      size="sm"
      icon={icon}
      onClick={() => openDoc(kind)}
      aria-pressed={doc === kind}
      title={title}
      aria-label={title}
    >
      <span data-no-i18n className="font-bold tracking-[0.08em]">
        {code}
      </span>
    </Button>
  );

  return (
    <div className="space-y-8 font-sans">
      <PageHeader title="Tax Payer Profile" />

      {/* The look of a Panel, without its overflow clipping: the search's list
          of taxpayers opens below the field and must show in full, over the
          page, instead of being cut off at the card's bottom edge. */}
      <section className="@container relative z-20 bg-surface border border-line rounded-[18px] shadow-[0_10px_30px_oklch(20%_0.03_260/0.07)] p-6">
        {/* One line — the search, then the buttons — where the card is wide
            enough for all of them beside a usable search field; otherwise the
            search across the card and the buttons on the line below. */}
        <div className="flex flex-col @min-[1250px]:flex-row @min-[1250px]:items-start gap-3">
          <div className="flex-1 min-w-0">
            <TaxpayerSearch
              id="dgi-profile-search"
              label="Rechercher un contribuable"
              hint=""
              taxpayers={taxpayers}
              value={selected}
              onChange={choose}
              error={searchError || undefined}
              showAllOnFocus
            />
          </div>
          {/* Level with the search field: below its label. Compact buttons —
              the short tax code in each, its full title on hover and for screen
              readers — so more declarations fit in the row. */}
          <div className="flex flex-wrap items-center gap-2 @min-[1250px]:shrink-0 @min-[1250px]:pt-[25px]">
            <Button variant="ghost" size="sm" icon={<Printer className="w-4 h-4" />} onClick={print}>
              Imprimer le PDF
            </Button>
            {docButton('tva', 'TVA', 'TAXE SUR LA VALEUR AJOUTEE', <Percent className="w-4 h-4" />, 'ghost')}
            {docButton('ibp', 'IBP', IBP_DOC_TITLE, <Landmark className="w-4 h-4" />, 'ghost')}
            {docButton('ibpPe', 'IBP-PE', IBP_PE_DOC_TITLE, <Store className="w-4 h-4" />, 'ghost')}
            {docButton('acompte', 'ACOMPTE', ACOMPTE_DOC_TITLE, <Banknote className="w-4 h-4" />, 'ghost')}
            {docButton('soldePe', 'SOLDE IBP-PE', SOLDE_PE_DOC_TITLE, <Coins className="w-4 h-4" />, 'ghost')}
            {docButton('micro', 'IBP-MICRO', MICRO_DOC_TITLE, <ShoppingBag className="w-4 h-4" />, 'ghost')}
            {docButton('iper', 'IPR', DOC_TITLE, <FileText className="w-4 h-4" />, 'navy')}
          </div>
        </div>
      </section>

      {doc && selected && (
        <div className="space-y-3">
          {/* Several declarations of this tax: choose the period printed. */}
          {periods.length > 1 && (
            <div className="flex items-center gap-2.5">
              <label htmlFor="dgi-profile-calcul" className="text-xs font-semibold text-ink">
                Déclaration
              </label>
              <select
                id="dgi-profile-calcul"
                value={shownId || ''}
                onChange={(e) => setChosen((c) => ({ ...c, [doc]: e.target.value }))}
                className="px-3 py-1.5 bg-surface2 border border-line rounded-[10px] text-xs text-ink focus:border-accent focus:outline-none cursor-pointer"
              >
                {periods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="overflow-x-auto scroll-x-visible">
            {doc === 'iper' && (
              <IperSheet
                ref={sheetRef}
                taxpayer={selected}
                calcul={calcul}
                comptables={calcul ? paymentsForCalcul(calcul, mesCalculs, mesComptables) : mesComptables.filter((d) => !d.calculId)}
              />
            )}
            {doc === 'tva' && <TvaSheet ref={sheetRef} taxpayer={selected} declaration={tva} paiement={tvaPaiement} />}
            {doc === 'ibp' && <IbpSheet ref={sheetRef} taxpayer={selected} declaration={ibp} paiement={ibpPaiement} />}
            {doc === 'ibpPe' && <IbpPeSheet ref={sheetRef} taxpayer={selected} declaration={ibpPe} />}
            {doc === 'acompte' && <AcompteSheet ref={sheetRef} taxpayer={selected} declaration={acompte} paiement={acomptePaiement} />}
            {doc === 'soldePe' && (
              <SoldePeSheet ref={sheetRef} taxpayer={selected} declaration={soldePe} paiement={soldePePaiement} />
            )}
            {doc === 'micro' && <MicroSheet ref={sheetRef} taxpayer={selected} declaration={micro} paiement={microPaiement} />}
          </div>
        </div>
      )}
    </div>
  );
};

/* ------------------------------------------------------------------------ */
/* The document                                                              */
/* ------------------------------------------------------------------------ */

const th = 'border border-ink/70 px-2 py-1.5 text-[10px] font-bold uppercase tracking-[0.04em] text-ink bg-surface2 text-left align-bottom';
const td = 'border border-ink/70 px-2 py-1.5 text-[11px] text-ink align-top';

/** "LABEL : value" on one line, above the identification table. */
const Pair: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="flex items-baseline gap-1.5">
    <span className="text-[10px] font-bold uppercase tracking-[0.04em] text-ink whitespace-nowrap">{label} :</span>
    <span className="text-[11px] text-ink tabular-nums">{value}</span>
  </div>
);

const SectionTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h3 className="mt-5 mb-1.5 text-[12px] font-bold uppercase tracking-[0.06em] text-ink">{children}</h3>
);

/**
 * "IMPÔTS PROFESSIONNEL ET EXCEPTIONNEL SUR LES RÉMUNÉRATIONS" for one
 * taxpayer. Always in French (data-no-i18n), as an official document.
 */
const IperSheet = React.forwardRef<
  HTMLDivElement,
  { taxpayer: Business; calcul: DgiCalculImpot | null; comptables: DgiDeclaration[] }
>(({ taxpayer: t, calcul, comptables }, ref) => {
  // The payment this document attests: the one that settles the calculation
  // on it. `comptables` holds only that period's payments (paymentsForCalcul):
  // the newest payment of the taxpayer may belong to another period, and a
  // document headed with one month and dated, signed and stamped with another
  // month's quittance mixes two fiscal periods. An unpaid period shows none.
  const documentPayment = comptables[0] || null;
  const ident: [string, string][] = [
    // Two per row, left then right: Sigle sits right below Noms ou
    // dénomination sociale, in the left column.
    ['Nom ou Raison sociale', v(t.businessName)],
    // Numéro impôt — from the enrolment card (Registration).
    ['Numéro impôt', v(t.numeroImpot)],
    ['Sigle', v(t.sigle)],
    ['Numéro d’identification nationale', v(t.idNat)],
    ['Ville', v(t.ville)],
    ['Commune', v(t.commune)],
    ['Quartier', v(t.quartier)],
    ['Avenue', v(t.physicalAddress)],
    ['Téléphone', v(t.phoneNumber)],
    ['E-mail', v(t.email)],
  ];
  // Numéro de dépôt, Salaires du mois de and Année: out of the table, on one
  // line right above it.
  // Two label/value pairs per row.
  const identRows: [string, string][][] = [];
  for (let i = 0; i < ident.length; i += 2) identRows.push(ident.slice(i, i + 2));

  return (
    <div
      ref={ref}
      data-no-i18n
      className="bg-white text-ink border border-line rounded-[6px] p-8 font-sans mx-auto"
      style={{ width: LAYOUT_W }}
    >
      {/* Masthead — the same as on the Impôt foncier declaration (Tax Payer
          Profile print): country, Département des Finances, the seal with its
          red DF monogram, CPF-NK and DPR-NK, in one centred column. */}
      <div className="mx-auto w-max flex flex-col items-center text-center">
        <div className="text-sm font-bold uppercase tracking-[0.08em] text-ink leading-snug whitespace-nowrap">
          République Démocratique du Congo
        </div>
        <div className="text-xs font-semibold uppercase text-ink mt-1.5 whitespace-nowrap">Département des Finances</div>
        <div className="mt-1.5">
          <DepartementFinancesSeal className="w-[120px] h-[120px] text-ink" monogramColor="#D00000" />
        </div>
        <div className="text-xs font-semibold uppercase text-ink mt-1.5 whitespace-nowrap">
          Coordination Provinciale des Finances du Nord-Kivu (CPF-NK)
        </div>
        <div className="text-xs font-semibold text-ink mt-1.5 whitespace-nowrap">
          Direction Provinciale des Impôts/DPI-NK
        </div>
      </div>

      {/* Service (left) and Numéro de dépôt (right edge), on one line; the
          document's title right below them; then the 2px rule that closes the
          header, as on the foncier. */}
      <div className="mt-4 pb-2.5 border-b-2 border-ink">
        <div className="flex items-baseline justify-between gap-8">
          <Pair label="Service" value={v(t.service)} />
          <Pair label="Numéro de dépôt" value={v(t.numeroDepot)} />
        </div>
        <h2 className="mt-2.5 text-[12px] font-bold uppercase tracking-[0.08em] text-ink whitespace-nowrap">{DOC_HEADING}</h2>
      </div>

      {/* Salaires du mois de · Année — right above the Identification du
          redevable table: taken from the declaration being printed (II), so the
          period heading and the slip it introduces always match. */}
      <div className="mt-4 flex items-baseline gap-x-8">
        <Pair label="Salaires du mois de" value={calcul?.salairesMois ? moisLabel(calcul.salairesMois) : '—'} />
        <Pair label="Année" value={v(calcul?.annee)} />
      </div>

      {/* I) Identification du redevable */}
      <SectionTitle>I) Identification du redevable</SectionTitle>
      <table className="w-full border-collapse table-fixed">
        <colgroup>
          <col style={{ width: '22%' }} />
          <col style={{ width: '28%' }} />
          <col style={{ width: '22%' }} />
          <col style={{ width: '28%' }} />
        </colgroup>
        <tbody>
          {identRows.map((pair, i) => (
            <tr key={i}>
              {pair.map(([label, value]) => (
                <React.Fragment key={label}>
                  <th scope="row" className={th.replace('align-bottom', 'align-top')}>
                    {label}
                  </th>
                  <td className={`${td} break-words ${label === 'Nom ou Raison sociale' ? 'font-bold' : ''}`}>{value}</td>
                </React.Fragment>
              ))}
              {pair.length === 1 && <td colSpan={2} className={td} />}
            </tr>
          ))}
        </tbody>
      </table>

      {/* II) Déclaration */}
      <SectionTitle>II) Calcul de l’impôt</SectionTitle>
      {calcul ? (
        <>
          <table className="w-full border-collapse table-fixed">
            <colgroup>
              <col style={{ width: '20%' }} />
              <col style={{ width: '8%' }} />
              <col style={{ width: '14.4%' }} />
              <col style={{ width: '14.4%' }} />
              <col style={{ width: '14.4%' }} />
              <col style={{ width: '14.4%' }} />
              <col style={{ width: '14.4%' }} />
            </colgroup>
            <thead>
              <tr>
                <th className={th}>Catégorie salariale</th>
                <th className={`${th} text-right`}>Nombre</th>
                <th className={`${th} text-right`}>Rémunérations brutes</th>
                <th className={`${th} text-right`}>Rémunérations imposables</th>
                <th className={`${th} text-right`}>Montant I.P.R</th>
                <th className={`${th} text-right`}>Montant I.E.R</th>
                <th className={`${th} text-right`}>Impôt total dû</th>
              </tr>
            </thead>
            <tbody>
              {calcul.lignes.map((l, i) => (
                <tr key={i}>
                  <td className={td}>{l.categorie}</td>
                  <td className={`${td} text-right tabular-nums`}>{l.nombre}</td>
                  <td className={`${td} text-right tabular-nums`}>{formatMontant(l.remunerationsBrutes)}</td>
                  <td className={`${td} text-right tabular-nums`}>{formatMontant(l.remunerationsImposables)}</td>
                  <td className={`${td} text-right tabular-nums`}>{formatMontant(l.montantIpr)}</td>
                  <td className={`${td} text-right tabular-nums`}>{formatMontant(l.montantIer)}</td>
                  <td className={`${td} text-right tabular-nums font-bold`}>{formatMontant(l.impotTotalDu)}</td>
                </tr>
              ))}
            </tbody>
            {/* Montant total à payer — the sum of the "Impôt total dû" column,
                per currency (USD and CDF are never added together). */}
            <tfoot>
              <tr>
                <th colSpan={6} scope="row" className={`${th} text-right align-middle`}>
                  Montant total à payer
                </th>
                <td className={`${td} bg-surface2 text-right tabular-nums font-bold whitespace-nowrap align-middle`}>
                  {impotTotalDuOf(calcul).length === 0 ? (
                    '—'
                  ) : (
                    <span className="inline-flex flex-col items-end gap-0.5">
                      {impotTotalDuOf(calcul).map((m) => (
                        <span key={m.devise}>{formatMontant(m)}</span>
                      ))}
                    </span>
                  )}
                </td>
              </tr>
            </tfoot>
          </table>
        </>
      ) : (
        <div className={`${td} border text-center text-muted py-3`}>Aucune déclaration enregistrée pour ce contribuable.</div>
      )}

      {/* Mode de paiement — taken out of the Réservé à l'administration table
          and set right below the Calcul de l'impôt table: the mode(s) of the
          payments the accountant recorded for this taxpayer. */}
      <SectionTitle>III) Mode de paiement</SectionTitle>
      <table className="w-full border-collapse table-fixed">
        <colgroup>
          {/* Label as wide as the Identification table's label column. */}
          <col style={{ width: '22%' }} />
          <col style={{ width: '78%' }} />
        </colgroup>
        <tbody>
          <tr>
            <th scope="row" className={th.replace('align-bottom', 'align-middle')}>
              Mode de paiement
            </th>
            <td className={`${td} align-middle`}>
              {v([...new Set(comptables.map((d) => d.modePaiement).filter(Boolean))].join(', '))}
            </td>
          </tr>
        </tbody>
      </table>

      {/* Place / date, then the signatory — centred, as on the Impôt foncier
          declaration — right above "Réservé à l'administration", with room
          between the two lines to sign. */}
      <div className="mt-6 flex flex-col items-center">
        {/* The date fills itself in: the Date of the accountant's latest
            payment for this taxpayer (it is not in the table below). */}
        <div className="text-xs font-semibold text-ink whitespace-nowrap">
          {/* The place is always Goma. */}
          Fait à Goma, le{' '}
          {documentPayment?.date && /^\d{4}-\d{2}-\d{2}$/.test(documentPayment.date) ? (
            <span className="tabular-nums">{frDay(documentPayment.date)}</span>
          ) : (
            '......./........./20.'
          )}
        </div>
      </div>
      {/* "Nom et qualité du signataire" still centred; "Signature" on the same
          line, at the right edge of the page. */}
      <div className="mt-8 grid grid-cols-[1fr_auto_1fr] items-baseline gap-x-6">
        <div className="text-xs font-semibold text-ink whitespace-nowrap col-start-2">Nom et qualité du signataire</div>
        <div className="text-xs font-semibold text-ink whitespace-nowrap justify-self-end">Signature</div>
        {/* The Qualité of whoever completed the document (the accountant's
            latest payment for this taxpayer), right below the label — it is
            not in the table below. */}
        {documentPayment?.qualite?.trim() && (
          <div className="col-start-2 justify-self-center text-xs font-bold text-ink whitespace-nowrap mt-1">
            {documentPayment.qualite.trim()}
          </div>
        )}
      </div>

      {/* IV) Réservé à l'administration */}
      <div className="mt-8" />
      <SectionTitle>IV) Réservé à l’administration</SectionTitle>
      <table className="w-full border-collapse table-fixed">
        <colgroup>
          <col style={{ width: '33%' }} />
          <col style={{ width: '33%' }} />
          <col style={{ width: '34%' }} />
        </colgroup>
        <thead>
          <tr>
            <th className={th}>Numéro de la quittance</th>
            <th className={th}>Date de la quittance</th>
            {/* Left empty on screen and in print: room for the stamp. */}
            <th className={th}>Cachet de l’Administration</th>
          </tr>
        </thead>
        <tbody>
          {comptables.length === 0 ? (
            <tr>
              <td colSpan={3} className={`${td} text-center text-muted py-3`}>
                Aucun paiement enregistré par le comptable pour cette déclaration.
              </td>
            </tr>
          ) : (
            comptables.map((d) => (
              <tr key={d.id}>
                <td className={`${td} tabular-nums break-words`}>{v(d.numeroQuittance)}</td>
                <td className={`${td} tabular-nums whitespace-nowrap`}>{frDay(d.dateQuittance)}</td>
                <td className={`${td} h-16`} />
              </tr>
            ))
          )}
        </tbody>
      </table>

      {/* The office's address — at the bottom of every document printed from
          this tab, always the same. */}
      <DgiAddressFooter />
    </div>
  );
});
IperSheet.displayName = 'IperSheet';

/* ------------------------------------------------------------------------ */
/* The TVA, IBP and IBP-PE declarations, filled for one taxpayer             */
/* ------------------------------------------------------------------------ */

/** A figure of these documents, or "—" when the declaration has none. */
const fig = (n?: number | null) => (typeof n === 'number' && Number.isFinite(n) ? figureText(n) : '—');

/** A figure cell, right-aligned. */
const figCell = `${td} text-right tabular-nums whitespace-nowrap`;

/**
 * The parts every declaration of this tab shares with the IPR one: the
 * masthead, Service and Numéro de dépôt (from the taxpayer's enrolment), the
 * title, then the 2px rule closing the header; the address footer at the
 * bottom. Always in French (data-no-i18n), as an official document.
 */
const DocFrame = React.forwardRef<
  HTMLDivElement,
  { taxpayer: Business; heading: string; children: React.ReactNode }
>(({ taxpayer: t, heading, children }, ref) => (
  <div
    ref={ref}
    data-no-i18n
    className="bg-white text-ink border border-line rounded-[6px] p-8 font-sans mx-auto"
    style={{ width: LAYOUT_W }}
  >
    <div className="mx-auto w-max flex flex-col items-center text-center">
      <div className="text-sm font-bold uppercase tracking-[0.08em] text-ink leading-snug whitespace-nowrap">
        République Démocratique du Congo
      </div>
      <div className="text-xs font-semibold uppercase text-ink mt-1.5 whitespace-nowrap">Département des Finances</div>
      <div className="mt-1.5">
        <DepartementFinancesSeal className="w-[120px] h-[120px] text-ink" monogramColor="#D00000" />
      </div>
      <div className="text-xs font-semibold uppercase text-ink mt-1.5 whitespace-nowrap">
        Coordination Provinciale des Finances du Nord-Kivu (CPF-NK)
      </div>
      <div className="text-xs font-semibold text-ink mt-1.5 whitespace-nowrap">Direction Provinciale des Impôts/DPI-NK</div>
    </div>

    <div className="mt-4 pb-2.5 border-b-2 border-ink">
      <div className="flex items-baseline justify-between gap-8">
        <Pair label="Service" value={v(t.service)} />
        <Pair label="Numéro de dépôt" value={v(t.numeroDepot)} />
      </div>
      <h2 className="mt-2.5 text-[12px] font-bold uppercase tracking-[0.08em] text-ink leading-snug">{heading}</h2>
    </div>

    {children}

    <DgiAddressFooter />
  </div>
));
DocFrame.displayName = 'DocFrame';

/** I) Identification du redevable — from the taxpayer's enrolment, as on the IPR declaration. */
const IdentTable: React.FC<{ taxpayer: Business; title?: string }> = ({
  taxpayer: t,
  title = 'I) Identification du redevable',
}) => {
  const ident: [string, string][] = [
    ['Nom ou Raison sociale', v(t.businessName)],
    ['Numéro impôt', v(t.numeroImpot)],
    ['Sigle', v(t.sigle)],
    ['Numéro d’identification nationale', v(t.idNat)],
    ['Ville', v(t.ville)],
    ['Commune', v(t.commune)],
    ['Quartier', v(t.quartier)],
    ['Avenue', v(t.physicalAddress)],
    ['Téléphone', v(t.phoneNumber)],
    ['E-mail', v(t.email)],
  ];
  const rows: [string, string][][] = [];
  for (let i = 0; i < ident.length; i += 2) rows.push(ident.slice(i, i + 2));
  return (
    <>
      <SectionTitle>{title}</SectionTitle>
      <table className="w-full border-collapse table-fixed">
        <colgroup>
          <col style={{ width: '22%' }} />
          <col style={{ width: '28%' }} />
          <col style={{ width: '22%' }} />
          <col style={{ width: '28%' }} />
        </colgroup>
        <tbody>
          {rows.map((pair, i) => (
            <tr key={i}>
              {pair.map(([label, value]) => (
                <React.Fragment key={label}>
                  <th scope="row" className={th.replace('align-bottom', 'align-top')}>
                    {label}
                  </th>
                  <td className={`${td} break-words ${label === 'Nom ou Raison sociale' ? 'font-bold' : ''}`}>{value}</td>
                </React.Fragment>
              ))}
              {pair.length === 1 && <td colSpan={2} className={td} />}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
};

/**
 * "Fait à Goma, le" — dated with the payment's date (yyyy-mm-dd), as the IPR
 * declaration is; dotted when the declaration is not paid yet — then the
 * signatory, with room to sign.
 */
const SignatureBlock: React.FC<{ date?: string }> = ({ date }) => (
  <>
    <div className="mt-6 flex flex-col items-center">
      <div className="text-xs font-semibold text-ink whitespace-nowrap">
        Fait à Goma, le{' '}
        {date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? <span className="tabular-nums">{frDay(date)}</span> : '......./........./20.'}
      </div>
    </div>
    <div className="mt-8 grid grid-cols-[1fr_auto_1fr] items-baseline gap-x-6">
      <div className="text-xs font-semibold text-ink whitespace-nowrap col-start-2">Nom et qualité du signataire</div>
      <div className="text-xs font-semibold text-ink whitespace-nowrap justify-self-end">Signature</div>
    </div>
  </>
);

/** The payment methods, the one used ticked. */
const ModesPaiement: React.FC<{ modes: readonly string[]; used?: string }> = ({ modes, used }) => (
  <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 py-0.5">
    {modes.map((m) => (
      <span key={m} className={`inline-flex items-center gap-1.5 whitespace-nowrap ${m === used ? 'font-bold' : ''}`}>
        <span
          aria-hidden="true"
          className="inline-flex items-center justify-center w-3 h-3 border border-ink/80 text-[9px] leading-none shrink-0"
        >
          {m === used ? '✓' : ''}
        </span>
        {m}
      </span>
    ))}
  </div>
);

/**
 * The DGI office's address, at the bottom of every DGI document printed from
 * this tab (IPR, TVA, IBP, IBP-PE, ACOMPTE, SOLDE IBP-PE, IBP-MICRO). DGI only: the DPRNK
 * documents keep their own footer.
 */
const DgiAddressFooter: React.FC = () => (
  <div className="mt-6 pt-2.5 border-t border-ink/60 text-center text-[10px] leading-relaxed text-ink">
    <div>
      Adresse Physique ∶ 12/6, Av. Mont Goma, Quartier Les Volcans, Commune de Goma, Bâtiment DGI. Non loin du Rond
      Point CHUKUDU
    </div>
  </div>
);

/** A row saying the declaration is missing, across a whole table. */
const NoDeclaration: React.FC<{ text: string }> = ({ text }) => (
  <div className={`${td} border text-center text-muted py-3`}>{text}</div>
);

/** Réservé à l'administration: the payment's number and date, and room for the stamp. */
const ReserveTable: React.FC<{ title: string; numeroLabel: string; dateLabel: string; numero?: string; date?: string; paid: boolean }> = ({
  title,
  numeroLabel,
  dateLabel,
  numero,
  date,
  paid,
}) => (
  <>
    <div className="mt-8" />
    <SectionTitle>{title}</SectionTitle>
    <table className="w-full border-collapse table-fixed">
      <colgroup>
        <col style={{ width: '33%' }} />
        <col style={{ width: '33%' }} />
        <col style={{ width: '34%' }} />
      </colgroup>
      <thead>
        <tr>
          <th className={th}>{numeroLabel}</th>
          <th className={th}>{dateLabel}</th>
          {/* Left empty on screen and in print: room for the stamp. */}
          <th className={th}>Cachet de l’Administration</th>
        </tr>
      </thead>
      <tbody>
        {paid ? (
          <tr>
            <td className={`${td} tabular-nums break-words`}>{v(numero)}</td>
            <td className={`${td} tabular-nums whitespace-nowrap`}>{frDay(date)}</td>
            <td className={`${td} h-16`} />
          </tr>
        ) : (
          <tr>
            <td colSpan={3} className={`${td} text-center text-muted py-3`}>
              Aucun paiement enregistré par le comptable pour cette déclaration.
            </td>
          </tr>
        )}
      </tbody>
    </table>
  </>
);

/** An e / f / g table (Déductions, Régulations, Calcul de l'impôt), each item filled from its saved line. */
const EfgTable: React.FC<{ title: string; firstHeader: string; items: string[]; lines: DgiTvaLigne[] }> = ({
  title,
  firstHeader,
  items,
  lines,
}) => (
  <>
    <SectionTitle>{title}</SectionTitle>
    <table className="w-full border-collapse table-fixed">
      <colgroup>
        <col style={{ width: '55%' }} />
        <col style={{ width: '15%' }} />
        <col style={{ width: '15%' }} />
        <col style={{ width: '15%' }} />
      </colgroup>
      <thead>
        <tr>
          <th className={th}>{firstHeader}</th>
          <th className={`${th} text-right`}>
            Importation <span className="normal-case">(e)</span>
          </th>
          <th className={`${th} text-right`}>
            Local <span className="normal-case">(f)</span>
          </th>
          <th className={`${th} text-right`}>
            Total <span className="normal-case">(g) = e + f</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {items.map((item, i) => {
          const l = lines.find((x) => x.index === i);
          return (
            <tr key={i}>
              <td className={`${td} break-words ${l ? 'font-semibold' : ''}`}>{item}</td>
              <td className={figCell}>{fig(l?.importation)}</td>
              <td className={figCell}>{fig(l?.local)}</td>
              <td className={`${figCell} ${l ? 'font-bold' : ''}`}>{fig(l?.total)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  </>
);

/**
 * "TAXE SUR LA VALEUR AJOUTEE" for one taxpayer and month, filled from the
 * TVA declaration saved on the Declarations tab and its payment recorded on
 * the Accountant tab:
 *   Mois de · Année — the declaration's period;
 *   I)    Identification du redevable — the taxpayer's enrolment;
 *   II)   Opérations réalisées — the operation declared, with (a), (a1), (b);
 *   III)  Prestations reçues des prestataires non établis en RDC — (c), (d);
 *   IV)   Déductions, V) Régulations, VI) Calcul de l'impôt — e, f, g of each
 *         item filled in;
 *   VII)  Paiement — mode and Montant payé (the TVA nette à verser);
 *   Fait à Goma, le — the récépissé's date;
 *   VIII) Réservé à l'administration — N° and Date du récépissé.
 */
const TvaSheet = React.forwardRef<
  HTMLDivElement,
  { taxpayer: Business; declaration: DgiTvaDeclaration | null; paiement: DgiTvaPaiement | null }
>(({ taxpayer, declaration: d, paiement: p }, ref) => (
  <DocFrame ref={ref} taxpayer={taxpayer} heading={TVA_DOC_HEADING}>
    <div className="mt-4 flex items-baseline gap-x-8">
      <Pair label="Mois de" value={d ? moisLabel(d.mois) : '—'} />
      <Pair label="Année" value={v(d?.annee)} />
    </div>

    <IdentTable taxpayer={taxpayer} />

    <SectionTitle>II) Opérations réalisées</SectionTitle>
    {!d ? (
      <NoDeclaration text="Aucune déclaration de TVA enregistrée pour ce contribuable." />
    ) : (
      <>
        <table className="w-full border-collapse table-fixed">
          <colgroup>
            <col style={{ width: '28%' }} />
            <col style={{ width: '18%' }} />
            <col style={{ width: '18%' }} />
            <col style={{ width: '14%' }} />
            <col style={{ width: '22%' }} />
          </colgroup>
          <thead>
            <tr>
              <th className={th}>Opérations réalisées</th>
              <th className={`${th} text-right`}>Chiffre d’affaires réalisé du mois</th>
              <th className={`${th} text-right`}>
                Chiffre d’affaires <span className="normal-case">(a)</span>
              </th>
              <th className={`${th} text-right`}>
                Taux TVA <span className="normal-case">(a1)</span>
              </th>
              <th className={`${th} text-right`}>
                TVA collectée <span className="normal-case">(b) = a*a1</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {OPERATIONS_REALISEES.map((operation, i) => {
              const mineRow = i === d.operationIndex;
              return (
                <tr key={i}>
                  <td className={`${td} break-words ${mineRow ? 'font-semibold' : ''}`}>{operation}</td>
                  {/* The month the turnover was realised in — as in the Declarations table. */}
                  <td className={`${td} text-right whitespace-nowrap`}>{mineRow ? `${moisLabel(d.mois)} ${d.annee}` : '—'}</td>
                  <td className={figCell}>{mineRow ? fig(d.chiffreAffaires) : '—'}</td>
                  <td className={figCell}>{mineRow ? `${fig(d.tauxTva)} %` : '—'}</td>
                  <td className={`${figCell} ${mineRow ? 'font-bold' : ''}`}>{mineRow ? fig(d.tvaCollectee) : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <SectionTitle>III) Prestations reçues des prestataires non établis en RDC</SectionTitle>
        <table className="w-full border-collapse table-fixed">
          <colgroup>
            <col style={{ width: '46%' }} />
            <col style={{ width: '20%' }} />
            <col style={{ width: '10%' }} />
            <col style={{ width: '24%' }} />
          </colgroup>
          <thead>
            <tr>
              <th className={th}>Opérations</th>
              <th className={`${th} text-right`}>
                Montant des factures <span className="normal-case">(c)</span>
              </th>
              <th className={`${th} text-right`}>
                Taux <span className="normal-case">(16 %)</span>
              </th>
              <th className={`${th} text-right`}>
                TVA collectée <span className="normal-case">(d) = c * 16 %</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {PRESTATIONS_NON_ETABLIS.map((prestation, i) => {
              const pr = d.prestationNonEtabli && d.prestationNonEtabli.libelle === prestation ? d.prestationNonEtabli : null;
              return (
                <tr key={i}>
                  <td className={`${td} break-words`}>{prestation}</td>
                  <td className={figCell}>{fig(pr?.montantFactures)}</td>
                  <td className={`${td} tabular-nums text-center`}>16 %</td>
                  <td className={`${figCell} ${pr ? 'font-bold' : ''}`}>{fig(pr?.tvaCollectee)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <EfgTable title="IV) Déductions" firstHeader="Déductions / Taxe sur" items={DEDUCTIONS_TAXE_SUR} lines={d.deductions || []} />
        <EfgTable title="V) Régulations" firstHeader="Régulations" items={REGULATIONS} lines={d.regularisations || []} />
        <EfgTable title="VI) Calcul de l’impôt" firstHeader="Calcul de l’impôt" items={CALCUL_DE_L_IMPOT} lines={d.calculImpot || []} />

        {/* VII) Paiement — the Accountant tab's TVA payment of this declaration. */}
        <SectionTitle>VII) Paiement</SectionTitle>
        <table className="w-full border-collapse table-fixed">
          <colgroup>
            <col style={{ width: '22%' }} />
            <col style={{ width: '78%' }} />
          </colgroup>
          <tbody>
            <tr>
              <th scope="row" className={th.replace('align-bottom', 'align-middle')}>
                Mode de paiement
              </th>
              <td className={`${td} align-middle`}>{v(p?.modePaiement)}</td>
            </tr>
            <tr>
              <th scope="row" className={th.replace('align-bottom', 'align-middle')}>
                Montant payé
              </th>
              <td className={`${td} align-middle tabular-nums font-bold`}>{p ? fig(p.montantPaye) : '—'}</td>
            </tr>
          </tbody>
        </table>
      </>
    )}

    <SignatureBlock date={p?.dateRecepisse} />
    <ReserveTable
      title={d ? 'VIII) Réservé à l’administration' : 'III) Réservé à l’administration'}
      numeroLabel="N° du récépissé"
      dateLabel="Date du récépissé"
      numero={p?.numeroRecepisse}
      date={p?.dateRecepisse}
      paid={!!p}
    />
  </DocFrame>
));
TvaSheet.displayName = 'TvaSheet';

/** One line of the IBP declaration: its number, wording, and the card's field. */
type IbpLine = { no: string; label: string; heading: boolean; key: string };

/**
 * The lines of the IBP declaration, in the order and wording of the
 * Declarations tab's IBP card: each heading of the card (CHIFFRE D'AFFAIRES,
 * RESULTAT FISCAL DEFINITIF, IMPÔT DÛ, A DEDUIRE, SOLDE A PAYER, TROP PERCU)
 * followed by the lines it opens. The numbers are those the card's own
 * wording refers to — "ligne (1)" is the chiffre d'affaires, "ligne (2.1)"
 * the bénéfice imposable.
 */
const IBP_LINES: IbpLine[] = (() => {
  const details: Record<string, readonly { key: string; label: string }[]> = {
    resultatFiscal: RESULTAT_DETAILS,
    impotDu: IMPOT_DU_DETAILS,
    aDeduire: A_DEDUIRE_DETAILS,
  };
  const lines: IbpLine[] = [];
  IBP_FIGURES.forEach((f, i) => {
    const no = String(i + 1);
    const sub = details[f.key];
    lines.push({ no, label: f.label, heading: !!sub, key: f.key });
    sub?.forEach((d, j) =>
      lines.push({ no: f.key === 'resultatFiscal' ? `${no}.${j + 1}` : '', label: d.label, heading: false, key: d.key }),
    );
  });
  return lines;
})();

/**
 * "IMPÔT SUR LES BENEFICES ET PROFITS A CHARGE DES GRANDES ET MOYENNES
 * ENTREPRISES" for one taxpayer and year, filled from the IBP declaration
 * saved on the Declarations tab and its payment recorded on the Accountant tab:
 *   Année; I) Identification du redevable;
 *   II)  Calcul de l'impôt — every line of the card, with its amount; IMPÔT
 *        DÛ carries the total of its four lines;
 *   III) Paiement — the mode of payment ticked, and Montant payé;
 *   Fait à Goma, le — the Date de dépôt de la déclaration;
 *   IV)  Réservé à l'administration — N° Attestation de paiement, Date de dépôt.
 */
const IbpSheet = React.forwardRef<
  HTMLDivElement,
  { taxpayer: Business; declaration: DgiIbpDeclaration | null; paiement: DgiIbpPaiement | null }
>(({ taxpayer, declaration: d, paiement: p }, ref) => {
  const f = (d?.figures || {}) as Partial<Record<string, number | null>>;
  // IMPÔT DÛ — the total of its four lines, when any is filled in.
  const impotLines = IMPOT_DU_DETAILS.map((x) => f[x.key]).filter((n): n is number => typeof n === 'number');
  const impotTotal = impotLines.length ? Math.round(impotLines.reduce((s, n) => s + n, 0) * 100) / 100 : null;
  return (
    <DocFrame ref={ref} taxpayer={taxpayer} heading={IBP_DOC_HEADING}>
      <div className="mt-4 flex items-baseline gap-x-8">
        <Pair label="Année" value={v(d?.annee)} />
      </div>

      <IdentTable taxpayer={taxpayer} />

      <SectionTitle>II) Calcul de l’impôt</SectionTitle>
      {!d ? (
        <NoDeclaration text="Aucune déclaration IBP enregistrée pour ce contribuable." />
      ) : (
        <>
          <table className="w-full border-collapse table-fixed">
            <colgroup>
              <col style={{ width: '8%' }} />
              <col style={{ width: '62%' }} />
              <col style={{ width: '30%' }} />
            </colgroup>
            <thead>
              <tr>
                <th className={`${th} text-center`}>Ligne</th>
                <th className={th}>Libellé</th>
                <th className={`${th} text-right`}>Montant</th>
              </tr>
            </thead>
            <tbody>
              {IBP_LINES.map((l, i) => {
                const main = /^\d+$/.test(l.no);
                // RESULTAT FISCAL DEFINITIF and A DEDUIRE are only headings:
                // their figures are on the lines below.
                const shaded = l.heading && l.key !== 'impotDu';
                const amount = l.key === 'impotDu' ? impotTotal : f[l.key];
                return (
                  <tr key={i}>
                    <td className={`${td} text-center tabular-nums ${main ? 'font-bold' : ''}`}>{l.no ? `(${l.no})` : ''}</td>
                    <td className={`${td} break-words ${main ? 'font-bold uppercase' : 'pl-6'}`}>{l.label}</td>
                    <td className={shaded ? `${td} bg-surface2/60` : `${figCell} ${main || l.key === 'acomptesSousTotal' ? 'font-bold' : ''}`}>
                      {shaded ? '' : fig(amount)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <SectionTitle>III) Paiement</SectionTitle>
          <table className="w-full border-collapse table-fixed">
            <colgroup>
              <col style={{ width: '22%' }} />
              <col style={{ width: '78%' }} />
            </colgroup>
            <tbody>
              <tr>
                <th scope="row" className={th.replace('align-bottom', 'align-middle')}>
                  Mode de paiement
                </th>
                <td className={`${td} align-middle`}>
                  <ModesPaiement modes={DGI_IBP_MODES_PAIEMENT} used={p?.modePaiement} />
                </td>
              </tr>
              <tr>
                <th scope="row" className={th.replace('align-bottom', 'align-middle')}>
                  Montant payé
                </th>
                <td className={`${td} align-middle tabular-nums font-bold`}>{p ? fig(p.montantPaye) : '—'}</td>
              </tr>
            </tbody>
          </table>
        </>
      )}

      <SignatureBlock date={p?.dateDepot} />
      <ReserveTable
        title={d ? 'IV) Réservé à l’administration' : 'III) Réservé à l’administration'}
        numeroLabel="N° Attestation de paiement"
        dateLabel="Date de dépôt de la déclaration"
        numero={p?.numeroAttestation}
        date={p?.dateDepot}
        paid={!!p}
      />
    </DocFrame>
  );
});
IbpSheet.displayName = 'IbpSheet';

/**
 * "DECLARATION DE IBP A CHARGE DES PETITES ENTREPRISES" for one taxpayer and
 * year, filled from the IBP-PE declaration saved on the Declarations tab:
 *   Année; I) Identification du redevable;
 *   II)  Calcul de l'impôt — the row of the activity declared, with (a),
 *        (b), c, d and e;
 *   III) Paiement — Montant payé as declared (the Accountant tab's IBP-PE
 *        card records no payment yet, so the mode stays unticked);
 *   IV)  Réservé à l'administration — N° and Date du récépissé.
 */
const IbpPeSheet = React.forwardRef<
  HTMLDivElement,
  { taxpayer: Business; declaration: DgiIbpPetiteDeclaration | null }
>(({ taxpayer, declaration: d }, ref) => (
  <DocFrame ref={ref} taxpayer={taxpayer} heading={IBP_PE_DOC_TITLE}>
    <div className="mt-4 flex items-baseline gap-x-8">
      <Pair label="Année" value={v(d?.annee)} />
    </div>

    <IdentTable taxpayer={taxpayer} />

    <SectionTitle>II) Calcul de l’impôt</SectionTitle>
    {!d ? (
      <NoDeclaration text="Aucune déclaration IBP-PE enregistrée pour ce contribuable." />
    ) : (
      <>
        <table className="w-full border-collapse table-fixed">
          <colgroup>
            <col style={{ width: '19%' }} />
            <col style={{ width: '17%' }} />
            <col style={{ width: '9%' }} />
            <col style={{ width: '17%' }} />
            <col style={{ width: '19%' }} />
            <col style={{ width: '19%' }} />
          </colgroup>
          <thead>
            <tr>
              <th className={th}>Nature d’activités</th>
              <th className={`${th} text-right`}>
                Chiffre d’affaires <span className="normal-case">(a)</span>
              </th>
              <th className={`${th} text-right`}>
                Taux <span className="normal-case">(b)</span>
              </th>
              <th className={`${th} text-right`}>
                Impôt dû <span className="normal-case whitespace-nowrap">c = (a) × (b)</span>
              </th>
              <th className={`${th} text-right`}>
                Quotité de 60% à payer <span className="normal-case whitespace-nowrap">d = (c × 60%)</span>
              </th>
              <th className={`${th} text-right`}>
                Quotité de 40% restant due <span className="normal-case whitespace-nowrap">e = (c × 40%)</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {DGI_IBP_PETITES_NATURES.map((nature) => {
              const mineRow = d.natureActivite === nature;
              return (
                <tr key={nature}>
                  <td className={`${td} break-words ${mineRow ? 'font-semibold' : ''}`}>{nature}</td>
                  <td className={figCell}>{mineRow ? fig(d.chiffreAffaires) : '—'}</td>
                  <td className={`${td} tabular-nums text-center`}>{mineRow ? fig(d.taux) : TAUX_PAR_NATURE[nature]} %</td>
                  <td className={`${figCell} ${mineRow ? 'font-bold' : ''}`}>{mineRow ? fig(d.impotDu) : '—'}</td>
                  <td className={figCell}>{mineRow ? fig(d.quotite60) : '—'}</td>
                  <td className={figCell}>{mineRow ? fig(d.quotite40) : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <SectionTitle>III) Paiement</SectionTitle>
        <table className="w-full border-collapse table-fixed">
          <colgroup>
            <col style={{ width: '22%' }} />
            <col style={{ width: '78%' }} />
          </colgroup>
          <tbody>
            <tr>
              <th scope="row" className={th.replace('align-bottom', 'align-middle')}>
                Mode de paiement
              </th>
              <td className={`${td} align-middle`}>
                <ModesPaiement modes={DGI_MODES_PAIEMENT} />
              </td>
            </tr>
            <tr>
              <th scope="row" className={th.replace('align-bottom', 'align-middle')}>
                Montant payé
              </th>
              <td className={`${td} align-middle tabular-nums font-bold`}>{fig(d.montantPaye)}</td>
            </tr>
          </tbody>
        </table>
      </>
    )}

    <SignatureBlock />
    <ReserveTable
      title={d ? 'IV) Réservé à l’administration' : 'III) Réservé à l’administration'}
      numeroLabel="N° du récépissé"
      dateLabel="Date du récépissé"
      paid={false}
    />
  </DocFrame>
));
IbpPeSheet.displayName = 'IbpPeSheet';

/**
 * "BORDEREAU DE VERSEMENT DU SOLDE DE IBP A CHARGE DES PETITES ENTREPRISES"
 * for one taxpayer — the same header as the other declarations of this tab
 * (masthead and seal, Service, Numéro de dépôt, the title, the address
 * footer), then I. IDENTIFICATION DU REDEVABLE, II. CALCUL DE L'IMPÔT
 * (Impôt déclaré, Acompte payé, Solde dû) and III. MODE DE PAIEMENT (Mode de
 * paiement, Montant payé); then "Fait à …, le …/…/…" and Sceau de
 * l'entreprise, Nom et qualité du signataire, Signature; then IV. CADRE
 * RÉSERVÉ À L'ADMINISTRATION (N° and Date de la quittance, Cachet).
 */
const SoldePeSheet = React.forwardRef<
  HTMLDivElement,
  { taxpayer: Business; declaration: DgiSoldeIbpPetitesDeclaration | null; paiement: DgiSoldeIbpPetitesPaiement | null }
>(({ taxpayer, declaration: d, paiement: p }, ref) => (
  <DocFrame ref={ref} taxpayer={taxpayer} heading={SOLDE_PE_DOC_TITLE}>
    {/* I. IDENTIFICATION DU REDEVABLE — the taxpayer's enrolment, as on the other declarations. */}
    <IdentTable taxpayer={taxpayer} title="I. Identification du redevable" />

    {/* II. CALCUL DE L'IMPÔT — the bordereau's figures, as on its card, one per line:
        the label, then its amount beside it: (a), (b), c = (a) − (b), in FC. */}
    <SectionTitle>II. Calcul de l’impôt</SectionTitle>
    {!d ? (
      <NoDeclaration text="Aucun bordereau SOLDE IBP-PE enregistré pour ce contribuable." />
    ) : (
      <table className="w-full border-collapse table-fixed">
        <colgroup>
          <col style={{ width: '30%' }} />
          <col style={{ width: '70%' }} />
        </colgroup>
        <tbody>
          <tr>
            <th scope="row" className={th.replace('align-bottom', 'align-middle')}>
              Impôt déclaré <span className="normal-case">(a)</span>
            </th>
            <td className={`${td} align-middle tabular-nums`}>{fcText(d.impotDeclare)}</td>
          </tr>
          <tr>
            <th scope="row" className={th.replace('align-bottom', 'align-middle')}>
              Acompte payé <span className="normal-case">(b)</span>
            </th>
            <td className={`${td} align-middle tabular-nums`}>{fcText(d.acomptePaye)}</td>
          </tr>
          <tr>
            <th scope="row" className={th.replace('align-bottom', 'align-middle')}>
              Solde dû <span className="normal-case whitespace-nowrap">c = (a) − (b)</span>
            </th>
            <td className={`${td} align-middle tabular-nums font-bold`}>{fcText(d.soldeDu)}</td>
          </tr>
        </tbody>
      </table>
    )}

    {/* III. MODE DE PAIEMENT — the method chosen on the bordereau (Espèces), as on the IPR declaration. */}
    <SectionTitle>III. Mode de paiement</SectionTitle>
    <table className="w-full border-collapse table-fixed">
      <colgroup>
        {/* Label as wide as the Calcul de l'impôt table's label column. */}
        <col style={{ width: '30%' }} />
        <col style={{ width: '70%' }} />
      </colgroup>
      <tbody>
        <tr>
          <th scope="row" className={th.replace('align-bottom', 'align-middle')}>
            Mode de paiement
          </th>
          <td className={`${td} align-middle`}>{v(d?.modePaiement)}</td>
        </tr>
        {/* Montant payé — the bordereau's, which is its Solde dû. */}
        <tr>
          <th scope="row" className={th.replace('align-bottom', 'align-middle')}>
            Montant payé
          </th>
          <td className={`${td} align-middle tabular-nums font-bold`}>
            {!d ? '—' : fcText(Number.isFinite(d.montantPaye) ? (d.montantPaye as number) : d.soldeDu)}
          </td>
        </tr>
      </tbody>
    </table>

    {/* Place and date, centred, right below the last table — to fill in by hand,
        dotted exactly as on the paper bordereau. */}
    <div className="mt-6 flex flex-col items-center">
      <div className="text-xs font-semibold text-ink whitespace-nowrap">
        Fait à …………………………………………….., le ……….../……..…../………
      </div>
    </div>
    {/* The company's seal on the left, the signatory centred, the signature on
        the right — then room to stamp and sign before the footer. */}
    <div className="mt-8 grid grid-cols-3 items-baseline gap-x-6">
      <div className="text-xs font-semibold text-ink whitespace-nowrap justify-self-start">Sceau de l’entreprise</div>
      <div className="text-xs font-semibold text-ink whitespace-nowrap justify-self-center">Nom et qualité du signataire</div>
      <div className="text-xs font-semibold text-ink whitespace-nowrap justify-self-end">Signature</div>
    </div>

    {/* IV. CADRE RÉSERVÉ À L'ADMINISTRATION — as on the other declarations: the
        accountant's quittance (N° and date), and room for the stamp. A payment
        filed before the card asked for the quittance shows its récépissé. */}
    <ReserveTable
      title="IV. Cadre réservé à l’administration"
      numeroLabel="N° de la quittance"
      dateLabel="Date de la quittance"
      numero={p?.numeroQuittance || p?.numeroRecepisse}
      date={p?.dateQuittance || p?.dateRecepisse}
      paid={!!p}
    />
  </DocFrame>
));
SoldePeSheet.displayName = 'SoldePeSheet';

/**
 * "DECLARATION DE L’IMPOT FORFAITAIRE A CHARGE DES MICRO ESES EN MATIERE
 * D’IBP" for one taxpayer — the same header as the other declarations of this
 * tab (masthead and seal, Service, Numéro de dépôt, the title, the address
 * footer), then the four sections of its card (Declarations → IBP-MICRO →
 * Nouvelle déclaration), filled from the declaration shown: I. IDENTIFICATION
 * DU REDEVABLE, II. CHIFFRE D’AFFAIRES ANNUEL, III. IMPÔT FORFAITAIRE ANNUEL A
 * PAYER and IV. MODE DE PAIEMENT (Mode de paiement, Montant payé) — amounts in
 * FC, to the cent, as typed on the card; then "Fait à …, le …/…/…" and Sceau
 * de l’Entreprise, Nom et qualité du signataire, Signature; then IV. RÉSERVÉ
 * À L'ADMINISTRATION (N° and Date de la Quittance — the accountant's — and
 * Cachet de l'Administration).
 */
const MicroSheet = React.forwardRef<
  HTMLDivElement,
  { taxpayer: Business; declaration: DgiIbpMicroDeclaration | null; paiement: DgiIbpMicroPaiement | null }
>(({ taxpayer, declaration: d, paiement: p }, ref) => {
  const label = th.replace('align-bottom', 'align-middle');
  const cell = td.replace('align-top', 'align-middle');
  /** One line: its label, then its value beside it — as on the other bordereaux. */
  const line = (name: string, value: React.ReactNode, strong = false) => (
    <tr>
      <th scope="row" className={label}>
        {name}
      </th>
      <td className={`${cell} tabular-nums${strong ? ' font-bold' : ''}`}>{value}</td>
    </tr>
  );
  const twoColumns = (
    <colgroup>
      <col style={{ width: '30%' }} />
      <col style={{ width: '70%' }} />
    </colgroup>
  );
  return (
    <DocFrame ref={ref} taxpayer={taxpayer} heading={MICRO_DOC_TITLE}>
      {/* I. IDENTIFICATION DU REDEVABLE — the taxpayer's enrolment, as on the other declarations. */}
      <IdentTable taxpayer={taxpayer} title="I. Identification du redevable" />

      {/* II. CHIFFRE D’AFFAIRES ANNUEL — as typed on the card. */}
      <SectionTitle>II. Chiffre d’affaires annuel</SectionTitle>
      {!d ? (
        <NoDeclaration text="Aucune déclaration IBP-MICRO enregistrée pour ce contribuable." />
      ) : (
        <table className="w-full border-collapse table-fixed">
          {twoColumns}
          <tbody>{line('Chiffre d’affaires annuel', fcText(d.chiffreAffairesAnnuel))}</tbody>
        </table>
      )}

      {/* III. IMPÔT FORFAITAIRE ANNUEL A PAYER — as typed on the card. */}
      <SectionTitle>III. Impôt forfaitaire annuel à payer</SectionTitle>
      <table className="w-full border-collapse table-fixed">
        {twoColumns}
        <tbody>{line('Impôt forfaitaire annuel à payer', d ? fcText(d.impotForfaitaireAnnuel) : '—', true)}</tbody>
      </table>

      {/* IV. MODE DE PAIEMENT — the method chosen on the card and its Montant payé. */}
      <SectionTitle>IV. Mode de paiement</SectionTitle>
      <table className="w-full border-collapse table-fixed">
        {twoColumns}
        <tbody>
          {line('Mode de paiement', v(d?.modePaiement))}
          {line('Montant payé', d ? fcText(d.montantPaye) : '—', true)}
        </tbody>
      </table>

      {/* Place and date, centred, right below the last table — to fill in by
          hand, dotted exactly as on the paper declaration. */}
      <div className="mt-6 flex flex-col items-center">
        <div className="text-xs font-semibold text-ink whitespace-nowrap">
          Fait à………………..………..………., le …………/………….../……..…
        </div>
      </div>
      {/* The company's seal on the left, the signatory centred, the signature on
          the right — then room to stamp and sign before the footer. */}
      <div className="mt-8 grid grid-cols-3 items-baseline gap-x-6">
        <div className="text-xs font-semibold text-ink whitespace-nowrap justify-self-start">Sceau de l’Entreprise</div>
        <div className="text-xs font-semibold text-ink whitespace-nowrap justify-self-center">Nom et qualité du signataire</div>
        <div className="text-xs font-semibold text-ink whitespace-nowrap justify-self-end">Signature</div>
      </div>

      {/* IV. RÉSERVÉ À L'ADMINISTRATION — right at the bottom, as on the other
          declarations: the accountant's quittance (N° and date, Accountant tab →
          "Fill in declaration"), and room for the Cachet de l'Administration. */}
      <ReserveTable
        title="IV. Réservé à l’administration"
        numeroLabel="N° de la Quittance"
        dateLabel="Date de la Quittance"
        numero={p?.numeroQuittance}
        date={p?.dateQuittance}
        paid={!!p}
      />
    </DocFrame>
  );
});
MicroSheet.displayName = 'MicroSheet';

/**
 * "BORDEREAU DE VERSEMENT D'ACOMPTE PROVISIONNEL" for one taxpayer — the same
 * header as the other declarations of this tab (masthead and seal, Service,
 * Numéro de dépôt, the title, the address footer), then I. IDENTIFICATION DU
 * REDEVABLE, II. CALCUL DE L'IMPÔT (Impôt dû au titre de l'exercice précédent,
 * Acompte dû) and III. MODE DE PAIEMENT (Mode de paiement, Montant payé);
 * then "Fait à …, le …/…/…" and Sceau de l'entreprise, Nom et qualité du
 * signataire, Signature; then IV. RÉSERVÉ À L'ADMINISTRATION (N° and Date du
 * récépissé, Cachet).
 */
const AcompteSheet = React.forwardRef<
  HTMLDivElement,
  { taxpayer: Business; declaration: DgiAcompteDeclaration | null; paiement: DgiAcomptePaiement | null }
>(
  ({ taxpayer, declaration: d, paiement: p }, ref) => (
    <DocFrame ref={ref} taxpayer={taxpayer} heading={ACOMPTE_DOC_TITLE}>
      {/* I. IDENTIFICATION DU REDEVABLE — the taxpayer's enrolment, as on the other declarations. */}
      <IdentTable taxpayer={taxpayer} title="I. Identification du redevable" />

      {/* II. CALCUL DE L'IMPÔT — the bordereau's figures, as on its card, one per line:
          the label, then its amount beside it: (1), then (2) = 20 % of (1), in FC. */}
      <SectionTitle>II. Calcul de l’impôt</SectionTitle>
      {!d ? (
        <NoDeclaration text="Aucun bordereau ACOMPTE enregistré pour ce contribuable." />
      ) : (
        <table className="w-full border-collapse table-fixed">
          <colgroup>
            <col style={{ width: '30%' }} />
            <col style={{ width: '70%' }} />
          </colgroup>
          <tbody>
            <tr>
              <th scope="row" className={th.replace('align-bottom', 'align-middle')}>
                Impôt dû au titre de l’exercice précédent <span className="normal-case">(1)</span>
              </th>
              <td className={`${td.replace('align-top', 'align-middle')} tabular-nums`}>{fcText(d.impotPrecedent)}</td>
            </tr>
            <tr>
              <th scope="row" className={th.replace('align-bottom', 'align-middle')}>
                Acompte dû <span className="normal-case">(20% de ligne 1)</span>{' '}
                <span className="normal-case">(2)</span>
              </th>
              <td className={`${td.replace('align-top', 'align-middle')} tabular-nums font-bold`}>{fcText(d.acompteDu)}</td>
            </tr>
          </tbody>
        </table>
      )}

      {/* III. MODE DE PAIEMENT — the method chosen on the bordereau and its Montant payé. */}
      <SectionTitle>III. Mode de paiement</SectionTitle>
      <table className="w-full border-collapse table-fixed">
        <colgroup>
          {/* Label as wide as the Calcul de l'impôt table's label column. */}
          <col style={{ width: '30%' }} />
          <col style={{ width: '70%' }} />
        </colgroup>
        <tbody>
          <tr>
            <th scope="row" className={th.replace('align-bottom', 'align-middle')}>
              Mode de paiement
            </th>
            <td className={`${td.replace('align-top', 'align-middle')}`}>{v(d?.modePaiement)}</td>
          </tr>
          <tr>
            <th scope="row" className={th.replace('align-bottom', 'align-middle')}>
              Montant payé
            </th>
            <td className={`${td.replace('align-top', 'align-middle')} tabular-nums font-bold`}>{d ? fcText(d.montantPaye) : '—'}</td>
          </tr>
        </tbody>
      </table>

      {/* Place and date, centred, right below the last table — to fill in by hand,
          dotted exactly as on the paper bordereau. */}
      <div className="mt-6 flex flex-col items-center">
        <div className="text-xs font-semibold text-ink whitespace-nowrap">
          Fait à …………………………….…..., le ……../……../………
        </div>
      </div>
      {/* The company's seal on the left, the signatory centred, the signature on
          the right — then room to stamp and sign before the footer. */}
      <div className="mt-8 grid grid-cols-3 items-baseline gap-x-6">
        <div className="text-xs font-semibold text-ink whitespace-nowrap justify-self-start">Sceau de l’entreprise</div>
        <div className="text-xs font-semibold text-ink whitespace-nowrap justify-self-center">Nom et qualité du signataire</div>
        <div className="text-xs font-semibold text-ink whitespace-nowrap justify-self-end">Signature</div>
      </div>

      {/* IV. RÉSERVÉ À L'ADMINISTRATION — right at the bottom, as on the other
          declarations: the accountant's récépissé (N° and date, Accountant tab →
          "Fill in declaration"), and room for the stamp. */}
      <ReserveTable
        title="IV. Réservé à l’administration"
        numeroLabel="N° du récépissé"
        dateLabel="Date du récépissé"
        numero={p?.numeroRecepisse}
        date={p?.dateRecepisse}
        paid={!!p}
      />
    </DocFrame>
  ),
);
AcompteSheet.displayName = 'AcompteSheet';
