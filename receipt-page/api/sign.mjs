/**
 * GET /api/sign?t=<token>[&db=dgi]   (Vercel function, ES module)
 *
 * The signed offline copy of a receipt, for its QR code. A field agent's
 * phone may be offline when it scans a receipt; the QR code then carries the
 * receipt's key facts plus this signature, and the receipt page (which the
 * phone keeps for offline use) checks the signature with the public key it
 * holds — so a forged or altered QR code is caught even without internet.
 *
 * It signs only what the receipt's public page holds (`publicReceipts/<token>`,
 * readable by anyone with the link, created only by officers for a real
 * payment), so a signature always vouches for a receipt in the registry.
 * The private key lives only in the RECEIPT_SIGNING_KEY environment variable
 * of this Vercel project (PKCS#8, base64); it is never sent anywhere.
 */
import { webcrypto } from 'node:crypto';

const subtle = webcrypto.subtle;

// Public values (the same as in the web app's Firebase configuration).
const PROJECT_ID = 'gen-lang-client-0693082866';
const API_KEY = 'AIzaSyDyHgHPXRMb_oiDBC-Q-rDGAd8B_ASWfJU';
const DATABASES = { dprnk: 'goma-tax-system', dgi: 'goma-tax-system-dgi' };

let signingKey;
function key() {
  if (!signingKey) {
    const pkcs8 = Buffer.from(process.env.RECEIPT_SIGNING_KEY || '', 'base64');
    signingKey = subtle.importKey('pkcs8', pkcs8, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  }
  return signingKey;
}

/** A Firestore REST value, decoded to plain JSON. */
function decode(v) {
  if (!v || typeof v !== 'object') return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decode);
  if ('mapValue' in v) return decodeFields(v.mapValue.fields || {});
  return undefined;
}
function decodeFields(fields) {
  const out = {};
  for (const [k, v] of Object.entries(fields)) out[k] = decode(v);
  return out;
}

const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** The value of the first receipt line with one of these labels. */
function row(doc, ...labels) {
  for (const label of labels) {
    const hit = (doc.rows || []).find((r) => r && r.label === label);
    if (hit && hit.value && hit.value !== '—') return String(hit.value);
  }
  return '';
}

/**
 * The receipt's key facts, as short as possible so the QR code stays easy to
 * scan once printed: version | portal | number | taxpayer | NIF | tax |
 * amount | date | reference | voided. Must match readOfflineCode() in
 * receipt-page/main.ts.
 */
function offlinePayload(doc, portal) {
  const clean = (s) => String(s || '').replace(/[|\r\n]+/g, ' ').trim();
  const fields = [
    '1',
    portal === 'dgi' ? 'g' : 'd',
    doc.receiptNumber,
    row(doc, 'Contribuable'),
    row(doc, 'NIF'),
    row(doc, 'Impôt'),
    (doc.amounts || []).map((a) => a && a.amount).filter(Boolean).join(' + '),
    doc.dateLine,
    row(doc, 'Référence bancaire', 'Avis d’imposition'),
    doc.voided ? '1' : '0',
  ].map(clean);
  return b64url(Buffer.from(fields.join('|'), 'utf8'));
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'method' });

  const url = new URL(req.url, 'https://local');
  const token = url.searchParams.get('t') || '';
  const portal = url.searchParams.get('db') === 'dgi' ? 'dgi' : 'dprnk';
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return res.status(400).json({ error: 'token' });
  if (!process.env.RECEIPT_SIGNING_KEY) return res.status(503).json({ error: 'unconfigured' });

  try {
    const r = await fetch(
      `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/${DATABASES[portal]}` +
        `/documents/publicReceipts/${token}?key=${API_KEY}`
    );
    if (r.status === 404 || r.status === 403) return res.status(404).json({ error: 'not found' });
    if (!r.ok) return res.status(502).json({ error: 'upstream' });
    const doc = decodeFields((await r.json()).fields || {});
    const payload = offlinePayload(doc, portal);
    // The token is signed with the facts, so a copy cannot be moved to another receipt's link.
    const sig = await subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      await key(),
      new TextEncoder().encode(`${token}.${payload}`)
    );
    return res.status(200).json({ o: `${payload}.${b64url(sig)}` });
  } catch (err) {
    console.error('[sign]', err);
    return res.status(500).json({ error: 'sign' });
  }
}
