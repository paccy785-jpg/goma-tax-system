import React, { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { QrCode } from 'lucide-react';
import { ensurePublicReceipt, type PublicReceiptContent } from '../../services/publicReceiptService';

/**
 * The QR code of a receipt: the link to its public page (see
 * publicReceiptService), drawn as a QR code for the receipt on screen and on
 * paper. `ensure()` resolves to the link, for the T6 print job.
 */
export function useReceiptQr(receiptKey: string | null, content: PublicReceiptContent | null) {
  const [url, setUrl] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [error, setError] = useState('');
  const promiseRef = useRef<Promise<string> | null>(null);
  // The content is rebuilt on every render; only the receipt and whether it
  // is voided decide whether its page must be (re)published.
  const contentRef = useRef(content);
  contentRef.current = content;
  const voided = !!content?.voided;

  useEffect(() => {
    setUrl('');
    setQrDataUrl('');
    setError('');
    const latest = contentRef.current;
    if (!receiptKey || !latest) {
      promiseRef.current = null;
      return;
    }
    let alive = true;
    const pending = ensurePublicReceipt(receiptKey, latest);
    promiseRef.current = pending;
    pending
      .then(async (link) => {
        if (!alive) return;
        setUrl(link);
        const image = await QRCode.toDataURL(link, {
          width: 360,
          margin: 1,
          errorCorrectionLevel: 'M',
          color: { dark: '#0f172a', light: '#ffffff' },
        });
        if (alive) setQrDataUrl(image);
      })
      .catch((err) => {
        console.warn('[Receipt QR] Could not publish the receipt page:', err);
        if (alive) setError('QR code indisponible');
      });
    return () => {
      alive = false;
    };
  }, [receiptKey, voided]);

  /** The receipt's public link, waiting for it if it is still being created. */
  const ensure = useCallback(
    () => promiseRef.current ?? Promise.reject(new Error('No receipt to publish.')),
    []
  );

  return { url, qrDataUrl, error, ensure };
}

/** The QR code block printed on a receipt, with its caption. */
export const ReceiptQrBlock: React.FC<{
  qrDataUrl: string;
  error?: string;
  receiptNumber: string;
  className?: string;
}> = ({ qrDataUrl, error, receiptNumber, className = '' }) => (
  <div className={`flex flex-col items-center shrink-0 ${className}`}>
    <div className="p-1 bg-white rounded-[8px] border border-slate-900">
      {qrDataUrl ? (
        <img src={qrDataUrl} alt={`QR code — reçu ${receiptNumber}`} className="w-[116px] h-[116px] block" />
      ) : (
        <div className="w-[116px] h-[116px] flex items-center justify-center bg-slate-50 text-slate-300">
          <QrCode className="w-9 h-9" />
        </div>
      )}
    </div>
    <span className="mt-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-600 text-center leading-tight">
      {error ? error : 'Scannez pour vérifier'}
    </span>
  </div>
);
