/**
 * The two pieces of offline behaviour that are pure logic: how a read degrades
 * when the network is unreliable, and how much written data is still only on this
 * device.
 *
 * They live together, and free of any firebase import, so they can be unit
 * tested — `firebase/index.ts` calls `getApp()` at import time, which makes
 * anything that touches it unusable from jest. Same reasoning as
 * `utils/dismissals.ts`.
 */

// ---------------------------------------------------------------------------
// Reads that cannot hang
// ---------------------------------------------------------------------------

/** How long a read waits on the server before falling back to the cache. */
export const READ_TIMEOUT_MS = 4000;

export class ReadTimeoutError extends Error {
  constructor(ms: number) {
    super(`firestore read exceeded ${ms}ms`);
    this.name = "ReadTimeoutError";
  }
}

/** Rejects with ReadTimeoutError if `op` has not settled within `ms`. */
export const withTimeout = <T,>(op: Promise<T>, ms: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new ReadTimeoutError(ms)), ms);
    op.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });

/**
 * getDocs() only falls back to the cache when the SDK *knows* it is offline. On a
 * slow or intermittent connection it does not know, so it waits — indefinitely —
 * and that is what froze the app on a weak signal.
 *
 * Cap the wait and serve the cache instead. The abandoned server request carries
 * on in the background and still refreshes the cache, so the next read of the
 * same data is current.
 */
export const readWithCacheFallback = async <T,>(
  fromServer: () => Promise<T>,
  fromCache: () => Promise<T>,
  ms: number = READ_TIMEOUT_MS
): Promise<T> => {
  try {
    return await withTimeout(fromServer(), ms);
  } catch (error: any) {
    console.warn("firestore read fell back to cache:", error?.message ?? error);
    return await fromCache();
  }
};

// ---------------------------------------------------------------------------
// Unsynced-write counter
// ---------------------------------------------------------------------------

export type SyncState = {
  /** Writes that have left this device's UI but not yet reached the server. */
  pending: number;
  /** Writes the server refused; the local cache has been rolled back. */
  failed: number;
  /** Set once `pending` has ever exceeded the warning threshold. */
  warned: boolean;
};

/**
 * A full day of scoring queues an estimated ~11,800 writes. This is a safety net
 * for the case where that estimate is wrong and the device is heading for the
 * cache limit, where Firestore would start refusing writes silently.
 */
export const PENDING_WARNING_THRESHOLD = 5000;

let pending = 0;
let failed = 0;
let warned = false;
const listeners = new Set<(state: SyncState) => void>();

/**
 * A hook for a *durable* record of what is outstanding.
 *
 * The counters above are module state: they are correct for as long as the
 * process lives and reset to zero the moment it does not. Firestore's own
 * mutation queue survives the kill, but the SDK exposes no way to inspect it —
 * no count, no listing — so after a relaunch nothing in the app knows this phone
 * is still holding a day of entries.
 *
 * `utils/pendingWrites.ts` closes that gap by writing the outstanding set to
 * storage. It registers here rather than being imported, because this file is
 * deliberately free of imports so it can be unit tested — `firebase/index.ts`
 * calls getApp() at import time, and AsyncStorage needs a native module.
 * Unregistered, nothing below changes behaviour.
 */
export type WriteObserver = {
  onDispatch: (id: number, label: string) => void;
  onSettle: (id: number, ok: boolean) => void;
};

let observer: WriteObserver | null = null;
let lastWriteId = 0;

export const setWriteObserver = (next: WriteObserver | null) => {
  observer = next;
};

const emit = () => {
  const state: SyncState = { pending, failed, warned };
  listeners.forEach((listener) => listener(state));
};

export const getSyncState = (): SyncState => ({ pending, failed, warned });

/** Fires immediately with the current state, then on every change. */
export const subscribeToSyncState = (
  listener: (state: SyncState) => void
): (() => void) => {
  listeners.add(listener);
  listener({ pending, failed, warned });
  return () => {
    listeners.delete(listener);
  };
};

export const clearFailedWrites = () => {
  failed = 0;
  emit();
};

/** Test seam only. */
export const __resetSyncState = () => {
  pending = 0;
  failed = 0;
  warned = false;
  lastWriteId = 0;
  observer = null;
  listeners.clear();
};

/**
 * Writes are deliberately not awaited so the UI never waits on the network, but
 * that used to make them invisible. RNFirebase settles a write promise only once
 * the server has acknowledged it, so an un-settled write is precisely "data that
 * exists on this phone and nowhere else" — an exact count, not an estimate.
 */
export const trackWrite = (op: Promise<unknown>, label: string): void => {
  const id = ++lastWriteId;
  pending += 1;
  if (pending > PENDING_WARNING_THRESHOLD) {
    warned = true;
  }
  observer?.onDispatch(id, label);
  emit();
  op.then(
    () => {
      pending -= 1;
      observer?.onSettle(id, true);
      emit();
    },
    (error: unknown) => {
      // A rejection means the server refused the write and Firestore rolled the
      // local cache back — the data is gone, not merely unsynced. Never silent.
      pending -= 1;
      failed += 1;
      observer?.onSettle(id, false);
      emit();
      console.error("firestore write failed", label, error);
    }
  );
};
