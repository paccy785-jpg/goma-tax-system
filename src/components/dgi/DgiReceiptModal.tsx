import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BadgeCheck, CheckCircle2, Loader2, Monitor, Printer, TriangleAlert, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  isStationOnline,
  PrintJob,
  PrintStation,
  ReceiptLine,
  sendPrintJob,
  subscribeToPrintJob,
  subscribeToPrintStations,
} from '../../services/printService';
import { moisLabel, type DgiCalculImpot, type MontantDevise } from '../../services/dgiCalculImpotService';
import { montantsPayesOf, type DgiDeclaration } from '../../services/dgiDeclarationService';
import { amountInFrenchWords, USD_LABELS, type FrenchCurrencyLabels } from '../../utils/frenchNumber';
import { formatMontant } from './DgiCalculImpotView';
import { Button } from '../ui';
import { DepartementFinancesSeal } from '../DepartementFinancesSeal';
import { printOnePage } from '../../utils/printOnePage';
import type { PublicReceiptContent } from '../../services/publicReceiptService';
import { ReceiptQrBlock, useReceiptQr } from '../receipts/ReceiptQr';

const IMPOT = 'Impôts professionnel et exceptionnel sur les rémunérations (IPR / IER)';

const CDF_LABELS: FrenchCurrencyLabels = {
  singular: 'franc congolais',
  plural: 'francs congolais',
  centSingular: 'centime',
  centPlural: 'centimes',
};

/** yyyy-mm-dd → dd/mm/yyyy, without going through a time zone. */
const frDay = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.split('-').reverse().join('/') : d || '—');
const frDateTime = (iso?: string) =>
  iso
    ? `${new Date(iso).toLocaleDateString('fr-FR')} à ${new Date(iso).toLocaleTimeString('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
      })}`
    : '—';
const capFirst = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const enLettres = (m: MontantDevise) =>
  capFirst(amountInFrenchWords(m.montant, m.devise === 'CDF' ? CDF_LABELS : USD_LABELS));

/** The declaration a payment settles, for the receipt's "Déclaration" line. */
const declarationLabel = (d: DgiDeclaration, calculs: DgiCalculImpot[]) => {
  const c = d.calculId
    ? calculs.find((x) => x.id === d.calculId)
    : calculs
        .filter((x) => x.contribuableId === d.contribuableId)
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))[0];
  return c ? `Salaires du mois de ${moisLabel(c.salairesMois)} ${c.annee}` : '—';
};

const RECEIPT_NOTE =
  'Ce reçu atteste du paiement ci-dessus, enregistré par le comptable. Un paiement enregistré ne peut être ni modifié ni annulé.';

/**
 * The receipt's public page — the same lines as the receipt on screen and on
 * paper — opened by scanning its QR code. Kept in the DGI database.
 */
/**
 * Everything a DGI payment receipt shows — the same on screen, on paper, on the
 * T6 and on its public page. The IPR receipt (iprReceiptModel) and the
 * receipts of the other taxes (dgiTaxReceipts.ts) each build one; the layout,
 * the printing and the QR code are shared.
 */
export interface DgiReceiptModel {
  /** The receipt's key for its public page (publicReceiptIndex), for good. */
  key: string;
  /** The receipt's number as its public page records it. */
  receiptNumber: string;
  /** The number line under the title, e.g. "Quittance N° 12749". */
  numberLine: string;
  /** The date under the number line. */
  dateLine: string;
  /** The receipt's lines, label and value ("Impôt", "Contribuable"…). */
  rows: { label: string; value: string; mono?: boolean }[];
  /** Montant payé, one per currency (never added together). */
  montants: MontantDevise[];
  /** How an amount is written; the IPR receipt's own formatting when absent. */
  amountText?: (m: MontantDevise) => string;
}

/** An amount as the receipt writes it. */
const amountOf = (m: DgiReceiptModel, x: MontantDevise) => (m.amountText ? m.amountText(x) : formatMontant(x));

/** The IPR payment receipt — unchanged since it was the only DGI receipt. */
export function iprReceiptModel(d: DgiDeclaration, calculs: DgiCalculImpot[]): DgiReceiptModel {
  return {
    key: `dgiPayment_${d.id}`,
    receiptNumber: d.numeroQuittance || d.id,
    numberLine: `Quittance N° ${d.numeroQuittance || '—'}`,
    dateLine: frDay(d.dateQuittance),
    rows: [
      { label: 'Contribuable', value: d.contribuableName || '—' },
      { label: 'Adresse', value: d.contribuableAdresse || '—' },
      { label: 'Impôt', value: IMPOT },
      { label: 'Déclaration', value: declarationLabel(d, calculs) },
      { label: 'Mode de paiement', value: d.modePaiement || '—' },
      { label: 'Date', value: frDay(d.date), mono: true },
      { label: 'Qualité', value: d.qualite || '—' },
      { label: 'Date de la quittance', value: frDay(d.dateQuittance), mono: true },
      { label: 'Enregistré le', value: frDateTime(d.createdAt), mono: true },
      { label: 'Enregistré par', value: d.createdByName || '—' },
    ],
    montants: montantsPayesOf(d, calculs),
  };
}

