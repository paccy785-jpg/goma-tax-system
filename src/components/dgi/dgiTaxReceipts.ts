import type { DgiPaymentKind } from '../../services/dgiPaymentConfirmationService';
import type { DgiDeclaration } from '../../services/dgiDeclarationService';
import type { DgiCalculImpot } from '../../services/dgiCalculImpotService';
import { KIND_INFO, type DgiPaymentData, type DgiPaymentRow } from './useDgiPaymentRows';
import { iprReceiptModel, type DgiReceiptModel } from './DgiReceiptModal';
import { fcText } from './DgiTvaIbpPaymentCards';

/**
 * Receipts of the DGI payments other than the IPR — TVA, IBP, IBP-PE,
 * ACOMPTE, SOLDE IBP-PE and IBP-MICRO — each one the same receipt as the IPR
 * one (DgiReceiptModal): on screen, on paper, on the T6, with the QR code of
 * its public page (https://goma-recus.vercel.app/r/<token>?db=dgi).
 *
 * The public page of a receipt is keyed `<prefix><paymentId>`; the Firestore
 * rules (publicReceiptRecordExists in firestore.dgi.rules) publish a page only
 * for a payment that exists in that tax's own payments collection.
 */
export const DGI_RECEIPT_KEY_PREFIX: Record<Exclude<DgiPaymentKind, 'ipr'>, string> = {
  tva: 'dgiTvaPayment_',
  ibp: 'dgiIbpPayment_',
  ibpPetites: 'dgiIbpPetitesPayment_',
  acompte: 'dgiAcomptePayment_',
  soldeIbpPetites: 'dgiSoldeIbpPetitesPayment_',
  ibpMicro: 'dgiIbpMicroPayment_',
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

/** The recorded payment behind a row, as its tax's payments collection holds it. */
function paymentRecordOf(
  row: DgiPaymentRow,
  data: Pick<DgiPaymentData, 'tvaPaiements' | 'ibpPaiements' | 'pmePaiements' | 'acomptePaiements' | 'soldePaiements' | 'microPaiements'>,
): { createdAt?: string; createdByName?: string } | undefined {
  const id = row.payment?.id;
  if (!id) return undefined;
  const lists: Record<Exclude<DgiPaymentKind, 'ipr'>, { id: string; createdAt?: string; createdByName?: string }[]> = {
    tva: data.tvaPaiements,
    ibp: data.ibpPaiements,
    ibpPetites: data.pmePaiements,
    acompte: data.acomptePaiements,
    soldeIbpPetites: data.soldePaiements,
    ibpMicro: data.microPaiements,
  };
  return row.kind === 'ipr' ? undefined : lists[row.kind].find((p) => p.id === id);
}

/**
 * "Quittance n° Q-1", "Récépissé n° R-2", "Attestation n° A-3": the slip's
 * kind, its number, and the label of its date on the receipt.
 */
function slipOf(piece: string): { kind: string; number: string; dateLabel: string } {
  const m = piece.match(/^(\S+)\s+n°\s*(.+)$/i);
  const kind = m ? m[1] : 'Pièce';
  const number = (m ? m[2] : piece).trim();
  const dateLabel = /^quittance$/i.test(kind)
    ? 'Date de la quittance'
    : /^récépissé$/i.test(kind)
      ? 'Date du récépissé'
      : /^attestation$/i.test(kind)
        ? 'Date de dépôt'
        : 'Date de la pièce';
  return { kind, number, dateLabel };
}

/**
 * The receipt of a row of the Accountant table whose payment is recorded
 * (filled in, confirmed or not) — of any tax: the IPR receipt for an IPR row,
 * else the receipt of its tax. Null when nothing is recorded yet, or when the
 * slip carries no number to print.
 */
export function receiptOfRow(
  row: DgiPaymentRow,
  data: Pick<
    DgiPaymentData,
    'iprPaiements' | 'tvaPaiements' | 'ibpPaiements' | 'pmePaiements' | 'acomptePaiements' | 'soldePaiements' | 'microPaiements'
  > & { calculs: DgiCalculImpot[] },
): DgiReceiptModel | null {
  const p = row.payment;
  if (!p) return null;
  if (row.kind === 'ipr') {
    const d: DgiDeclaration | undefined = data.iprPaiements.find((x) => x.id === p.id);
    return d ? iprReceiptModel(d, data.calculs) : null;
  }
  if (!p.piece || p.piece === '—') return null;
  const slip = slipOf(p.piece);
  const record = paymentRecordOf(row, data);
  const paid = typeof row.paidFigure === 'number' && Number.isFinite(row.paidFigure) ? row.paidFigure : null;
  const numberLine = `${slip.kind} N° ${slip.number}`;
  return {
    key: `${DGI_RECEIPT_KEY_PREFIX[row.kind]}${p.id}`,
    // The slip's kind with its number, so the public page — online or
    // checked offline — names the right slip (not always a quittance).
    receiptNumber: numberLine,
    numberLine,
    dateLine: frDay(p.pieceDate),
    rows: [
      { label: 'Contribuable', value: row.contribuableName || '—' },
      ...(row.contribuableNif ? [{ label: 'NIF', value: row.contribuableNif, mono: true }] : []),
      { label: 'Adresse', value: row.adresse || '—' },
      { label: 'Impôt', value: KIND_INFO[row.kind].title },
      { label: 'Déclaration', value: row.objet || '—' },
      { label: 'Mode de paiement', value: p.mode || '—' },
      { label: slip.dateLabel, value: frDay(p.pieceDate), mono: true },
      { label: 'Enregistré le', value: frDateTime(record?.createdAt), mono: true },
      { label: 'Enregistré par', value: record?.createdByName || '—' },
    ],
    montants: paid === null ? [] : [{ montant: paid, devise: 'CDF' }],
    // In FC to the cent, as the Accountant table shows it.
    amountText: (x) => fcText(x.montant),
  };
}
