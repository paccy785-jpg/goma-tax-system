import { getDocs, onSnapshot } from 'firebase/firestore';
import type { FirestoreError, Query, QuerySnapshot, Unsubscribe } from 'firebase/firestore';

/**
 * Shared live queries — one Firestore listener per collection for the whole
 * page, however many screens, menus and modals want the same records.
 *
 * Why this exists (Firestore bills every document a query returns):
 *  - Several screens read the same collection with differently shaped queries
 *    (`collection(db, 'payments')` here, `orderBy(documentId())` there). Each
 *    shape is a separate listener, so the same documents were billed twice.
 *  - Switching tabs closed a listener and reopening the tab opened it again.
 *  - One-off reads (`getDocs`) after every action re-read whole collections
 *    that a listener already had in memory.
 *
 * Here every reader of a collection shares ONE listener keyed by the
 * collection name. A late reader gets the records already in memory at no
 * cost. When the last reader leaves, the listener stays open for LINGER_MS
 * (only changed documents are billed meanwhile) so coming back to a screen is
 * free; after that it closes. One-off reads (`readShared`) are served from the
 * live listener when one is open and synced with the server.
 */

/** How long a listener stays open after its last reader leaves. */
export const LINGER_MS = 15 * 60 * 1000;

type Next = (snapshot: QuerySnapshot) => void;
type Fail = (error: FirestoreError) => void;

interface Reader {
  next: Next;
  fail?: Fail;
  /** Wants snapshots that only change metadata (cache → server). */
  metadata: boolean;
}

interface Entry {
  key: string;
  query: Query;
  snapshot: QuerySnapshot | null;
  readers: Set<Reader>;
  stop: Unsubscribe | null;
  timer: ReturnType<typeof setTimeout> | null;
  dead: boolean;
}

const entries = new Map<string, Entry>();

const later = (fn: () => void) => {
  Promise.resolve().then(fn).catch((err) => console.warn('[SharedQuery] Reader failed:', err));
};

function hasDataChanges(snapshot: QuerySnapshot): boolean {
  try {
    return typeof snapshot.docChanges !== 'function' || snapshot.docChanges().length > 0;
  } catch {
    return true;
  }
}

function close(entry: Entry) {
  if (entry.timer) clearTimeout(entry.timer);
  entry.timer = null;
  entry.dead = true;
  if (entries.get(entry.key) === entry) entries.delete(entry.key);
  const stop = entry.stop;
  entry.stop = null;
  try {
    stop?.();
  } catch {
    /* already closed */
  }
}

function open(key: string, query: Query): Entry {
  const entry: Entry = { key, query, snapshot: null, readers: new Set(), stop: null, timer: null, dead: false };
  entries.set(key, entry);
  entry.stop = onSnapshot(
    query,
    { includeMetadataChanges: true },
    (snapshot) => {
      if (entry.dead) return;
      const first = entry.snapshot === null;
      const changed = first || hasDataChanges(snapshot);
      entry.snapshot = snapshot;
      for (const reader of [...entry.readers]) {
        if (reader.metadata || changed) reader.next(snapshot);
      }
    },
    (error) => {
      if (entry.dead) return;
      // A failed listener is finished: the next reader opens a fresh one.
      const readers = [...entry.readers];
      close(entry);
      for (const reader of readers) reader.fail?.(error);
    }
  );
  return entry;
}

/**
 * Listen to a query shared under `key`. `makeQuery` is only called when no
 * listener is open for that key yet. Returns the function that stops THIS
 * reader; the listener itself lingers for the next one.
 */
export function listenShared(
  key: string,
  makeQuery: () => Query,
  next: Next,
  fail?: Fail,
  options: { metadata?: boolean } = {}
): Unsubscribe {
  const entry = entries.get(key) ?? open(key, makeQuery());
  if (entry.timer) {
    clearTimeout(entry.timer);
    entry.timer = null;
  }
  const reader: Reader = { next, fail, metadata: !!options.metadata };
  entry.readers.add(reader);
  if (entry.snapshot) {
    // Records already in memory: hand them over at once, at no cost.
    later(() => {
      if (!entry.dead && entry.readers.has(reader) && entry.snapshot) reader.next(entry.snapshot);
    });
  }
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    entry.readers.delete(reader);
    if (entry.readers.size === 0 && !entry.dead && !entry.timer) {
      entry.timer = setTimeout(() => {
        entry.timer = null;
        if (entry.readers.size === 0) close(entry);
      }, LINGER_MS);
      // Never keeps a non-browser process (tests, tools) alive by itself.
      (entry.timer as { unref?: () => void }).unref?.();
    }
  };
}