/** What the receipt's public page shows — the same lines as the receipt. */
export function receiptModelContent(m: DgiReceiptModel): PublicReceiptContent {
  return {
    receiptNumber: m.receiptNumber,
    numberLine: m.numberLine,
    title: 'Reçu de paiement',
    dateLine: m.dateLine,
    office: 'Direction Provinciale des Impôts/DPI-NK',
    statusLine: '',
    rows: m.rows.map(({ label, value }) => ({ label, value })),
    amounts: m.montants.length
      ? m.montants.map((x) => ({ amount: amountOf(m, x), words: enLettres(x) }))
      : [{ amount: '—', words: '' }],
    note: RECEIPT_NOTE,
    voided: false,
  };
}

/**
 * The receipt as the T6 prints it — the same content as on screen, line by
 * line, laid out by the T6 for its paper width (as the DPRNK receipts). With
 * `qrUrl`, the QR code of the receipt's public page closes the receipt.
 */
export function receiptModelLines(m: DgiReceiptModel, qrUrl?: string): ReceiptLine[] {
  return [
    { k: 'text', text: 'RÉPUBLIQUE DÉMOCRATIQUE DU CONGO', align: 'center', bold: true },
    { k: 'text', text: 'Département des Finances', align: 'center', bold: true },
    { k: 'seal' },
    { k: 'text', text: 'Coordination Provinciale des Finances du Nord-Kivu (CPF-NK)', align: 'center' },
    { k: 'text', text: 'Direction Provinciale des Impôts/DPI-NK', align: 'center' },
    { k: 'rule' },
    { k: 'text', text: 'REÇU DE PAIEMENT', align: 'center', bold: true, size: 2 },
    { k: 'text', text: m.numberLine, align: 'center', bold: true },
    { k: 'text', text: m.dateLine, align: 'center' },
    { k: 'rule' },
    ...m.rows.map<ReceiptLine>((r) => ({ k: 'pair', label: r.label, value: r.value, ...(r.label === 'Contribuable' ? { bold: true } : {}) })),
    { k: 'rule' },
    { k: 'text', text: 'MONTANT PAYÉ', align: 'center', bold: true },
    ...m.montants.flatMap<ReceiptLine>((x) => [
      { k: 'text', text: amountOf(m, x), align: 'center', bold: true, size: 2 },
      { k: 'text', text: `En toutes lettres : ${enLettres(x)}`, align: 'center' },
    ]),
    ...(m.montants.length === 0 ? [{ k: 'text', text: '—', align: 'center' } as ReceiptLine] : []),
    { k: 'rule' },
    { k: 'text', text: RECEIPT_NOTE },
    ...(qrUrl
      ? ([
          { k: 'space' },
          { k: 'qr', text: qrUrl },
          { k: 'text', text: 'Scannez pour vérifier ce reçu', align: 'center' },
        ] as ReceiptLine[])
      : []),
  ];
}

/** The IPR receipt's public page content (kept for callers of the former API). */
export function dgiReceiptContent(d: DgiDeclaration, calculs: DgiCalculImpot[]): PublicReceiptContent {
  return receiptModelContent(iprReceiptModel(d, calculs));
}

/** The IPR receipt as the T6 prints it (kept for callers of the former API). */
export function dgiReceiptLines(d: DgiDeclaration, calculs: DgiCalculImpot[], qrUrl?: string): ReceiptLine[] {
  return receiptModelLines(iprReceiptModel(d, calculs), qrUrl);
}

/**
 * The T6 picked last on this computer for DGI receipts. Not the DPRNK key:
 * the DGI portal has its own print stations, and sharing the key made each
 * portal forget the other's choice whenever both were used on one computer.
 */
const STATION_PREF = 'goma_receipt_print_station_dgi';
const readStationPref = () => {
  try {
    return localStorage.getItem(STATION_PREF) || '';
  } catch {
    return '';
  }
};
const writeStationPref = (id: string) => {
  try {
    localStorage.setItem(STATION_PREF, id);
  } catch {
    /* per-browser convenience only */
  }
};

const JOB_STATUS: Record<PrintJob['status'], string> = {
  pending: 'Envoyé — en attente du T6…',
  printing: 'Impression en cours sur le T6…',
  printed: 'Reçu imprimé sur le T6.',
  failed: 'Le T6 n’a pas pu imprimer',
};

