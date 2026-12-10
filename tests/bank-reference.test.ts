/**
 * A bank transfer reference pays one declaration.
 *
 * The claim on a reference is taken in the transaction that files the
 * confirmation, so two agents confirming at the same moment cannot both
 * acknowledge the same transfer.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeReference,
  referenceClaimId,
  referenceClaimIds,
  resolveReferenceClaim,
} from '../src/utils/bankReference.ts';

describe('a bank reference', () => {
  test('the same transfer always lands on the same claim', () => {
    assert.equal(
      referenceClaimId(normalizeReference('TRF-2026-000123')),
      referenceClaimId(normalizeReference('TRF-2026-000123'))
    );
  });

  test('case and repeated spacing do not make a new reference', () => {
    const one = referenceClaimId(normalizeReference('TRF 2026 000123'));
    assert.equal(one, referenceClaimId(normalizeReference('  trf 2026 000123  ')));
    assert.equal(one, referenceClaimId(normalizeReference('TRF   2026   000123')));
  });

  test('a different separator is a different reference', () => {
    // The bank prints one form of its slip number; a dash and a space are
    // part of the reference the bank issued, not a variation of the typing.
    assert.notEqual(
      referenceClaimId(normalizeReference('TRF-2026-000123')),
      referenceClaimId(normalizeReference('TRF 2026 000123'))
    );
  });

  test('two different transfers do not share a claim', () => {
    assert.notEqual(
      referenceClaimId(normalizeReference('TRF-2026-000123')),
      referenceClaimId(normalizeReference('TRF-2026-000124'))
    );
  });

  test('the claim id is a safe document id', () => {
    const id = referenceClaimId(normalizeReference('TRF/2026 #42'));
    assert.match(id, /^ref_[0-9a-z]+$/);
  });
});

/**
 * Two different references can hash to the same claim id. That is a collision,
 * not a duplicate, and refusing the second one would turn a good transfer away
 * at the counter. A claim whose reference cannot be read, though, still counts
 * as taken: an unreadable claim must never open the door to reusing a
 * reference.
 */
describe('a claim on a reference', () => {
  /** A claim store, as the transaction sees it. */
  const store = (docs: Record<string, { normalizedReference?: unknown }>) => async (id: string) =>
    id in docs ? { exists: true, ...docs[id] } : { exists: false };

  const A = normalizeReference('TRF-2026-000123');
  const B = normalizeReference('TRF-2026-999999');

  test('a free reference takes the first id', async () => {
    const got = await resolveReferenceClaim(A, store({}));
    assert.equal(got.taken, false);
    assert.equal(got.id, referenceClaimId(A));
  });

  test('the same reference again is refused', async () => {
    const got = await resolveReferenceClaim(A, store({ [referenceClaimId(A)]: { normalizedReference: A } }));
    assert.equal(got.taken, true);
  });

  test('a collision with another reference is not a duplicate', async () => {
    // B finds A already holding the id both hash to: B takes its second id.
    const got = await resolveReferenceClaim(B, store({ [referenceClaimId(B)]: { normalizedReference: A } }));
    assert.equal(got.taken, false);
    assert.equal(got.id, referenceClaimIds(B)[1]);
    assert.notEqual(got.id, referenceClaimIds(B)[0]);
  });

  test('a collision is still refused the second time', async () => {
    const [first, second] = referenceClaimIds(B);
    const got = await resolveReferenceClaim(
      B,
      store({ [first]: { normalizedReference: A }, [second]: { normalizedReference: B } })
    );
    assert.equal(got.taken, true);
  });

  test('a claim that does not say which reference it holds counts as taken', async () => {
    for (const held of [{}, { normalizedReference: 42 }, { normalizedReference: null }]) {
      const got = await resolveReferenceClaim(A, store({ [referenceClaimId(A)]: held }));
      assert.equal(got.taken, true, `a claim holding ${JSON.stringify(held)} must be treated as taken`);
    }
  });

  test('both ids come from the reference alone, so they never drift', () => {
    assert.deepEqual(referenceClaimIds(A), referenceClaimIds(normalizeReference('  trf-2026-000123 ')));
  });

  test('the first id is unchanged, so claims already filed keep theirs', () => {
    assert.equal(referenceClaimIds(A)[0], referenceClaimId(A));
  });

  test('two references that collide on the first id do not collide on the second', () => {
    // The second hash reads the reference back to front with its own seed and
    // multiplier, so a pair that collides on one is separated by the other.
    const pairs = [
      ['TRF-1', 'TRF-2'],
      ['BK/2026/0001', 'BK/2026/0002'],
      ['A', 'B'],
    ];
    for (const [x, y] of pairs) {
      assert.notEqual(referenceClaimIds(normalizeReference(x))[1], referenceClaimIds(normalizeReference(y))[1]);
    }
  });
});
