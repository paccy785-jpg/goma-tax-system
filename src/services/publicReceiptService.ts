import { doc, getDoc, runTransaction } from 'firebase/firestore';
import * as firebaseConfig from '../firebase/config';

const { db } = firebaseConfig;
// Read through the module namespace: the test suite's stand-in for the
// Firebase config has no portal or auth, and these are only needed when a
// receipt page is actually created.
const activePortal = (): 'dprnk' | 'dgi' => (firebaseConfig.ACTIVE_PORTAL === 'dgi' ? 'dgi' : 'dprnk');
const currentUid = (): string => firebaseConfig.auth?.currentUser?.uid || '';

/**
 * Public receipt links — what the QR code on every receipt opens.
 *
 * Scanning a receipt's QR code opens a public web page (hosted on Vercel, see
 * PUBLIC_RECEIPT_BASE_URL) that shows that one receipt and nothing else. The
 * page reads a copy of the receipt from `publicReceipts/{token}`:
 *
 *  - The token is 128 random bits, so a link cannot be guessed from a receipt
 *    number, and the rules allow reading one document by its token only —
 *    never listing the collection. Holding the printed receipt is what gives
 *    access to its page.
 *  - The copy holds only what is printed on the receipt itself (the same
 *    lines, in the same words), so the page shows exactly the paper receipt.
 *  - `publicReceiptIndex/{receiptKey}` (staff only) remembers the token of
 *    each receipt, so a receipt keeps the same QR code every time it is
 *    shown or printed.
 *
 * Each portal keeps its receipts' copies in its own database; a DGI link
 * carries `?db=dgi` so the page reads the DGI database.
 *
 * Offline: field agents may scan with no internet. The link also carries,
 * after `#o=`, a signed copy of the receipt's key facts (taxpayer, NIF, tax,
 * amount, date, reference), made by the page's signing function
 * (receipt-page/api/sign.mjs) from the stored page. The receipt page, kept on
 * the phone after its first visit, checks that signature offline, so a forged
 * or altered QR code is caught even without a connection.
 */

export const PUBLIC_RECEIPTS_COLLECTION = 'publicReceipts';
export const PUBLIC_RECEIPT_INDEX_COLLECTION = 'publicReceiptIndex';

/** Where the public receipt page is served. */
export const PUBLIC_RECEIPT_BASE_URL = 'https://goma-recus.vercel.app';

export interface PublicReceiptRow {
  label: string;
  value: string;
}

export interface PublicReceiptAmount {
  /** The amount as printed, e.g. "100$". */
  amount: string;
  /** "En toutes lettres" line. */
  words: string;
}

/** What the receipt shows — the same content as the printed receipt. */
export interface PublicReceiptContent {
  receiptNumber: string;
  /** The number as printed under the title, e.g. "N° RD-2026-00003". */
  numberLine: string;
  /** Receipt title, e.g. "Reçu de paiement". */
  title: string;
  /** The date printed under the number. */
  dateLine: string;
  /** The issuing office line of the masthead. */
  office: string;
  /** The status line, e.g. "Paiement confirmé par la banque". */
  statusLine: string;
  rows: PublicReceiptRow[];
  amounts: PublicReceiptAmount[];
  /** The closing statement printed at the bottom. */
  note: string;
  voided: boolean;
  voidReason?: string;
  voidedAt?: string;
}

export interface PublicReceipt extends PublicReceiptContent {
  v: 1;
  portal: 'dprnk' | 'dgi';
  /** The receipt this page shows (the rules check that its record exists). */
  receiptKey: string;
  publishedAt: string;
}

/** 128 random bits, base64url — 22 characters. */
function newToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The public page of a receipt, from its token. */
export function publicReceiptUrl(token: string, portal: 'dprnk' | 'dgi' = activePortal()): string {
  return `${PUBLIC_RECEIPT_BASE_URL}/r/${token}${portal === 'dgi' ? '?db=dgi' : ''}`;
}

