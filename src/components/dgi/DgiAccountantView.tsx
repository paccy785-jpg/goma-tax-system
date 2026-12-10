import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, BadgeCheck, Clock, FilePen, Loader2, Lock, PenLine, Printer, Receipt, Save, Search, X } from 'lucide-react';
import { DgiReceiptModal, type DgiReceiptModel } from './DgiReceiptModal';
import { receiptOfRow } from './dgiTaxReceipts';
import { Button, EmptyState, MetricStrip, PageHeader, Panel, TableSkeleton } from '../ui';
import { TaxpayerSearch } from '../transfer/TaxpayerSearch';
import { useToast } from '../../contexts/ToastContext';
import {
  DGI_MODES_PAIEMENT,
  saveDgiDeclaration,
  type DgiDeclaration,
  type DgiModePaiement,
} from '../../services/dgiDeclarationService';
import type { Business, UserRole } from '../../types';
import { formatMontant } from './DgiCalculImpotView';
import { unsettledCalculs } from '../../utils/dgiRecords';
import { todayDateString } from '../../utils/date';
import { parseFigure } from '../../utils/parseFigure';
import { normalizeReference } from '../../utils/bankReference';
import {
  moisLabel,
  type DgiCalculImpot,
  type MontantDevise,
} from '../../services/dgiCalculImpotService';
import { impotTotalDuOf } from '../../services/dgiDeclarationService';
import {
  confirmDgiPayment,
  type DgiPaymentKind,
} from '../../services/dgiPaymentConfirmationService';
import {
  KIND_INFO,
  KINDS,
  adresseOf,
  useDgiPaymentRows,
  type DgiPaymentRow,
  type RowState,
} from './useDgiPaymentRows';
import {
  FillAcomptePaiementCard,
  FillIbpMicroPaiementCard,
  FillIbpPaiementCard,
  FillIbpPetitesPaiementCard,
  FillSoldeIbpPetitesPaiementCard,
  FillTvaPaiementCard,
  fcText,
} from './DgiTvaIbpPaymentCards';

/** Amounts, one per line ("113 999 FC" / "250$"), or "—". */
const Montants: React.FC<{ list: MontantDevise[] }> = ({ list }) =>
  list.length === 0 ? (
    <>—</>
  ) : (
    <span className="inline-flex flex-col items-end gap-0.5">
      {list.map((m) => (
        <span key={m.devise}>{formatMontant(m)}</span>
      ))}
    </span>
  );

type Actor = { uid: string; displayName: string; role: UserRole };

const inputClass =
  'w-full px-3.5 py-2 bg-surface2 border rounded-[10px] text-xs text-ink placeholder:text-muted focus:border-accent focus:outline-none transition-premium font-sans';

/** yyyy-mm-dd → dd/mm/yyyy, without going through a time zone. */
const frDay = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.split('-').reverse().join('/') : d || '—');

/** An ISO timestamp → dd/mm/yyyy (local day). */
const frStamp = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('fr-FR') : '—');


type StatusFilter = 'pending' | 'toFill' | 'toConfirm' | 'paid' | 'all';
type KindFilter = 'all' | DgiPaymentKind;

const COLS = ['w-[19%]', 'w-[12%]', 'w-[13%]', 'w-[9%]', 'w-[11%]', 'w-[16%]', 'w-[20%]'];
const HEADERS = [
  { label: 'Contribuable' },
  { label: 'Impôt' },
  { label: 'Objet de la déclaration' },
  { label: 'Déclaré le' },
  { label: 'Montant à payer', right: true },
  { label: 'Pièce de paiement' },
  { label: 'Paiement' },
];

/**
 * The Accountant tab of the DGI portal, as on the DPRNK portal: every
 * declaration of the Declarations tab — IPR, TVA, IBP, IBP-PE, ACOMPTE, SOLDE IBP-PE and IBP-MICRO — in one
 * table, each marked with its tax. A declaration not filled yet shows "Fill in
 * declaration" (the accountant records the quittance, récépissé or
 * attestation); once filled, "Confirm payment" (its reference); once
 * confirmed, "Payé" with the reference and the date.
 */
