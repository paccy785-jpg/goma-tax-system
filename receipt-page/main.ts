import firebaseConfig from '../firebase-applet-config.json';
import signingPublicKey from './signing-public-key.json';
import { SEAL_MONOGRAM_PATH, SEAL_RING_PATH } from '../src/components/sealPaths';
import type { PublicReceipt } from '../src/services/publicReceiptService';
import './receipt.css';

/**
 * Public receipt page — what the QR code printed on a receipt opens.
 *
 *   https://goma-recus.vercel.app/r/<token>          (DPRNK receipt)
 *   https://goma-recus.vercel.app/r/<token>?db=dgi   (DGI receipt)
 *
 * Shows that one receipt, read from `publicReceipts/<token>` in the portal's
 * database. The rules allow reading one document by its token and never
 * listing, so nothing else of the system is reachable from here. Plain
 * TypeScript, no framework: the page stays small and fast on a phone.
 *
 * Offline: a field agent's phone may have no internet when it scans. The page
 * keeps itself on the phone after its first visit (sw.js), and the QR code
 * carries a signed copy of the receipt's key facts after `#o=` (made by
 * api/sign.mjs). Without internet the page checks that signature with the
 * public key below, so a forged or altered QR code is still caught; with
 * internet, the registry itself stays the authority.
 */

const DGI_DATABASE_ID = 'goma-tax-system-dgi';

// ── Reading the receipt ─────────────────────────────────────────────────────

/**
 * Public half of the key api/sign.mjs signs offline copies with (ECDSA P-256).
 * The private half lives only in the RECEIPT_SIGNING_KEY variable on Vercel.
 */
const OFFLINE_PUBLIC_KEY: JsonWebKey = signingPublicKey;

/** The receipt's key facts, as carried by the QR code for offline checks. */
interface OfflineReceipt {
  dgi: boolean;
  receiptNumber: string;
  contribuable: string;
  nif: string;
  impot: string;
  amount: string;
  date: string;
  reference: string;
  voided: boolean;
}

function fromB64url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** The signed copy after `#o=` in the link, if the QR code carries one. */
function readOfflineCode(): { payload: string; sig: string } | null {
  const m = window.location.hash.match(/(?:^#|&)o=([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)/);
  return m ? { payload: m[1], sig: m[2] } : null;
}

/**
 * Checks the signed copy offline. Returns its facts when the signature is
 * genuine (made by the registry for this very link), 'invalid' when not.
 * Must match offlinePayload() in api/sign.mjs.
 */
async function verifyOfflineCode(token: string, code: { payload: string; sig: string }): Promise<OfflineReceipt | 'invalid'> {
  try {
    const key = await crypto.subtle.importKey('jwk', OFFLINE_PUBLIC_KEY, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      fromB64url(code.sig),
      new TextEncoder().encode(`${token}.${code.payload}`)
    );
    if (!ok) return 'invalid';
    const f = new TextDecoder().decode(fromB64url(code.payload)).split('|');
    if (f[0] !== '1' || f.length < 10) return 'invalid';
    return {
      dgi: f[1] === 'g',
      receiptNumber: f[2],
      contribuable: f[3],
      nif: f[4],
      impot: f[5],
      amount: f[6],
      date: f[7],
      reference: f[8],
      voided: f[9] === '1',
    };
  } catch {
    return 'invalid';
  }
}

class OfflineError extends Error {}

function readLink() {
  const m = window.location.pathname.match(/^\/r\/([A-Za-z0-9_-]{20,64})\/?$/);
  const dgi = new URLSearchParams(window.location.search).get('db') === 'dgi';
  return { token: m ? m[1] : '', dgi };
}

/** A Firestore REST value, decoded to plain JSON. */
function decode(v: any): any {
  if (!v || typeof v !== 'object') return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decode);
  if ('mapValue' in v) return decodeFields(v.mapValue.fields || {});
  return undefined;
}
const decodeFields = (fields: Record<string, any>) =>
  Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, decode(v)]));

/**
 * Reads the receipt with Firestore's REST API. A missing page is a 404, a
 * malformed id a 403 — both "no such receipt"; a blocked API key or a network
 * failure is an error to retry.
 */