/**
 * A one-off read of the query shared under `key` — the replacement for
 * `getDocs(collection(...))`. When a screen already holds the shared listener
 * and it is synced with the server, the records come from memory at no cost;
 * otherwise this is a normal getDocs.
 */
export function readShared(key: string, makeQuery: () => Query): Promise<QuerySnapshot> {
  const current = entries.get(key);
  if (current && !current.dead && current.snapshot && !current.snapshot.metadata.fromCache) {
    return Promise.resolve(current.snapshot);
  }
  return getDocs(makeQuery());
}

/** Close every listener nobody is reading any more (signing out, tests). */
export function releaseIdleSharedQueries(): void {
  for (const entry of [...entries.values()]) {
    if (entry.readers.size === 0) close(entry);
  }
}

/** Close every shared listener (a different account signed in). */
export function resetSharedQueries(): void {
  for (const entry of [...entries.values()]) close(entry);
}

/* ---- ordering helpers: the order the replaced queries returned ---------- */

type Doc = QuerySnapshot['docs'][number];

const byIdDescending = (a: Doc, b: Doc) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

/** The documents ordered like `orderBy(documentId(), 'desc')`. */
export function docsByIdDesc(snapshot: QuerySnapshot): Doc[] {
  return [...snapshot.docs].sort(byIdDescending);
}

function rank(value: unknown): number {
  if (value === null) return 0;
  if (typeof value === 'boolean') return 1;
  if (typeof value === 'number') return 2;
  if (value && typeof (value as { toMillis?: unknown }).toMillis === 'function') return 3;
  if (typeof value === 'string') return 4;
  return 5;
}

function compareValues(a: unknown, b: unknown): number {
  const ra = rank(a);
  const rb = rank(b);
  if (ra !== rb) return ra - rb;
  if (ra === 3) return (a as { toMillis: () => number }).toMillis() - (b as { toMillis: () => number }).toMillis();
  if (ra === 2) return (a as number) - (b as number);
  if (ra === 1) return Number(a) - Number(b);
  if (ra === 4) return (a as string) < (b as string) ? -1 : (a as string) > (b as string) ? 1 : 0;
  return 0;
}

/**
 * The documents ordered like `orderBy(field, 'desc')` — which also leaves out
 * every document that has no such field, exactly as Firestore does.
 */
export function docsByFieldDesc(snapshot: QuerySnapshot, field: string): Doc[] {
  const value = (d: Doc) => (d.data() as Record<string, unknown>)[field];
  return snapshot.docs
    .filter((d) => value(d) !== undefined)
    .sort((a, b) => compareValues(value(b), value(a)) || byIdDescending(a, b));
}

/** What a collection listener hands its reader: the documents, in order. */
export interface CollectionView {
  docs: Doc[];
  metadata: QuerySnapshot['metadata'];
}

/**
 * A collection listener that is shared when it reads the whole collection
 * (`shared`), and a plain listener on `directQuery` otherwise (a bounded
 * window). `order` puts the shared, unordered documents in the order the
 * direct query would have returned them.
 */
export function listenCollection(
  options: {
    key: string;
    shared: boolean;
    sharedQuery: () => Query;
    directQuery: () => Query;
    order?: (snapshot: QuerySnapshot) => Doc[];
  },
  next: (view: CollectionView) => void,
  fail?: Fail
): Unsubscribe {
  if (!options.shared) {
    return onSnapshot(options.directQuery(), (s) => next({ docs: s.docs, metadata: s.metadata }), fail);
  }
  return listenShared(
    options.key,
    options.sharedQuery,
    (s) => next({ docs: options.order ? options.order(s) : s.docs, metadata: s.metadata }),
    fail
  );
}