/** The Déclarations subtab: every declaration (IPR, TVA, IBP, IBP-PE, ACOMPTE, SOLDE IBP-PE, IBP-MICRO), to fill in and confirm. */
const DgiAccountantDeclarations: React.FC<{ actor: Actor }> = ({ actor }) => {
  // Filing and confirming a payment are privileged acts. The read-only
  // Auditor may look at the tab but not act — the same rule as on DPRNK.
  const canConfirm = actor.role === 'Admin' || actor.role === 'Supervisor' || actor.role === 'Cashier';

  const {
    taxpayers,
    calculs,
    iprPaiements,
    tvaDecls,
    tvaPaiements,
    ibpDecls,
    ibpPaiements,
    pmeDecls,
    pmePaiements,
    acompteDecls,
    acomptePaiements,
    soldeDecls,
    soldePaiements,
    microDecls,
    microPaiements,
    confirmations,
    rows,
    loading,
    loadError,
  } = useDgiPaymentRows();


  // ── Filters ────────────────────────────────────────────────────────────────
  const [status, setStatus] = useState<StatusFilter>('pending');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [q, setQ] = useState('');
  const fold = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  const counts = useMemo(() => {
    const ofKind = kindFilter === 'all' ? rows : rows.filter((r) => r.kind === kindFilter);
    const n = (s: RowState) => ofKind.filter((r) => r.state === s).length;
    return { toFill: n('toFill'), toConfirm: n('toConfirm'), paid: n('paid'), all: ofKind.length };
  }, [rows, kindFilter]);
  const totals = useMemo(() => {
    const n = (s: RowState) => rows.filter((r) => r.state === s).length;
    return { toFill: n('toFill'), toConfirm: n('toConfirm'), paid: n('paid') };
  }, [rows]);

  const shown = useMemo(() => {
    let list = kindFilter === 'all' ? rows : rows.filter((r) => r.kind === kindFilter);
    if (status === 'pending') list = list.filter((r) => r.state !== 'paid');
    else if (status !== 'all') list = list.filter((r) => r.state === status);
    const words = fold(q.trim()).split(/\s+/).filter(Boolean);
    if (words.length === 0) return list;
    return list.filter((r) => {
      const hay = fold(
        [r.contribuableName, r.contribuableNif, r.objet, r.payment?.piece, r.confirmation?.reference, KIND_INFO[r.kind].code].join(' ')
      );
      return words.every((w) => hay.includes(w));
    });
  }, [rows, kindFilter, status, q]);

  // ── Cards ──────────────────────────────────────────────────────────────────
  const [fillRow, setFillRow] = useState<DgiPaymentRow | null>(null);
  const [confirmRow, setConfirmRow] = useState<DgiPaymentRow | null>(null);
  /** The receipt open on screen — of any tax's recorded payment, with its QR code. */
  const [receipt, setReceipt] = useState<DgiReceiptModel | null>(null);
  const receiptData = { calculs, iprPaiements, tvaPaiements, ibpPaiements, pmePaiements, acomptePaiements, soldePaiements, microPaiements };
  /** References already used, to warn before the database refuses. */
  const usedReferences = useMemo(() => new Set(confirmations.map((c) => c.normalizedReference)), [confirmations]);

  const statusChips: { id: StatusFilter; label: string; count: number }[] = [
    { id: 'pending', label: 'En attente', count: counts.toFill + counts.toConfirm },
    { id: 'toFill', label: 'À remplir', count: counts.toFill },
    { id: 'toConfirm', label: 'À confirmer', count: counts.toConfirm },
    { id: 'paid', label: 'Paiements confirmés', count: counts.paid },
    { id: 'all', label: 'Toutes les déclarations', count: counts.all },
  ];
  const kindChips: { id: KindFilter; label: string; count: number }[] = [
    { id: 'all', label: 'Tous les impôts', count: rows.length },
    ...KINDS.map((k) => ({ id: k as KindFilter, label: KIND_INFO[k].code, count: rows.filter((r) => r.kind === k).length })),
  ];
  const pad = (i: number) => (i === 0 ? 'pl-6 pr-3' : i === HEADERS.length - 1 ? 'pl-3 pr-6' : 'px-3');

  return (
    <div className="space-y-6 font-sans">
      <PageHeader title="Accountant" />

      <MetricStrip
        columns={3}
        className="!mt-0"
        items={[
          {
            label: 'À remplir',
            value: loading ? '…' : totals.toFill.toLocaleString('fr-FR'),
            trendType: totals.toFill > 0 ? 'warn' : 'sage',
            subline: 'Déclarations à remplir par le comptable',
            icon: <FilePen className="w-4 h-4 text-accent" />,
          },
          {
            label: 'À confirmer',
            value: loading ? '…' : totals.toConfirm.toLocaleString('fr-FR'),
            trendType: totals.toConfirm > 0 ? 'warn' : 'sage',
            subline: 'Remplies — paiement à confirmer',
            icon: <Clock className="w-4 h-4 text-warn" />,
          },
          {
            label: 'Paiements confirmés',
            value: loading ? '…' : totals.paid.toLocaleString('fr-FR'),
            trendType: 'sage',
            subline: 'Confirmés avec leur référence',
            icon: <BadgeCheck className="w-4 h-4 text-sage" />,
          },
        ]}
      />

      {/* Search — by taxpayer, NIF, period, payment slip or reference. */}
      <div className="max-w-xl relative">
        <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-faint pointer-events-none" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setQ('')}
          aria-label="Rechercher"
          className="w-full h-11 pl-10 pr-10 rounded-[12px] border border-line bg-surface text-sm text-ink placeholder:text-faint focus:border-accent focus:outline-none transition-premium shadow-xs"
        />
        {q && (
          <button
            type="button"
            onClick={() => setQ('')}
            aria-label="Effacer la recherche"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-muted hover:text-ink hover:bg-surface2 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <Panel
        title="Paiements des déclarations"
        subtitle="IPR, TVA, IBP, IBP-PE, ACOMPTE, SOLDE IBP-PE et IBP-MICRO déclarés — remplissez chaque déclaration, puis confirmez son paiement avec sa référence."
        padding="none"
      >
        <div className="px-6 py-3.5 border-b border-line flex flex-col gap-2.5">
          <div className="flex items-center gap-2 flex-wrap" role="group" aria-label="Paiement">
            {statusChips.map((c) => {
              const on = status === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setStatus(c.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] text-[12px] font-medium transition-premium cursor-pointer ${
                    on ? 'bg-accent text-white font-semibold' : 'bg-surface2 text-muted hover:bg-line hover:text-ink'
                  }`}
                >
                  {c.label}
                  <span className={`text-[11px] font-bold tabular-nums ${on ? 'text-white/80' : 'text-faint'}`}>{c.count}</span>
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2 flex-wrap" role="group" aria-label="Impôt">
            {kindChips.map((c) => {
              const on = kindFilter === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={on}
                  title={c.id === 'all' ? undefined : KIND_INFO[c.id].title}
                  onClick={() => setKindFilter(c.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] text-[12px] font-semibold border transition-premium cursor-pointer ${
                    on ? 'bg-navy text-white border-navy' : 'bg-surface text-muted border-line hover:text-ink'
                  }`}
                  data-no-i18n={c.id === 'all' ? undefined : true}
                >
                  {c.label}
                  <span className={`text-[11px] font-bold tabular-nums ${on ? 'text-white/75' : 'text-faint'}`}>{c.count}</span>
                </button>
              );
            })}
          </div>
        </div>

        {loading ? (
          <TableSkeleton rows={5} cols={7} />
        ) : loadError && rows.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<AlertCircle className="w-5 h-5" />}
              title={loadError}
              description="Vérifiez votre connexion internet, puis rechargez la page."
            />
          </div>
        ) : shown.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={status === 'paid' ? <BadgeCheck className="w-5 h-5" /> : <Clock className="w-5 h-5" />}
              title={
                q.trim()
                  ? 'Aucun résultat'
                  : status === 'paid'
                    ? 'Aucun paiement confirmé'
                    : status === 'all'
                      ? 'Aucune déclaration'
                      : 'Aucun paiement en attente'
              }
              description={
                q.trim()
                  ? `Aucune déclaration ne correspond à « ${q.trim()} ».`
                  : status === 'paid' || status === 'all'
                    ? 'Les déclarations enregistrées dans Declarations apparaîtront ici.'
                    : 'Toutes les déclarations sont remplies et leurs paiements confirmés.'
              }
              actionLabel={q.trim() ? 'Effacer la recherche' : undefined}
              onAction={q.trim() ? () => setQ('') : undefined}
            />
          </div>
        ) : (
          <div className="w-full overflow-x-auto scroll-x-visible">
            <table className="premium-table w-full min-w-[1080px] table-fixed text-left border-collapse font-sans">
              <thead>
                <tr className="border-b border-line bg-surface2/50">
                  {HEADERS.map((h, i) => (
                    <th
                      key={h.label}
                      scope="col"
                      className={`${COLS[i]} ${pad(i)} py-3.5 text-[11px] font-bold uppercase tracking-[0.06em] text-faint align-top ${
                        h.right ? 'text-right' : 'text-left'
                      }`}
                    >
                      {h.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {shown.map((r) => {
                  const info = KIND_INFO[r.kind];
                  return (
                    <tr key={r.key} className="hover:bg-surface2/30 transition-premium align-middle">
                      <td className={`${pad(0)} py-3.5`}>
                        <div className="text-xs font-semibold text-ink break-words" data-no-i18n>
                          {r.contribuableName}
                        </div>
                        <div className="text-[11px] text-muted truncate mt-0.5" title={r.adresse || undefined}>
                          {r.contribuableNif ? `NIF ${r.contribuableNif}` : r.adresse || '—'}
                        </div>
                      </td>
                      <td className={`${pad(1)} py-3.5`}>
                        <span
                          className={`inline-block px-1.5 py-0.5 rounded-[6px] text-[11px] font-bold uppercase tracking-wide ${info.badge}`}
                          title={info.title}
                          data-no-i18n
                        >
                          {info.code}
                        </span>
                        <div className="text-[11px] text-muted mt-1 leading-snug">{info.short}</div>
                      </td>
                      <td className={`${pad(2)} py-3.5`}>
                        <span className="block text-xs text-ink break-words">{r.objet}</span>
                      </td>
                      <td className={`${pad(3)} py-3.5`}>
                        <span className="text-xs font-mono text-ink tabular-nums whitespace-nowrap" data-no-i18n>
                          {frStamp(r.declaredAt)}
                        </span>
                      </td>
                      <td className={`${pad(4)} py-3.5 text-right`}>
                        <span
                          className={`inline-flex flex-col items-end text-sm font-bold tabular-nums whitespace-nowrap ${
                            r.state === 'paid' ? 'text-sage' : 'text-accent-dark'
                          }`}
                          data-no-i18n
                        >
                          {r.amountLines.map((l, i) => (
                            <span key={i}>{l}</span>
                          ))}
                        </span>
                      </td>
                      <td className={`${pad(5)} py-3.5`}>
                        {r.payment ? (
                          <>
                            <div className="text-xs text-ink font-mono break-words">{r.payment.piece}</div>
                            <div className="text-[11px] text-muted mt-0.5">
                              <span data-no-i18n>{frDay(r.payment.pieceDate)}</span>
                              {r.payment.mode && (
                                <>
                                  {' · '}
                                  <span>{r.payment.mode}</span>
                                </>
                              )}
                            </div>
                            {/* The payment's receipt — on screen, this computer or the T6, with its QR code. */}
                            {(() => {
                              const rc = receiptOfRow(r, receiptData);
                              return rc ? (
                                <button
                                  type="button"
                                  onClick={() => setReceipt(rc)}
                                  className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-accent hover:text-accent-dark cursor-pointer"
                                >
                                  <Receipt className="w-3 h-3" />
                                  Reçu
                                </button>
                              ) : null;
                            })()}
                          </>
                        ) : (
                          <span className="text-xs text-faint">—</span>
                        )}
                      </td>
                      <td className={`${pad(6)} py-3.5`}>
                        {r.state === 'paid' && r.confirmation ? (
                          <div className="min-w-0">
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[6px] bg-sage/12 text-sage text-[11px] font-bold uppercase tracking-wide">
                              <BadgeCheck className="w-3 h-3" />
                              Payé
                            </span>
                            <div className="text-[12px] font-mono text-ink truncate mt-1" title={r.confirmation.reference} data-no-i18n>
                              Réf. {r.confirmation.reference}
                            </div>
                            <div className="flex items-center gap-1 text-[11px] text-faint mt-0.5" data-no-i18n>
                              <Lock className="w-2.5 h-2.5" />
                              {frStamp(r.confirmation.confirmedAt)}
                            </div>
                          </div>
                        ) : r.state === 'toConfirm' ? (
                          canConfirm ? (
                            <Button variant="primary" size="sm" icon={<BadgeCheck className="w-3.5 h-3.5" />} onClick={() => setConfirmRow(r)}>
                              Confirm payment
                            </Button>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[6px] bg-warn/10 text-warn text-[11px] font-bold uppercase tracking-wide">
                              <Clock className="w-3 h-3" />
                              À confirmer
                            </span>
                          )
                        ) : canConfirm ? (
                          <Button variant="secondary" size="sm" icon={<PenLine className="w-3.5 h-3.5" />} onClick={() => setFillRow(r)}>
                            Fill in declaration
                          </Button>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[6px] bg-warn/10 text-warn text-[11px] font-bold uppercase tracking-wide">
                            <Clock className="w-3 h-3" />
                            À remplir
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {!canConfirm && <p className="text-[12px] text-faint">Votre rôle consulte les paiements en lecture seule.</p>}

      {/* Receipt of a recorded payment — of any tax, with the QR code of its public page. */}
      <DgiReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />

      {/* "Fill in declaration": the card of the row's tax, opened on its declaration. */}
      {fillRow && canConfirm && fillRow.kind === 'ipr' && (
        <FillDeclarationCard
          taxpayers={taxpayers}
          calculs={calculs}
          rows={iprPaiements}
          actor={actor}
          initialCalcul={fillRow.ipr || null}
          onClose={() => setFillRow(null)}
          onSaved={() => setFillRow(null)}
        />
      )}
      {fillRow && canConfirm && fillRow.kind === 'tva' && (
        <FillTvaPaiementCard
          taxpayers={taxpayers}
          declarations={tvaDecls}
          paiements={tvaPaiements}
          actor={actor}
          initialDeclaration={fillRow.tva || null}
          onClose={() => setFillRow(null)}
        />
      )}
      {fillRow && canConfirm && fillRow.kind === 'ibp' && (
        <FillIbpPaiementCard
          taxpayers={taxpayers}
          declarations={ibpDecls}
          paiements={ibpPaiements}
          actor={actor}
          initialDeclaration={fillRow.ibp || null}
          onClose={() => setFillRow(null)}
        />
      )}
      {fillRow && canConfirm && fillRow.kind === 'ibpPetites' && (
        <FillIbpPetitesPaiementCard
          taxpayers={taxpayers}
          declarations={pmeDecls}
          paiements={pmePaiements}
          actor={actor}
          initialDeclaration={fillRow.ibpPetites || null}
          onClose={() => setFillRow(null)}
        />
      )}
      {fillRow && canConfirm && fillRow.kind === 'acompte' && (
        <FillAcomptePaiementCard
          taxpayers={taxpayers}
          declarations={acompteDecls}
          paiements={acomptePaiements}
          actor={actor}
          initialDeclaration={fillRow.acompte || null}
          onClose={() => setFillRow(null)}
        />
      )}
      {fillRow && canConfirm && fillRow.kind === 'ibpMicro' && (
        <FillIbpMicroPaiementCard
          taxpayers={taxpayers}
          declarations={microDecls}
          paiements={microPaiements}
          actor={actor}
          initialDeclaration={fillRow.ibpMicro || null}
          onClose={() => setFillRow(null)}
        />
      )}
      {fillRow && canConfirm && fillRow.kind === 'soldeIbpPetites' && (
        <FillSoldeIbpPetitesPaiementCard
          taxpayers={taxpayers}
          declarations={soldeDecls}
          paiements={soldePaiements}
          actor={actor}
          initialDeclaration={fillRow.soldeIbpPetites || null}
          onClose={() => setFillRow(null)}
        />
      )}

      {/* "Confirm payment": the row's filled payment, confirmed with its reference. */}
      {confirmRow && canConfirm && (
        <ConfirmDgiPaymentCard
          row={confirmRow}
          actor={actor}
          usedReferences={usedReferences}
          onClose={() => setConfirmRow(null)}
        />
      )}
    </div>
  );
};

/**
 * "Confirm payment" — the same card as on the DPRNK Accountant: the
 * declaration and the payment filled in, the payment's reference, and the
 * accountant's check that the money was received.
 */
const ConfirmDgiPaymentCard: React.FC<{
  row: DgiPaymentRow;
  actor: Actor;
  usedReferences: Set<string>;
  onClose: () => void;
}> = ({ row, actor, usedReferences, onClose }) => {
  const { showToast } = useToast();
  const [reference, setReference] = useState('');
  const [received, setReceived] = useState(false);
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const info = KIND_INFO[row.kind];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !saving && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  const ref = reference.trim();
  const duplicate = !!ref && usedReferences.has(normalizeReference(ref));
  const refError = !ref
    ? 'Saisissez la référence du paiement.'
    : duplicate
      ? 'Cette référence a déjà été utilisée pour un autre paiement.'
      : '';
  const canSave = !refError && received && !saving && !!row.payment;

  const save = async () => {
    setTouched(true);
    if (!canSave || !row.payment) return;
    setSaving(true);
    try {
      const c = await confirmDgiPayment(
        {
          kind: row.kind,
          paymentId: row.payment.id,
          declarationId: row.payment.declarationId,
          contribuableName: row.contribuableName,
          contribuableNif: row.contribuableNif,
          montantText: row.amountLines.join(' · '),
          reference: ref,
        },
        actor
      );
      showToast(
        `Paiement de ${c.montantText} confirmé pour ${c.contribuableName} — réf. ${c.reference}.`,
        'success',
        'Paiement confirmé'
      );
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'La confirmation a échoué.', 'error', 'Échec');
      setSaving(false);
    }
  };

  const line = (label: string, value: React.ReactNode, strong = false) => (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <span className="text-[12px] text-muted shrink-0">{label}</span>
      <span
        className={`text-right min-w-0 break-words ${strong ? 'text-base font-bold text-accent-dark tabular-nums' : 'text-xs text-ink font-semibold'}`}
      >
        {value}
      </span>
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
        aria-labelledby="dgi-confirm-payment-title"
        className="bg-surface rounded-2xl border border-line shadow-2xl w-full max-w-lg overflow-hidden"
      >
        <div className="px-6 py-4 bg-navy text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-lg bg-white/15">
              <BadgeCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 id="dgi-confirm-payment-title" className="text-base font-bold font-display">
                Confirmer le paiement
              </h3>
              <p className="text-xs text-white/70">Vérifiez le paiement puis saisissez sa référence</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Fermer"
            className="p-1 rounded-md text-white/80 hover:text-white hover:bg-white/10 cursor-pointer disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="rounded-[12px] border border-line bg-surface2/40 px-4 py-2 divide-y divide-line">
            {line('Contribuable', <span data-no-i18n>{row.contribuableName}</span>)}
            {row.contribuableNif && line('NIF', <span data-no-i18n>{row.contribuableNif}</span>)}
            {line('Impôt', <span title={info.title}><span data-no-i18n>{info.code}</span> — {info.short}</span>)}
            {line('Objet', row.objet)}
            {row.payment &&
              line(
                'Pièce de paiement',
                <>
                  <span>{row.payment.piece}</span> · <span data-no-i18n>{frDay(row.payment.pieceDate)}</span>
                </>
              )}
            {row.payment?.mode && line('Mode de paiement', row.payment.mode)}
            {line('Montant à payer', <span data-no-i18n>{row.amountLines.join(' · ')}</span>, true)}
          </div>

          <label className="block">
            <span className="block text-xs font-semibold text-ink mb-1.5">Référence du paiement</span>
            <input
              type="text"
              value={reference}
              autoFocus
              autoComplete="off"
              onChange={(e) => setReference(e.target.value)}
              onBlur={() => setTouched(true)}
              disabled={saving}
              className={`w-full h-11 px-3.5 rounded-[10px] border bg-surface text-sm font-mono text-ink focus:outline-none transition-premium ${
                touched && refError ? 'border-danger' : 'border-line focus:border-accent'
              }`}
            />
            {touched && refError && <span className="block mt-1 text-[11px] text-danger">{refError}</span>}
          </label>

          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={received}
              onChange={(e) => setReceived(e.target.checked)}
              disabled={saving}
              className="mt-0.5 w-4 h-4 accent-[oklch(57%_0.16_36)] cursor-pointer"
            />
            <span className="text-xs text-ink leading-relaxed">
              <span>Je confirme que ce paiement a bien été reçu.</span>{' '}
              <span>Une confirmation enregistrée ne peut plus être modifiée ni supprimée.</span>
            </span>
          </label>
        </div>

        <div className="px-6 py-4 border-t border-line bg-surface2/40 flex items-center justify-end gap-3">
          <Button variant="ghost" size="md" onClick={onClose} disabled={saving}>
            Annuler
          </Button>
          <Button
            variant="primary"
            size="md"
            icon={saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <BadgeCheck className="w-4 h-4" />}
            onClick={save}
            disabled={saving || (touched && !canSave)}
          >
            Confirmer le paiement
          </Button>
        </div>
      </div>
    </div>
  );
};

/**
 * Historique des paiements: every payment the accountant recorded on a "Fill
 * in declaration" card — of every tax: IPR, TVA, IBP, IBP-PE, ACOMPTE, SOLDE
 * IBP-PE and IBP-MICRO — one row per payment slip (quittance, récépissé or
 * attestation), newest slip first, with a filter by tax and a search.
 */
const PAYMENT_HEADERS: { label: string; w: string; right?: boolean }[] = [
  { label: 'Impôt', w: 'w-[10%]' },
  { label: 'Pièce de paiement', w: 'w-[12%]' },
  { label: 'Date de la pièce', w: 'w-[9%]' },
  { label: 'Contribuable', w: 'w-[17%]' },
  { label: 'Mode de paiement', w: 'w-[9%]' },
  { label: 'Montant payé', w: 'w-[11%]', right: true },
  { label: 'Enregistré le', w: 'w-[9%]' },
  { label: 'Enregistré par', w: 'w-[9%]' },
  // The receipt: on screen, on this computer's printer, or on the T6.
  { label: 'Action', w: 'w-[14%]', right: true },
];

/**
 * What a list of payments of ONE tax paid, per currency: the IPR in CDF and
 * USD (never added together), every other tax in Congolese francs (FC).
 * Amounts of different taxes are never added together either.
 */
function paidOfKind(kind: DgiPaymentKind, list: DgiPaymentRow[]): { lines: string[]; sansMontant: number } {
  const ofKind = list.filter((r) => r.kind === kind);
  let sansMontant = 0;
  if (kind === 'ipr') {
    let cdf = 0;
    let usd = 0;
    let seen = { cdf: false, usd: false };
    for (const r of ofKind) {
      const ms = (r.paidMontants || []).filter((m) => Number.isFinite(m.montant));
      if (ms.length === 0) sansMontant += 1;
      for (const m of ms) {
        if (m.devise === 'CDF') {
          cdf += m.montant;
          seen.cdf = true;
        } else {
          usd += m.montant;
          seen.usd = true;
        }
      }
    }
    const lines = [
      ...(seen.cdf ? [formatMontant({ montant: Math.round(cdf * 100) / 100, devise: 'CDF' })] : []),
      ...(seen.usd ? [formatMontant({ montant: Math.round(usd * 100) / 100, devise: 'USD' })] : []),
    ];
    return { lines, sansMontant };
  }
  let fc = 0;
  let any = false;
  for (const r of ofKind) {
    if (typeof r.paidFigure === 'number' && Number.isFinite(r.paidFigure)) {
      fc += r.paidFigure;
      any = true;
    } else sansMontant += 1;
  }
  return { lines: any ? [fcText(Math.round(fc * 100) / 100)] : [], sansMontant };
}

/**
 * The Historique des paiements subtab of the Accountant tab (the former
 * Payment History tab): every payment recorded on a "Fill in declaration"
 * card, of every tax, with its receipt.
 */
export const DgiPaymentHistoryView: React.FC = () => {
  const data = useDgiPaymentRows();
  return (
    <div className="space-y-8 font-sans">
      <PageHeader title="Payment History" />
      <PaymentHistory data={data} />
    </div>
  );
};

const PaymentHistory: React.FC<{ data: ReturnType<typeof useDgiPaymentRows> }> = ({ data }) => {
  const { rows, loading, loadError, calculs, iprPaiements, tvaPaiements, ibpPaiements, pmePaiements, acomptePaiements, soldePaiements, microPaiements } = data;
  const receiptData = { calculs, iprPaiements, tvaPaiements, ibpPaiements, pmePaiements, acomptePaiements, soldePaiements, microPaiements };
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  /** The receipt open on screen — of any tax's payment, with its QR code. */
  const [receipt, setReceipt] = useState<DgiReceiptModel | null>(null);
  const fold = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  /** Every recorded payment (filled in, confirmed or not), newest slip first. */
  const payments = useMemo(
    () =>
      rows
        .filter((r) => r.payment)
        .sort(
          (a, b) =>
            (b.payment?.pieceDate || '').localeCompare(a.payment?.pieceDate || '') ||
            (b.payment?.recordedAt || '').localeCompare(a.payment?.recordedAt || ''),
        ),
    [rows],
  );
  const ofKind = useMemo(
    () => (kindFilter === 'all' ? payments : payments.filter((r) => r.kind === kindFilter)),
    [payments, kindFilter],
  );
  const shown = useMemo(() => {
    const words = fold(query.trim()).split(/\s+/).filter(Boolean);
    if (words.length === 0) return ofKind;
    return ofKind.filter((r) => {
      const hay = fold(
        [r.contribuableName, r.contribuableNif, r.adresse, r.payment?.piece, r.payment?.mode, r.objet, KIND_INFO[r.kind].code].join(' '),
      );
      return words.every((w) => hay.includes(w));
    });
  }, [ofKind, query]);

  /**
   * Montant payé — tax by tax (and, for the IPR, currency by currency): the
   * amounts of different taxes are never added together.
   */
  const paidByKind = useMemo(
    () =>
      (kindFilter === 'all' ? KINDS : [kindFilter])
        .map((k) => ({ kind: k, ...paidOfKind(k, ofKind) }))
        .filter((x) => x.lines.length > 0 || x.sansMontant > 0),
    [ofKind, kindFilter],
  );
  const sansMontant = paidByKind.reduce((n, x) => n + x.sansMontant, 0);
  const paidValue =
    paidByKind.length === 0 ? (
      '—'
    ) : kindFilter !== 'all' ? (
      <span className="flex flex-col gap-0.5" data-no-i18n>
        {paidByKind[0].lines.length === 0 ? '—' : paidByKind[0].lines.map((l) => <span key={l}>{l}</span>)}
      </span>
    ) : (
      <span className="flex flex-col gap-1 text-[15px]">
        {paidByKind
          .filter((x) => x.lines.length > 0)
          .map((x) => (
            <span key={x.kind} className="flex items-baseline justify-between gap-3">
              <span className="text-[11px] font-bold uppercase tracking-wide text-muted" data-no-i18n>
                {KIND_INFO[x.kind].code}
              </span>
              <span className="text-right tabular-nums" data-no-i18n>
                {x.lines.join(' · ')}
              </span>
            </span>
          ))}
      </span>
    );

  const kindChips: { id: KindFilter; label: string; count: number }[] = [
    { id: 'all', label: 'Tous les impôts', count: payments.length },
    ...KINDS.map((k) => ({ id: k as KindFilter, label: KIND_INFO[k].code, count: payments.filter((r) => r.kind === k).length })),
  ];
  const td = 'px-4 py-3 align-top text-xs text-ink';

  return (
    <>
      <MetricStrip
        columns={2}
        className="!mt-0"
        items={[
          {
            label: 'Paiements enregistrés',
            value: loading ? '…' : ofKind.length.toLocaleString('fr-FR'),
            trendType: 'muted',
            subline:
              kindFilter === 'all'
                ? 'Quittances, récépissés et attestations enregistrés par le comptable'
                : KIND_INFO[kindFilter].title,
            icon: <Receipt className="w-4 h-4 text-accent" />,
          },
          {
            label: 'Montant payé',
            value: loading ? '…' : paidValue,
            trend: sansMontant > 0 ? `${sansMontant} sans montant` : undefined,
            trendType: 'warn',
            subline: 'Par impôt — les montants de différents impôts ne sont jamais additionnés',
            icon: <Receipt className="w-4 h-4 text-accent" />,
          },
        ]}
      />

      <Panel title="Historique des paiements" padding="none">
        <div className="px-6 py-4 border-b border-line flex flex-col gap-3">
          <div className="relative max-w-md">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-faint pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
              aria-label="Rechercher un paiement"
              autoComplete="off"
              className="w-full h-10 pl-9 pr-3 text-sm rounded-[10px] border border-line bg-surface text-ink focus:border-accent focus:outline-none transition-premium"
            />
          </div>
          <div className="flex items-center gap-2 flex-wrap" role="group" aria-label="Impôt">
            {kindChips.map((c) => {
              const on = kindFilter === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={on}
                  title={c.id === 'all' ? undefined : KIND_INFO[c.id].title}
                  onClick={() => setKindFilter(c.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] text-[12px] font-semibold border transition-premium cursor-pointer ${
                    on ? 'bg-navy text-white border-navy' : 'bg-surface text-muted border-line hover:text-ink'
                  }`}
                  data-no-i18n={c.id === 'all' ? undefined : true}
                >
                  {c.label}
                  <span className={`text-[11px] font-bold tabular-nums ${on ? 'text-white/75' : 'text-faint'}`}>{c.count}</span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="overflow-x-auto scroll-x-visible">
          <table className="premium-table premium-table--grid w-full min-w-[1040px] table-fixed text-left border-collapse font-sans">
            <thead>
              <tr className="border-b border-line bg-surface2/50">
                {PAYMENT_HEADERS.map((h) => (
                  <th
                    key={h.label}
                    scope="col"
                    className={`${h.w} px-4 py-3.5 text-[11px] font-bold uppercase tracking-[0.06em] text-faint align-bottom ${h.right ? 'text-right' : 'text-left'}`}
                  >
                    {h.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                <tr>
                  <td colSpan={PAYMENT_HEADERS.length} className="px-4 py-8 text-center text-xs text-muted">
                    Chargement…
                  </td>
                </tr>
              ) : shown.length === 0 ? (
                <tr>
                  <td colSpan={PAYMENT_HEADERS.length} className="px-4 py-8 text-center text-xs text-muted">
                    {loadError || (query.trim() ? 'Aucun paiement ne correspond à la recherche.' : 'Aucun paiement n’est encore enregistré.')}
                  </td>
                </tr>
              ) : (
                shown.map((r) => {
                  const info = KIND_INFO[r.kind];
                  const p = r.payment!;
                  const rc = receiptOfRow(r, receiptData);
                  return (
                    <tr key={r.key} className="hover:bg-surface2/30 transition-premium">
                      <td className={td}>
                        <span
                          className={`inline-block px-1.5 py-0.5 rounded-[6px] text-[11px] font-bold uppercase tracking-wide ${info.badge}`}
                          title={info.title}
                          data-no-i18n
                        >
                          {info.code}
                        </span>
                        <div className="text-[11px] text-muted mt-1 leading-snug break-words">{r.objet}</div>
                      </td>
                      <td className={td}>
                        {/* "Quittance n°" above its number, so the number never breaks. */}
                        {(() => {
                          const m = (p.piece || '').match(/^(.*?n°)\s*(.+)$/);
                          return m ? (
                            <>
                              <div className="text-[11px] text-muted">{m[1]}</div>
                              <div className="font-mono tabular-nums font-semibold break-all" data-no-i18n>
                                {m[2]}
                              </div>
                            </>
                          ) : (
                            <span className="font-mono tabular-nums font-semibold break-words">{p.piece || '—'}</span>
                          );
                        })()}
                      </td>
                      <td className={`${td} font-mono tabular-nums whitespace-nowrap`} data-no-i18n>
                        {frDay(p.pieceDate)}
                      </td>
                      <td className={td}>
                        <div className="font-semibold break-words" data-no-i18n>
                          {r.contribuableName || '—'}
                        </div>
                        <div className="text-[11px] text-muted mt-0.5 break-words">{r.adresse || '—'}</div>
                      </td>
                      <td className={td}>{p.mode || '—'}</td>
                      <td className={`${td} text-right tabular-nums font-semibold whitespace-nowrap`} data-no-i18n>
                        {r.kind === 'ipr' ? (
                          <Montants list={r.paidMontants || []} />
                        ) : typeof r.paidFigure === 'number' && Number.isFinite(r.paidFigure) ? (
                          fcText(r.paidFigure)
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className={`${td} font-mono tabular-nums whitespace-nowrap`} data-no-i18n>
                        {frStamp(p.recordedAt)}
                      </td>
                      <td className={`${td} break-words`}>{p.recordedBy || '—'}</td>
                      <td className="pl-2 pr-4 py-3 align-top text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => rc && setReceipt(rc)}
                          disabled={!rc}
                          title={rc ? undefined : 'Pièce sans numéro — aucun reçu à imprimer'}
                          icon={<Printer className="w-3.5 h-3.5" />}
                          className="whitespace-nowrap"
                        >
                          View receipt
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Panel>

      {/* Receipt of the payment — any tax, on screen, this computer, or the T6, with its QR code. */}
      <DgiReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />
    </>
  );
};

/**
 * The "Fill in declaration" card, top to bottom: Contribuable (search of the
 * registered taxpayers), Mode de paiement (Espèces), Date, Qualité, Numéro de
 * la quittance, Date de la quittance.
 */
const FillDeclarationCard: React.FC<{
  taxpayers: Business[];
  calculs: DgiCalculImpot[];
  /** Payments already recorded — a quittance number pays one declaration. */
  rows: DgiDeclaration[];
  actor: Actor;
  /** The declaration whose row button opened the card: its taxpayer and itself come pre-selected. */
  initialCalcul?: DgiCalculImpot | null;
  onClose: () => void;
  onSaved: () => void;
}> = ({ taxpayers, calculs, rows, actor, initialCalcul, onClose, onSaved }) => {
  const [contribuable, setContribuable] = useState<Business | null>(() =>
    initialCalcul
      ? taxpayers.find((b) => b.id === initialCalcul.contribuableId) ||
        // The registry may not have loaded yet, or no longer lists the
        // taxpayer: the row's declaration still names them.
        ({
          id: initialCalcul.contribuableId,
          businessName: initialCalcul.contribuableName,
          nif: initialCalcul.contribuableNif,
        } as Business)
      : null,
  );
  // Once the registry arrives, use the taxpayer's full record (its address).
  useEffect(() => {
    if (!contribuable || taxpayers.includes(contribuable)) return;
    const full = taxpayers.find((b) => b.id === contribuable.id);
    if (full) setContribuable(full);
  }, [taxpayers, contribuable]);
  const [modePaiement, setModePaiement] = useState<DgiModePaiement | ''>('Espèces');
  /**
   * The tax declaration (Calcul d'impôt) this payment settles: the taxpayer's
   * most recent one unless another is chosen. Its "Impôt total dû" is the
   * Montant payé.
   */
  const [calculId, setCalculId] = useState(initialCalcul?.id || '');
  const mesCalculs = useMemo(
    () =>
      contribuable
        ? // A calculation already settled by a payment — including one settled
          // by a payment saved before payments were linked — is not offered
          // again: settling it twice would collect the tax twice.
          unsettledCalculs(
            calculs
              .filter((c) => c.contribuableId === contribuable.id)
              .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
            rows
          )
        : [],
    [calculs, contribuable, rows],
  );
  // The declaration chosen (or the one whose row opened the card) — never
  // silently another one: if it gets settled meanwhile (by a colleague), the
  // card says so instead of moving the payment to a different period.
  const calcul = calculId ? mesCalculs.find((c) => c.id === calculId) || null : mesCalculs[0] || null;
  const chosenGone = !!calculId && !calcul && !!contribuable;
  const montantPaye = calcul ? impotTotalDuOf(calcul) : [];
  const [date, setDate] = useState('');
  const [qualite, setQualite] = useState('');
  const [numeroQuittance, setNumeroQuittance] = useState('');
  const [dateQuittance, setDateQuittance] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const clearErr = (k: string) =>
    setErrors((e) => {
      if (!e[k]) return e;
      const n = { ...e };
      delete n[k];
      return n;
    });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  const save = async () => {
    if (saving) return;
    const e: Record<string, string> = {};
    if (!contribuable) e.contribuable = 'Choisissez le contribuable.';
    if (!modePaiement) e.modePaiement = 'Choisissez le mode de paiement.';
    if (contribuable && !calcul) {
      // The taxpayer may have calculations that are all settled already — that
      // is a different answer from "no calculation recorded".
      const hasAny = calculs.some((c) => c.contribuableId === contribuable.id);
      e.calcul = chosenGone
        ? 'Cette déclaration vient d’être réglée par un autre paiement. Choisissez-en une autre.'
        : hasAny
          ? 'Toutes les déclarations de ce contribuable sont déjà réglées.'
          : 'Ce contribuable n’a aucune déclaration enregistrée (onglet Declarations).';
    }
    if (!date) e.date = 'Saisissez la date.';
    else if (date > todayDateString()) e.date = 'La date ne peut pas être dans le futur.';
    if (!qualite.trim()) e.qualite = 'Saisissez la qualité.';
    if (!numeroQuittance.trim()) {
      e.numeroQuittance = 'Saisissez le numéro de la quittance.';
    } else {
      // A quittance number pays one declaration — the same guard as the
      // note de perception payments: the same number, however it is spelled,
      // cannot be recorded twice.
      const quittance = numeroQuittance.trim().replace(/\s+/g, ' ').toUpperCase();
      const taken = rows.some((d) => (d.numeroQuittance || '').trim().replace(/\s+/g, ' ').toUpperCase() === quittance);
      if (taken) e.numeroQuittance = 'Ce numéro de quittance a déjà été utilisé pour un autre paiement.';
    }
    if (!dateQuittance) e.dateQuittance = 'Saisissez la date de la quittance.';
    else if (dateQuittance > todayDateString()) {
      e.dateQuittance = 'La date de la quittance ne peut pas être dans le futur.';
    }
    setErrors(e);
    if (Object.keys(e).length > 0 || !contribuable || !modePaiement || !calcul) {
      setFormError('Corrigez les champs signalés en rouge.');
      return;
    }
    setFormError('');
    setSaving(true);
    try {
      await saveDgiDeclaration(
        {
          contribuableId: contribuable.id,
          contribuableName: contribuable.businessName || '',
          contribuableNif: contribuable.nif || '',
          contribuableAdresse: adresseOf(contribuable),
          modePaiement,
          calculId: calcul.id,
          montantPaye,
          date,
          qualite,
          numeroQuittance,
          dateQuittance,
        },
        actor,
      );
      onSaved();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'L’enregistrement a échoué. Réessayez.');
      setSaving(false);
    }
  };

  const border = (k: string) => (errors[k] ? 'border-danger' : 'border-line');
  const fieldError = (k: string) => (errors[k] ? <p className="mt-1 text-[11px] text-danger">{errors[k]}</p> : null);
  const label = (htmlFor: string, text: string) => (
    <label htmlFor={htmlFor} className="block text-xs font-semibold text-ink mb-1">
      {text}
    </label>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy/60 backdrop-blur-xs"
      onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}
    >
      <div className="bg-surface rounded-[18px] border border-line shadow-2xl w-full max-w-xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="shrink-0 px-6 py-4.5 border-b border-line flex items-center justify-between gap-3 bg-surface">
          <div className="min-w-0">
            <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent font-sans">Accountant</span>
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

        {/* Body */}
        <div className="flex-1 min-h-0 scroll-y-smooth">
          <fieldset disabled={saving} className="p-6 space-y-4 min-w-0">
            {/* 1. Contribuable — opens the registered taxpayers on focus. */}
            <TaxpayerSearch
              id="dgi-decl-contribuable"
              label="Contribuable"
              hint="Cliquez pour voir les contribuables enregistrés, ou tapez un nom, un NIF ou une commune"
              taxpayers={taxpayers}
              value={contribuable}
              onChange={(b) => {
                setContribuable(b);
                setCalculId('');
                clearErr('contribuable');
                clearErr('calcul');
              }}
              error={errors.contribuable}
              showAllOnFocus
            />

            {/* 2. Mode de paiement — Espèces only. */}
            <div>
              {label('dgi-decl-mode', 'Mode de paiement')}
              <select
                id="dgi-decl-mode"
                value={modePaiement}
                onChange={(e) => {
                  setModePaiement(e.target.value as DgiModePaiement | '');
                  clearErr('modePaiement');
                }}
                className={`${inputClass} ${border('modePaiement')} cursor-pointer`}
              >
                {DGI_MODES_PAIEMENT.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              {fieldError('modePaiement')}
            </div>

            {/* Déclaration payée — the taxpayer's tax declarations (Calcul
                d'impôt); Montant payé is its Impôt total dû, filled in for you. */}
            <div>
              {label('dgi-decl-calcul', 'Déclaration')}
              <select
                id="dgi-decl-calcul"
                value={calcul?.id || (chosenGone ? '__gone' : '')}
                onChange={(e) => {
                  setCalculId(e.target.value);
                  clearErr('calcul');
                }}
                disabled={!contribuable || mesCalculs.length === 0}
                className={`${inputClass} ${border('calcul')} cursor-pointer disabled:cursor-not-allowed disabled:text-muted`}
              >
                {!contribuable ? (
                  <option value="">Choisir le contribuable d’abord</option>
                ) : mesCalculs.length === 0 ? (
                  <option value="">Aucune déclaration pour ce contribuable</option>
                ) : (
                  <>
                    {chosenGone && (
                      <option value="__gone" disabled>
                        — Choisir une déclaration —
                      </option>
                    )}
                    {mesCalculs.map((c) => (
                      <option key={c.id} value={c.id}>
                        Salaires du mois de {moisLabel(c.salairesMois)} {c.annee}
                      </option>
                    ))}
                  </>
                )}
              </select>
              {fieldError('calcul') ||
                (chosenGone && (
                  <p className="mt-1 text-[11px] text-danger">
                    Cette déclaration vient d’être réglée par un autre paiement. Choisissez-en une autre.
                  </p>
                ))}
            </div>

            <div>
              {label('dgi-decl-montant', 'Montant payé')}
              <div
                id="dgi-decl-montant"
                aria-readonly="true"
                className={`${inputClass} border-line bg-surface2/60 tabular-nums font-semibold min-h-[34px] flex items-center`}
              >
                {montantPaye.length > 0 ? (
                  <span className="flex flex-wrap gap-x-4">
                    {montantPaye.map((m) => (
                      <span key={m.devise}>{formatMontant(m)}</span>
                    ))}
                  </span>
                ) : (
                  <span className="font-normal text-muted">—</span>
                )}
              </div>
              <p className="mt-1 text-[11px] text-muted">Impôt total dû de la déclaration choisie (onglet Declarations).</p>
            </div>

            {/* 3. Date. */}
            <div>
              {label('dgi-decl-date', 'Date')}
              <input
                id="dgi-decl-date"
                type="date"
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  clearErr('date');
                }}
                className={`${inputClass} ${border('date')} cursor-pointer`}
              />
              {fieldError('date')}
            </div>

            {/* 4. Qualité. */}
            <div>
              {label('dgi-decl-qualite', 'Qualité')}
              <input
                id="dgi-decl-qualite"
                type="text"
                autoComplete="off"
                value={qualite}
                onChange={(e) => {
                  setQualite(e.target.value);
                  clearErr('qualite');
                }}
                className={`${inputClass} ${border('qualite')}`}
              />
              {fieldError('qualite')}
            </div>

            {/* 5. Numéro de la quittance. */}
            <div>
              {label('dgi-decl-numero-quittance', 'Numéro de la quittance')}
              <input
                id="dgi-decl-numero-quittance"
                type="text"
                autoComplete="off"
                value={numeroQuittance}
                onChange={(e) => {
                  setNumeroQuittance(e.target.value);
                  clearErr('numeroQuittance');
                }}
                className={`${inputClass} ${border('numeroQuittance')}`}
              />
              {fieldError('numeroQuittance')}
            </div>

            {/* 6. Date de la quittance. */}
            <div>
              {label('dgi-decl-date-quittance', 'Date de la quittance')}
              <input
                id="dgi-decl-date-quittance"
                type="date"
                value={dateQuittance}
                onChange={(e) => {
                  setDateQuittance(e.target.value);
                  clearErr('dateQuittance');
                }}
                className={`${inputClass} ${border('dateQuittance')} cursor-pointer`}
              />
              {fieldError('dateQuittance')}
            </div>
          </fieldset>
        </div>

        {/* Footer */}
        <div className="shrink-0 px-6 py-3.5 border-t border-line bg-surface2/40 flex items-center justify-between gap-3">
          <div className="min-w-0 text-[12px]">
            {formError ? (
              <span className="inline-flex items-center gap-1.5 text-danger font-semibold">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                {formError}
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <Button variant="ghost" size="md" onClick={onClose} disabled={saving}>
              Annuler
            </Button>
            <Button variant="primary" size="md" icon={<Save className="w-4 h-4" />} onClick={save} disabled={saving}>
              {saving ? 'Enregistrement…' : 'Enregistrer'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ── The Accountant tab and its subtabs ───────────────────────────────────────

/** Subtabs of the Accountant tab — as on the DPRNK portal's Accountant. */
export type DgiAccountantSubTab = 'declarations' | 'payments';

const ACCOUNTANT_SUBTABS: { id: DgiAccountantSubTab; label: string; hint: string }[] = [
  { id: 'declarations', label: 'Déclarations', hint: 'Paiements des déclarations IPR, TVA, IBP, IBP-PE, ACOMPTE, SOLDE IBP-PE et IBP-MICRO' },
  // Payment History — formerly its own tab, right below Accountant.
  { id: 'payments', label: 'Historique des paiements', hint: 'Encaissements et reçus officiels' },
];

/** Same segmented control as the DPRNK Accountant's subtabs. */
const AccountantSubTabs: React.FC<{
  active: DgiAccountantSubTab;
  onChange: (id: DgiAccountantSubTab) => void;
  tabs: DgiAccountantSubTab[];
}> = ({ active, onChange, tabs }) => (
  <div
    role="tablist"
    aria-label="Sections du comptable"
    className="inline-flex items-center gap-1 p-1 rounded-[12px] bg-surface2 border border-line"
  >
    {ACCOUNTANT_SUBTABS.filter((tab) => tabs.includes(tab.id)).map((tab) => {
      const isActive = tab.id === active;
      return (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={isActive}
          title={tab.hint}
          onClick={() => onChange(tab.id)}
          className={`px-4 py-2 rounded-[9px] text-xs font-semibold transition-premium cursor-pointer whitespace-nowrap ${
            isActive
              ? 'bg-surface text-accent shadow-[0_2px_8px_oklch(20%_0.03_260/0.08)] border border-accent/20'
              : 'text-muted hover:text-ink border border-transparent'
          }`}
        >
          {tab.label}
        </button>
      );
    })}
  </div>
);

/**
 * The Accountant tab of the DGI portal: Déclarations (fill in and confirm the
 * payments of the four taxes) and, for whoever may see it, Historique des
 * paiements — the former Payment History tab, now a subtab as on DPRNK.
 */
export const DgiAccountantView: React.FC<{
  actor: Actor;
  /** Whether the role may see Historique des paiements (the "payments" permission). */
  canSeePayments?: boolean;
  /** The subtab to open on (anything navigating to 'payments' opens 'payments'). */
  initialSubTab?: DgiAccountantSubTab;
}> = ({ actor, canSeePayments = false, initialSubTab }) => {
  const tabs: DgiAccountantSubTab[] = canSeePayments ? ['declarations', 'payments'] : ['declarations'];
  const [chosenSubTab, setSubTab] = useState<DgiAccountantSubTab>(initialSubTab ?? 'declarations');
  const subTab: DgiAccountantSubTab = tabs.includes(chosenSubTab) ? chosenSubTab : 'declarations';

  return (
    <>
      {tabs.length > 1 && (
        <div className="mb-6">
          <AccountantSubTabs active={subTab} onChange={setSubTab} tabs={tabs} />
        </div>
      )}
      {subTab === 'payments' ? <DgiPaymentHistoryView /> : <DgiAccountantDeclarations actor={actor} />}
    </>
  );
};