async function fetchReceipt(token: string, dgi: boolean): Promise<PublicReceipt | null> {
  const database = dgi ? DGI_DATABASE_ID : firebaseConfig.firestoreDatabaseId;
  const url =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}` +
    `/databases/${encodeURIComponent(database)}/documents/publicReceipts/${encodeURIComponent(token)}` +
    `?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
  // Give up after a few seconds: a phone "connected" without real internet
  // should fall back to the offline check rather than wait.
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 7000);
  let res: Response;
  try {
    res = await fetch(url, { cache: 'no-store', signal: controller.signal });
  } catch {
    throw new OfflineError('offline');
  } finally {
    window.clearTimeout(timer);
  }
  if (res.status === 404) return null;
  if (res.status === 403) {
    const body = await res.text().catch(() => '');
    if (/API_KEY|referer|referrer/i.test(body)) throw new Error(body.slice(0, 300));
    return null;
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return decodeFields(json.fields || {}) as PublicReceipt;
}

// ── Building the page (text is always set as text, never as HTML) ──────────

type Child = Node | string | null | undefined | false;

function h(tag: string, cls?: string, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return el;
}

const SVG = 'http://www.w3.org/2000/svg';
function svg(tag: string, attrs: Record<string, string>, ...children: SVGElement[]): SVGElement {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...children);
  return el;
}

/** The Département des Finances seal; the DGI's has a red monogram. */
function seal(cls: string, monogramColor?: string): SVGElement {
  return svg(
    'svg',
    { viewBox: '0 0 200 200', class: cls, role: 'img', 'aria-label': 'Département des Finances' },
    svg(
      'g',
      { fill: 'none', stroke: 'currentColor', 'stroke-width': '3' },
      svg('circle', { cx: '100', cy: '100', r: '96' }),
      svg('circle', { cx: '100', cy: '100', r: '64.86' })
    ),
    svg('path', { fill: 'currentColor', d: SEAL_RING_PATH }),
    svg('path', { fill: monogramColor || 'currentColor', d: SEAL_MONOGRAM_PATH })
  );
}

const ICONS: Record<string, string> = {
  ok: 'M20 6 9 17l-5-5',
  void: 'M18 6 6 18M6 6l12 12',
  missing: 'M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z',
  error: 'M12 8v4m0 4h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
};

type Tone = 'ok' | 'void' | 'missing' | 'error' | 'loading';

function verdict(tone: Tone, title: string, text?: string): HTMLElement {
  const icon =
    tone === 'loading'
      ? h('span', 'rp-spinner')
      : svg(
          'svg',
          {
            viewBox: '0 0 24 24', width: '26', height: '26', fill: 'none', stroke: 'currentColor',
            'stroke-width': '2.4', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
          },
          svg('path', { d: ICONS[tone] })
        );
  const box = h(
    'section',
    `rp-verdict rp-verdict--${tone}`,
    h('span', 'rp-verdict__icon', icon),
    h('div', '', h('h1', 'rp-verdict__title', title), text ? h('p', 'rp-verdict__text', text) : null)
  );
  if (tone === 'loading') box.setAttribute('role', 'status');
  return box;
}

