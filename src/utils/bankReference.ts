/**
 * A bank transfer reference.
 *
 * A reference pays one declaration. The normalised form is what the office
 * compares, so the same transfer typed with different spacing or case is
 * recognised as the same one.
 */

/** Normalised form a reference is compared in, to catch the same one typed twice. */
export const normalizeReference = (ref: string) => ref.trim().replace(/\s+/g, ' ').toUpperCase();

/**
 * The document that claims a bank reference.
 *
 * Derived from the normalised reference, so the same transfer always lands on
 * the same document no matter how it was typed. The claim is taken in the
 * transaction that files the confirmation, which is what makes it exclusive:
 * Firestore serialises competing transactions on this document.
 */
export function referenceClaimId(normalizedReference: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < normalizedReference.length; i++) {
    h ^= normalizedReference.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `ref_${h.toString(36).padStart(7, '0')}`;
}

/**
 * The two document ids a reference may claim, in order.
 *
 * `referenceClaimId` is a 32-bit hash, so two DIFFERENT references can land on
 * the same id. That collision used to be read as "this reference is already
 * used": a second, perfectly good transfer was refused at the counter with a
 * message naming a duplicate that did not exist. (At a 32-bit width the odds
 * are not academic — around 1 in 100 by 10,000 references, better than even by
 * 80,000.)
 *
 * So a reference now falls back to a second id, derived from the reference
 * just as the first is, when another reference already holds the first. Both
 * ids come from the reference alone, so the same transfer always resolves to
 * the same document — which is what makes the claim exclusive. Existing claims
 * keep the id they were written under: the first id is unchanged.
 */
export function referenceClaimIds(normalizedReference: string): [string, string] {
  // A second hash, independent of the first: a different seed, a different
  // multiplier, and the characters read back to front, so a pair of references
  // that collides on one does not collide on the other.
  let h = 0x2166136b;
  for (let i = normalizedReference.length - 1; i >= 0; i--) {
    h ^= normalizedReference.charCodeAt(i);
    h = Math.imul(h, 0x85ebca6b) >>> 0;
  }
  const primary = referenceClaimId(normalizedReference);
  return [primary, `${primary}x${h.toString(36).padStart(7, '0')}`];
}

/** What a claim document holds, as far as resolving the claim needs it. */
export interface ClaimDocRead {
  exists: boolean;
  normalizedReference?: unknown;
}

/**
 * Which claim document this reference takes, and whether it is already taken.
 *
 * `read` fetches a claim by id — inside the caller's transaction, so the
 * answer is the one the write is serialised against.
 *
 * A claim is only stepped over when its stored reference is KNOWN to be a
 * different one. A claim written before the reference was stored, or holding
 * anything but a string, counts as taken: an unreadable claim must never open
 * the door to reusing a reference.
 */
export async function resolveReferenceClaim(
  normalizedReference: string,
  read: (id: string) => Promise<ClaimDocRead>
): Promise<{ id: string; taken: boolean }> {
  const [primary, fallback] = referenceClaimIds(normalizedReference);
  const first = await read(primary);
  if (!first.exists) return { id: primary, taken: false };
  if (typeof first.normalizedReference === 'string' && first.normalizedReference !== normalizedReference) {
    // Another reference holds this id: a hash collision, not a duplicate.
    const second = await read(fallback);
    return { id: fallback, taken: second.exists };
  }
  return { id: primary, taken: true };
}