/**
 * The receipt of a payment recorded on the DGI Accountant tab — of any tax:
 * an IPR payment (`payment`) or the receipt of another tax's payment
 * (`receipt`, see dgiTaxReceipts.ts). On screen, on this computer's printer,
 * or on a T6 running the "DGI T6 Print Station" app (the DGI portal's own
 * print stations), always with the QR code of its public page. Read-only: a
 * recorded payment cannot be changed.
 */
export const DgiReceiptModal: React.FC<{
  payment?: DgiDeclaration | null;
  calculs?: DgiCalculImpot[];
  /** The receipt of a TVA, IBP, IBP-PE, ACOMPTE, SOLDE IBP-PE or IBP-MICRO payment. */
  receipt?: DgiReceiptModel | null;
  onClose: () => void;
}> = ({ payment, calculs = [], receipt, onClose }) => {
  const sheetRef = useRef<HTMLDivElement>(null);
  const { userProfile } = useAuth();

  const model: DgiReceiptModel | null = receipt ?? (payment ? iprReceiptModel(payment, calculs) : null);
  const open = !!model;
  const modelKey = model?.key || '';

  // The QR code: the link to this receipt's public page.
  const qr = useReceiptQr(model ? model.key : null, model ? receiptModelContent(model) : null);

  const [stations, setStations] = useState<PrintStation[]>([]);
  const [stationId, setStationId] = useState<string>(readStationPref);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!open) return;
    const unsub = subscribeToPrintStations(setStations);
    const tick = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => {
      unsub();
      window.clearInterval(tick);
    };
  }, [open]);
  const station = useMemo(() => {
    const picked = stations.find((s) => s.id === stationId);
    if (picked) return picked;
    return stations.find((s) => isStationOnline(s, now)) || stations[0] || null;
  }, [stations, stationId, now]);
  const online = station ? isStationOnline(station, now) : false;

  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<PrintJob | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  useEffect(() => {
    if (!jobId) return;
    return subscribeToPrintJob(jobId, setJob);
  }, [jobId]);
  useEffect(() => {
    setJobId(null);
    setJob(null);
    setSendError('');
  }, [modelKey]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!model) return null;
  // The number as shown in the header and printed under the QR code.
  const number = model.numberLine.replace(/^.*?N°\s*/, '') || '—';
  const montants = model.montants;

  const printOnT6 = async () => {
    if (!station || !userProfile || sending) return;
    setSending(true);
    setSendError('');
    setJob(null);
    try {
      // The QR code goes on the paper too; a receipt whose page could not be
      // created still prints, without it.
      const qrUrl = qr.url || (await qr.ensure().catch(() => ''));
      const id = await sendPrintJob({
        station,
        title: `Reçu DGI ${number}`,
        lines: receiptModelLines(model, qrUrl),
        source: { kind: 'dgiPaymentReceipt', ref: number },
        actor: { uid: userProfile.uid, displayName: userProfile.displayName },
      });
      setJobId(id);
    } catch (err) {
      console.warn('[Print] Could not send the DGI receipt to the T6:', err);
      setSendError('Le reçu n’a pas pu être envoyé au T6. Vérifiez la connexion, puis réessayez.');
    } finally {
      setSending(false);
    }
  };
  const busy = sending || job?.status === 'pending' || job?.status === 'printing';
  const print = () => printOnePage(sheetRef.current, { layoutWidth: 720, title: `Reçu ${number}` });

  const row = (label: string, value: React.ReactNode, mono = false) => (
    <tr className="border-b border-slate-200 last:border-0">
      <th scope="row" className="w-[38%] py-2 pr-3 text-left align-top text-[12px] font-semibold text-slate-500">
        {label}
      </th>
      <td className={`py-2 text-[13px] font-semibold text-slate-900 align-top ${mono ? 'font-mono tabular-nums' : ''}`}>
        {value}
      </td>
    </tr>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dgi-rd-title"
        className="bg-surface rounded-2xl border border-line shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden"
      >
        <div className="px-6 py-4 bg-navy text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-1.5 rounded-lg bg-white/15">
              <BadgeCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 id="dgi-rd-title" className="text-base font-bold font-display">
                Reçu de paiement
              </h3>
              <p className="text-xs text-white/70 font-mono truncate">{number}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-1 rounded-md text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-6 overflow-y-auto bg-surface2/40">
          {/* ---- The printable receipt ---- */}
          <div ref={sheetRef} data-no-i18n className="bg-white text-slate-900 rounded-[12px] border border-slate-200 p-6 sm:p-8 font-sans">
            <div className="flex items-start justify-between gap-6">
              <div className="w-max max-w-full flex flex-col items-center text-center">
                <div className="text-[13px] font-bold uppercase tracking-[0.08em] leading-snug">
                  République Démocratique du Congo
                </div>
                <div className="text-[12px] font-semibold uppercase mt-1.5">Département des Finances</div>
                <DepartementFinancesSeal className="w-[100px] h-[100px] mt-1.5 text-slate-900" monogramColor="#D00000" />
                <div className="text-[12px] font-semibold uppercase mt-1.5">
                  Coordination Provinciale des Finances du Nord-Kivu (CPF-NK)
                </div>
                <div className="text-[12px] font-semibold mt-1">Direction Provinciale des Impôts/DPI-NK</div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-[16px] font-black uppercase tracking-[0.06em]">Reçu de paiement</div>
                <div className="text-[13px] font-mono font-bold mt-1">{model.numberLine}</div>
                <div className="text-[12px] text-slate-600 mt-1">{model.dateLine}</div>
              </div>
            </div>

            <table className="w-full mt-5 border-collapse">
              <tbody>
                {model.rows.map((x) => (
                  <React.Fragment key={x.label}>{row(x.label, x.value, x.mono)}</React.Fragment>
                ))}
              </tbody>
            </table>

            <div className="mt-5 rounded-[10px] border-2 border-slate-900 px-4 py-3 space-y-2">
              {montants.length === 0 ? (
                <div className="flex items-baseline justify-between gap-4">
                  <span className="text-[12px] font-bold uppercase tracking-[0.08em]">Montant payé</span>
                  <span className="text-[23px] font-black">—</span>
                </div>
              ) : (
                montants.map((m) => (
                  <div key={m.devise}>
                    <div className="flex items-baseline justify-between gap-4">
                      <span className="text-[12px] font-bold uppercase tracking-[0.08em]">Montant payé</span>
                      <span className="text-[23px] font-black tabular-nums">{amountOf(model, m)}</span>
                    </div>
                    <div className="mt-1 text-[12px] text-slate-700">
                      <span className="font-semibold">En toutes lettres :</span> <span className="italic">{enLettres(m)}</span>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="mt-8 flex items-end justify-between gap-6">
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Ce reçu atteste du paiement ci-dessus, enregistré par le comptable. Un paiement enregistré ne peut être ni
                modifié ni annulé.
              </p>
              <ReceiptQrBlock qrDataUrl={qr.qrDataUrl} error={qr.error} receiptNumber={number} />
            </div>
          </div>
        </div>

        <div className="px-6 py-4 border-t border-line bg-surface2/50 shrink-0 space-y-3">
          {/* Which T6 prints, and whether it is connected — the DGI portal's own T6s. */}
          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            <span className="font-semibold text-muted">Imprimante :</span>
            {stations.length === 0 ? (
              <span className="text-warn font-semibold">
                Aucun T6 connecté — ouvrez l’application « DGI T6 Print Station » sur le T6.
              </span>
            ) : (
              <>
                <select
                  value={station?.id || ''}
                  onChange={(e) => {
                    setStationId(e.target.value);
                    writeStationPref(e.target.value);
                  }}
                  aria-label="Imprimante T6"
                  className="h-8 px-2.5 rounded-[8px] border border-line bg-surface text-[12px] text-ink focus:border-accent focus:outline-none cursor-pointer"
                >
                  {stations.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name || s.id}
                      {isStationOnline(s, now) ? '' : ' (hors ligne)'}
                    </option>
                  ))}
                </select>
                <span className={`inline-flex items-center gap-1.5 font-semibold ${online ? 'text-sage' : 'text-warn'}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${online ? 'bg-sage' : 'bg-warn'}`} />
                  {online ? 'En ligne' : 'Hors ligne — le reçu sortira dès que le T6 sera reconnecté'}
                </span>
              </>
            )}
          </div>

          {(job || sendError) && (
            <div
              role="status"
              className={`flex items-center gap-2 text-[12px] font-semibold ${
                sendError || job?.status === 'failed' ? 'text-danger' : job?.status === 'printed' ? 'text-sage' : 'text-ink'
              }`}
            >
              {sendError || job?.status === 'failed' ? (
                <TriangleAlert className="w-4 h-4 shrink-0" />
              ) : job?.status === 'printed' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
              )}
              <span>
                {sendError ||
                  (job ? `${JOB_STATUS[job.status]}${job.status === 'failed' && job.error ? ` : ${job.error}` : ''}` : '')}
              </span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={onClose}>
              Fermer
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={print}
              icon={<Monitor className="w-3.5 h-3.5" />}
              title="Imprimer sur l’imprimante de cet ordinateur"
            >
              Imprimer sur cet ordinateur
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => void printOnT6()}
              disabled={!station || busy}
              icon={busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
              title={station ? `Imprimer sur ${station.name || station.id}` : 'Aucun T6 connecté'}
            >
              {job?.status === 'printed' || job?.status === 'failed' ? 'Imprimer à nouveau' : 'Imprimer le reçu'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