const frDay = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('fr-FR') : '');
const checkedAt = () => {
  const d = new Date();
  return `${d.toLocaleDateString('fr-FR')} à ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
};

function receiptSheet(r: PublicReceipt): HTMLElement {
  const rows = h('dl', 'rp-rows');
  for (const row of r.rows || []) rows.append(h('div', 'rp-row', h('dt', '', row.label), h('dd', '', row.value)));

  const amounts = h('div', 'rp-amount');
  for (const a of r.amounts || []) {
    amounts.append(
      h(
        'div',
        'rp-amount__item',
        h('div', 'rp-amount__head', h('span', '', 'Montant payé'), h('strong', '', a.amount)),
        a.words ? h('div', 'rp-amount__words', h('span', '', 'En toutes lettres :'), ' ', h('em', '', a.words)) : null
      )
    );
  }

  const voidNote =
    r.voided && (r.voidReason || r.voidedAt)
      ? h(
          'div',
          'rp-voidnote',
          h('strong', '', 'Reçu annulé'),
          r.voidedAt ? ` le ${frDay(r.voidedAt)}` : '',
          r.voidReason ? ` — motif : ${r.voidReason}` : ''
        )
      : null;

  const sheet = h(
    'article',
    `rp-sheet${r.voided ? ' rp-sheet--void' : ''}`,
    r.voided ? h('div', 'rp-sheet__stamp', 'ANNULÉ') : null,
    h(
      'div',
      'rp-mast',
      h('div', 'rp-mast__country', 'République Démocratique du Congo'),
      h('div', 'rp-mast__line', 'Département des Finances'),
      seal('rp-mast__seal', r.portal === 'dgi' ? '#D00000' : undefined),
      h('div', 'rp-mast__line', 'Coordination Provinciale des Finances du Nord-Kivu (CPF-NK)'),
      h('div', 'rp-mast__office', r.office)
    ),
    h(
      'div',
      'rp-head',
      h('div', 'rp-head__title', r.title),
      h('div', 'rp-head__number', r.numberLine),
      r.dateLine ? h('div', 'rp-head__date', r.dateLine) : null,
      r.statusLine ? h('div', `rp-chip${r.voided ? ' rp-chip--void' : ''}`, r.statusLine) : null
    ),
    rows,
    amounts,
    voidNote,
    h('p', 'rp-note', r.note)
  );
  sheet.setAttribute('aria-label', `${r.title} ${r.numberLine}`);
  if (r.voided) sheet.firstElementChild?.setAttribute('aria-hidden', 'true');
  return sheet;
}

/** The receipt as its QR code carries it — shown when the phone is offline. */
function offlineSheet(r: OfflineReceipt): HTMLElement {
  const rows = h('dl', 'rp-rows');
  const line = (label: string, value: string) => {
    if (value) rows.append(h('div', 'rp-row', h('dt', '', label), h('dd', '', value)));
  };
  line('Contribuable', r.contribuable);
  line('NIF', r.nif);
  line('Impôt', r.impot);
  line('Référence', r.reference);
  return h(
    'article',
    `rp-sheet${r.voided ? ' rp-sheet--void' : ''}`,
    r.voided ? h('div', 'rp-sheet__stamp', 'ANNULÉ') : null,
    h(
      'div',
      'rp-mast',
      h('div', 'rp-mast__country', 'République Démocratique du Congo'),
      h('div', 'rp-mast__line', 'Département des Finances'),
      seal('rp-mast__seal', r.dgi ? '#D00000' : undefined),
      h('div', 'rp-mast__line', 'Coordination Provinciale des Finances du Nord-Kivu (CPF-NK)')
    ),
    h(
      'div',
      'rp-head',
      h('div', 'rp-head__title', 'Reçu de paiement'),
      // A DGI receipt names its slip: the IPR's carry the bare quittance number,
      // the other taxes' carry the slip with it ("Récépissé N° …").
      h(
        'div',
        'rp-head__number',
        r.dgi
          ? /N°/.test(r.receiptNumber)
            ? r.receiptNumber
            : `Quittance N° ${r.receiptNumber}`
          : `N° ${r.receiptNumber}`
      ),
      r.date ? h('div', 'rp-head__date', r.date) : null,
      h('div', 'rp-chip rp-chip--offline', 'Vérifié hors connexion')
    ),
    rows,
    h('div', 'rp-amount', h('div', 'rp-amount__item', h('div', 'rp-amount__head', h('span', '', 'Montant payé'), h('strong', '', r.amount || '—'))))
  );
}

/** "Works offline on this phone", once the page is kept by the service worker. */
function offlineBadge(): HTMLElement {
  const badge = h('p', 'rp-offline-ready', 'Disponible hors connexion sur cet appareil');
  badge.hidden = true;
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.ready.then(() => (badge.hidden = false)).catch(() => {});
  }
  return badge;
}

// ── The page ────────────────────────────────────────────────────────────────

const { token, dgi } = readLink();
const root = document.getElementById('root')!;
const main = h('main', 'rp-main');

root.append(
  h(
    'div',
    'rp',
    h(
      'header',
      'rp-top',
      h(
        'div',
        'rp-top__inner',
        seal('rp-top__seal', dgi ? '#ff6b6b' : undefined),
        h(
          'div',
          '',
          h('div', 'rp-top__eyebrow', 'Département des Finances · Nord‑Kivu'),
          h('div', 'rp-top__title', 'Vérification de reçu')
        )
      )
    ),
    main
  )
);

function show(...nodes: Node[]) {
  main.replaceChildren(...nodes);
}

async function showOffline(code: { payload: string; sig: string }) {
  const r = await verifyOfflineCode(token, code);
  if (r === 'invalid') {
    show(
      verdict(
        'void',
        'Reçu non authentique',
        'La signature du QR code n’est pas valide : il a été modifié ou ne provient pas du registre officiel.'
      ),
      offlineBadge()
    );
    return;
  }
  document.title = `${r.voided ? 'Reçu annulé' : 'Reçu vérifié'} — ${r.receiptNumber}`;
  show(
    r.voided
      ? verdict('void', 'Reçu annulé', 'Ce reçu figure au registre officiel, mais il a été annulé : il ne constitue pas une preuve de paiement.')
      : verdict(
          'ok',
          'Reçu authentique',
          'Vérifié hors connexion grâce à la signature du QR code. Une fois connecté, rouvrez ce lien pour voir le reçu complet et confirmer qu’il n’a pas été annulé depuis.'
        ),
    offlineSheet(r),
    offlineBadge()
  );
}

async function load() {
  show(verdict('loading', 'Vérification en cours…'));
  const code = readOfflineCode();
  // Plainly offline: check the signed copy straight away.
  if (code && navigator.onLine === false) return showOffline(code);
  try {
    const r = await fetchReceipt(token, dgi);
    if (!r) {
      show(
        verdict(
          'missing',
          'Reçu introuvable',
          'Ce lien ne correspond à aucun reçu enregistré. Le document présenté n’est pas reconnu par le registre officiel.'
        )
      );
      return;
    }
    document.title = `${r.voided ? 'Reçu annulé' : 'Reçu vérifié'} — ${r.receiptNumber}`;
    show(
      r.voided
        ? verdict(
            'void',
            'Reçu annulé',
            'Ce reçu figure au registre officiel, mais il a été annulé : il ne constitue pas une preuve de paiement.'
          )
        : verdict('ok', 'Reçu authentique', `Ce reçu figure au registre officiel. Vérifié le ${checkedAt()}.`),
      receiptSheet(r),
      h(
        'p',
        'rp-foot',
        'Comparez cette page au reçu papier : chaque ligne doit être identique. Une différence signale un document modifié.'
      ),
      offlineBadge()
    );
  } catch (err) {
    console.warn('[Receipt] Could not read the receipt:', err);
    // No internet (or no answer): the QR code's signed copy, when it has one.
    if (code && err instanceof OfflineError) return showOffline(code);
    const retry = h('button', 'rp-retry', 'Réessayer') as HTMLButtonElement;
    retry.type = 'button';
    retry.addEventListener('click', () => void load());
    show(
      err instanceof OfflineError
        ? verdict(
            'error',
            'Connexion nécessaire',
            'Ce QR code a été imprimé avant la vérification hors connexion : connectez-vous à internet pour vérifier ce reçu.'
          )
        : verdict('error', 'Vérification impossible pour le moment', 'Vérifiez votre connexion internet, puis réessayez.'),
      retry
    );
  }
}

// Keep the page on the phone for offline checks (see sw.js).
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('[Receipt] Offline mode unavailable:', err));
  });
}

if (token) void load();
else
  show(
    verdict(
      'missing',
      'Aucun reçu à afficher',
      'Scannez le QR code imprimé sur un reçu de paiement pour en vérifier l’authenticité. Ouvrez cette page une fois avec internet : elle reste ensuite disponible sur ce téléphone, même hors connexion.'
    ),
    offlineBadge()
  );