/** The token in a scanned public-receipt link, if the text is one. */
export function tokenFromPublicReceiptUrl(text: string): { token: string; portal: 'dprnk' | 'dgi' } | null {
  const m = text.trim().match(/\/r\/([A-Za-z0-9_-]{20,})(?:\?([^#\s]*))?/);
  if (!m) return null;
  const portal = /(?:^|&)db=dgi(?:&|$)/.test(m[2] || '') ? 'dgi' : 'dprnk';
  return { token: m[1], portal };
}

/** Firestore refuses `undefined`; optional fields are left out instead. */
function clean(content: PublicReceiptContent): PublicReceiptContent {
  const out: PublicReceiptContent = {
    receiptNumber: content.receiptNumber,
    numberLine: content.numberLine,
    title: content.title,
    dateLine: content.dateLine,
    office: content.office,
    statusLine: content.statusLine,
    rows: content.rows.map((r) => ({ label: r.label, value: r.value || '—' })),
    amounts: content.amounts.map((a) => ({ amount: a.amount, words: a.words })),
    note: content.note,
    voided: content.voided,
  };
  if (content.voided) {
    out.voidReason = content.voidReason || '';
    out.voidedAt = content.voidedAt || '';
  }
  return out;
}

const urlCache = new Map<string, string>();

/**
 * The link with its signed offline copy appended (`#o=…`). When the signing
 * service cannot be reached, the plain link is returned: the QR code then
 * still works online, just not offline.
 */
async function withOfflineCopy(url: string, token: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const db = activePortal() === 'dgi' ? '&db=dgi' : '';
    const res = await fetch(`${PUBLIC_RECEIPT_BASE_URL}/api/sign?t=${encodeURIComponent(token)}${db}`, {
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as { o?: string };
    if (!body.o || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(body.o)) throw new Error('No offline copy.');
    return `${url}#o=${body.o}`;
  } catch (err) {
    console.warn('[Public receipt] Offline copy unavailable; the QR code will need a connection:', err);
    return url;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The public link of a receipt, created the first time the receipt is shown.
 *
 * `receiptKey` identifies the receipt for good (e.g. `foncier_<calcId>`,
 * `payment_<paymentId>`); the same receipt always gets the same link. When a
 * receipt shown again has since been voided, its public page is updated to
 * say so.
 */
export async function ensurePublicReceipt(receiptKey: string, content: PublicReceiptContent): Promise<string> {
  const cacheKey = `${activePortal()}:${receiptKey}:${content.voided ? 'v' : ''}`;
  const cached = urlCache.get(cacheKey);
  if (cached) return cached;

  const data = clean(content);
  const indexRef = doc(db, PUBLIC_RECEIPT_INDEX_COLLECTION, receiptKey);
  const token = await runTransaction(db, async (tx) => {
    const index = await tx.get(indexRef);
    if (index.exists()) {
      const existing = String(index.data().token || '');
      if (data.voided && existing) {
        const pubRef = doc(db, PUBLIC_RECEIPTS_COLLECTION, existing);
        const pub = await tx.get(pubRef);
        if (pub.exists() && pub.data().voided !== true) {
          tx.update(pubRef, { voided: true, voidReason: data.voidReason || '', voidedAt: data.voidedAt || '' });
        }
      }
      return existing;
    }
    const fresh = newToken();
    const now = new Date().toISOString();
    const record: PublicReceipt = { ...data, v: 1, portal: activePortal(), receiptKey, publishedAt: now };
    tx.set(doc(db, PUBLIC_RECEIPTS_COLLECTION, fresh), record);
    tx.set(indexRef, {
      token: fresh,
      receiptNumber: data.receiptNumber,
      createdAt: now,
      createdByUid: currentUid(),
    });
    return fresh;
  });
  if (!token) throw new Error('Public receipt link missing its token.');
  const plain = publicReceiptUrl(token);
  const url = await withOfflineCopy(plain, token);
  // Remember only complete links, so a later display retries the offline copy.
  if (url !== plain) urlCache.set(cacheKey, url);
  return url;
}

/**
 * Marks a receipt's public page as voided, when the receipt already has one.
 * Called right after a receipt is voided, so the page never shows a voided
 * receipt as valid. Best effort: a receipt without a page has nothing to update.
 */
export async function markPublicReceiptVoided(receiptKey: string, voidReason: string, voidedAt: string): Promise<void> {
  const indexSnap = await getDoc(doc(db, PUBLIC_RECEIPT_INDEX_COLLECTION, receiptKey));
  if (!indexSnap.exists()) return;
  const token = String(indexSnap.data().token || '');
  if (!token) return;
  await runTransaction(db, async (tx) => {
    const pubRef = doc(db, PUBLIC_RECEIPTS_COLLECTION, token);
    const pub = await tx.get(pubRef);
    if (pub.exists() && pub.data().voided !== true) {
      tx.update(pubRef, { voided: true, voidReason, voidedAt });
    }
  });
  for (const key of [...urlCache.keys()]) if (key.startsWith(`${activePortal()}:${receiptKey}:`)) urlCache.delete(key);
}

/** The receipt number behind a scanned public-receipt link (for the in-app verifier). */
export async function receiptNumberFromPublicLink(text: string): Promise<string | null> {
  const parsed = tokenFromPublicReceiptUrl(text);
  if (!parsed || parsed.portal !== activePortal()) return null;
  const snap = await getDoc(doc(db, PUBLIC_RECEIPTS_COLLECTION, parsed.token));
  return snap.exists() ? String(snap.data().receiptNumber || '') || null : null;
}
