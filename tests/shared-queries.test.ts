/**
 * Shared live queries: one Firestore listener per collection, however many
 * screens read it — the guard that keeps the app far from its read quota.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serviceHarness } from './helpers/serviceHarness.ts';

const tick = () => new Promise((r) => setTimeout(r, 0));

test('many readers of one collection share a single listener', async () => {
  const h = await serviceHarness('src/services/liveQuery.ts');
  const a: number[] = [];
  const b: number[] = [];
  const stopA = h.api.listenShared('payments', () => 'payments', (s: any) => a.push(s.docs.length));
  const stopB = h.api.listenShared('payments', () => 'payments', (s: any) => b.push(s.docs.length));
  assert.equal(h.listeners.size, 1);
  h.emit('payments', [{ id: 'p1' }, { id: 'p2' }]);
  assert.deepEqual(a, [2]);
  assert.deepEqual(b, [2]);
  stopA(); stopB();
});

test('a late reader gets the records in memory without a new listener', async () => {
  const h = await serviceHarness('src/services/liveQuery.ts');
  const stopA = h.api.listenShared('businesses', () => 'businesses', () => {});
  h.emit('businesses', [{ id: 'b1' }]);
  const late: number[] = [];
  h.api.listenShared('businesses', () => { throw new Error('must not open a second listener'); }, (s: any) => late.push(s.docs.length));
  await tick();
  assert.deepEqual(late, [1]);
  assert.equal(h.listeners.size, 1);
  stopA();
});

test('the listener lingers after the last reader leaves, then closes when released', async () => {
  const h = await serviceHarness('src/services/liveQuery.ts');
  const stop = h.api.listenShared('assessments', () => 'assessments', () => {});
  stop();
  assert.equal(h.listeners.size, 1);
  const again: number[] = [];
  h.emit('assessments', [{ id: 'a1' }]);
  h.api.listenShared('assessments', () => 'assessments', (s: any) => again.push(s.docs.length));
  await tick();
  assert.deepEqual(again, [1]);
  assert.equal(h.listeners.size, 1);
  h.api.resetSharedQueries();
  assert.equal(h.listeners.size, 0);
});

test('a one-off read is served from the live listener once it is synced', async () => {
  const h = await serviceHarness('src/services/liveQuery.ts');
  h.records.set('payments/p9', { amount: 1 });
  h.api.listenShared('payments', () => 'payments', () => {});
  // Only the device copy so far: the read goes to the database.
  h.emit('payments', [{ id: 'cached' }], true);
  const fromDb = await h.api.readShared('payments', () => 'payments');
  assert.deepEqual(fromDb.docs.map((d: any) => d.id), ['p9']);
  // Synced with the server: served from memory.
  h.emit('payments', [{ id: 'p1' }, { id: 'p2' }]);
  const fromMemory = await h.api.readShared('payments', () => 'payments');
  assert.deepEqual(fromMemory.docs.map((d: any) => d.id), ['p1', 'p2']);
});

test('a failed listener is reported and the next reader opens a fresh one', async () => {
  const h = await serviceHarness('src/services/liveQuery.ts');
  const errors: string[] = [];
  h.api.listenShared('payments', () => 'payments', () => {}, (e: any) => errors.push(e.message));
  h.listeners.get('payments')!.error(new Error('Permission denied'));
  assert.deepEqual(errors, ['Permission denied']);
  let opened = 0;
  h.api.listenShared('payments', () => { opened++; return 'payments'; }, () => {});
  assert.equal(opened, 1);
});

test('shared documents keep the order of the queries they replace', async () => {
  const h = await serviceHarness('src/services/liveQuery.ts');
  const docs = [
    { id: 'a', createdAt: '2026-01-02' },
    { id: 'c', createdAt: '2026-03-01' },
    { id: 'b' },
    { id: 'd', createdAt: '2026-03-01' },
  ].map((row) => ({ id: row.id, data: () => row }));
  const snap = { docs };
  assert.deepEqual([...h.api.docsByIdDesc(snap)].map((d: any) => d.id), ['d', 'c', 'b', 'a']);
  // (copied out of the sandbox realm before comparing)
  // orderBy('createdAt', 'desc') leaves out a document without the field.
  assert.deepEqual([...h.api.docsByFieldDesc(snap, 'createdAt')].map((d: any) => d.id), ['d', 'c', 'a']);
});
