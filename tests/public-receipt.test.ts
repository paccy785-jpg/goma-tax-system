import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PUBLIC_RECEIPT_BASE_URL,
  publicReceiptUrl,
  tokenFromPublicReceiptUrl,
} from '../src/services/publicReceiptService';

const TOKEN = 'PpLrJJvWuOM2JSPrn5d9CQ'; // 128 random bits, base64url

test('a receipt link points at the public page, and DGI links name their database', () => {
  assert.equal(publicReceiptUrl(TOKEN, 'dprnk'), `${PUBLIC_RECEIPT_BASE_URL}/r/${TOKEN}`);
  assert.equal(publicReceiptUrl(TOKEN, 'dgi'), `${PUBLIC_RECEIPT_BASE_URL}/r/${TOKEN}?db=dgi`);
  assert.ok(PUBLIC_RECEIPT_BASE_URL.startsWith('https://'));
});

test('a scanned link gives back its token and portal', () => {
  assert.deepEqual(tokenFromPublicReceiptUrl(publicReceiptUrl(TOKEN, 'dprnk')), { token: TOKEN, portal: 'dprnk' });
  assert.deepEqual(tokenFromPublicReceiptUrl(publicReceiptUrl(TOKEN, 'dgi')), { token: TOKEN, portal: 'dgi' });
  assert.deepEqual(tokenFromPublicReceiptUrl(`  ${publicReceiptUrl(TOKEN, 'dprnk')}\n`), { token: TOKEN, portal: 'dprnk' });
});

test('receipt numbers and old QR payloads are not taken for links', () => {
  assert.equal(tokenFromPublicReceiptUrl('RD-2026-00003'), null);
  assert.equal(tokenFromPublicReceiptUrl('{"app":"GOMA-PATENTE-TAX","rec":"REC-2026-00043"}'), null);
  assert.equal(tokenFromPublicReceiptUrl(`${PUBLIC_RECEIPT_BASE_URL}/r/short`), null);
});

test('a link carrying its signed offline copy still gives back its token and portal', () => {
  const offline = `${publicReceiptUrl(TOKEN, 'dprnk')}#o=MXxkfFJE.Q4b5ZTThjF`;
  assert.deepEqual(tokenFromPublicReceiptUrl(offline), { token: TOKEN, portal: 'dprnk' });
  const dgiOffline = `${publicReceiptUrl(TOKEN, 'dgi')}#o=MXxnfFJE.Q4b5ZTThjF`;
  assert.deepEqual(tokenFromPublicReceiptUrl(dgiOffline), { token: TOKEN, portal: 'dgi' });
});
