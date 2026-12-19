import { STORAGE_ITEMS } from "@/constants/StorageItems";
import { getItem, setItem } from "./asyncStorage";
import { setWriteObserver } from "./offlineSupport";

/**
 * A durable record of what this phone has written but the server has never seen.
 *
 * Firestore's mutation queue survives an app kill, but the SDK offers no way to
 * look inside it — you cannot ask how many writes are queued, or for which
 * match. So a scorer who spent a day offline, killed the app and reopened it at
 * home gets no warning before the queue silently flushes. If someone re-entered
 * that match on a second phone in the meantime, the flush overwrites their
 * version: ball documents have deterministic ids, and `currentScore` and the
 * `playerMatchStats` array are whole-object writes, so the later arrival wins
 * regardless of which is actually newer.
 *
 * This file is what makes the launch-time question possible at all. It mirrors
 * the outstanding writes into storage, grouped by match, so the app can say
 * "this phone is holding 812 entries for Strikers vs Titans" before deciding
 * whether to let them go.
 */

export type PendingGroup = {
  /** Match the entries belong to, or UNATTRIBUTED. */
  matchId: string;
  title: string;
  entries: number;
  /** When the oldest of these entries was written. */
  since: number;
};

export type PendingSnapshot = {
  version: 1;
  total: number;
  groups: PendingGroup[];
  savedAt: number;
};

/** Writes that belong to no particular match — settings, players, teams. */
export const UNATTRIBUTED = "__other__";
const UNATTRIBUTED_TITLE = "Other entries";

/**
 * Persisting on every write would mean six AsyncStorage round trips per ball, on
 * the one code path the whole offline effort exists to keep fast. Batch them —
 * but never batch the two transitions that carry information: the first write of
 * a backlog (so a crash a second later still leaves a marker) and the last one
 * (so a synced phone does not ask the question on next launch).
 */
export const PERSIST_DEBOUNCE_MS = 3000;

type Group = { title: string; entries: number; since: number };

/** Live writes dispatched this session, by match. */
const groups = new Map<string, Group>();
/** Write id to match, so a settling write decrements the right group. */
const inFlight = new Map<number, string>();
/**
 * What a *previous* session left behind. Held separately because those writes
 * are replayed by the SDK internally and never pass back through trackWrite —
 * nothing can decrement them, so only Firestore confirming the queue has drained
 * (`waitForPendingWrites`) can clear them.
 */
let carried: PendingSnapshot | null = null;

/** Names for matches seen this session, so a group can be labelled. */
const titles = new Map<string, string>();
let context: { matchId: string; title: string } | null = null;

let persistTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Firestore auto-ids are drawn from letters and digits only, so the first
 * underscore-separated segment of an over id
 * (`{matchId}_{teamId}_{inning}_{over}`) is always the match id.
 */
const LABELLED_PATH =
  /^(?:create|update|upsert|delete) (matches|matchScores)\/([^/]+)/;

export const matchIdFromLabel = (label: string): string | null => {
  const parsed = LABELLED_PATH.exec(label);
  if (!parsed) return null;
  const [, collectionName, docId] = parsed;
  const matchId = collectionName === "matches" ? docId : docId.split("_")[0];
  return matchId || null;
};

/**
 * Tells the recorder which match subsequent writes belong to. Most writes name
 * their match in the document path, but `playerMatchStats` and the career and
 * tournament aggregates do not, and no path carries a human-readable title.
 */
export const setWriteContext = (matchId: string, title: string) => {
  if (!matchId) return;
  context = { matchId, title };
  titles.set(matchId, title);
  // Creating a match queues its own document before anything can name it, so a
  // group may already exist carrying the placeholder. Without this the dialog
  // would offer "Match in progress" for the one case where the scorer most needs
  // to know which match is being talked about.
  const existing = groups.get(matchId);
  if (existing) existing.title = title;
};

export const clearWriteContext = () => {
  context = null;
};

const titleFor = (matchId: string): string => {
  if (matchId === UNATTRIBUTED) return UNATTRIBUTED_TITLE;
  return (
    titles.get(matchId) ??
    carried?.groups.find((group) => group.matchId === matchId)?.title ??
    "Match in progress"
  );
};

/** Merges what this session is holding with what a previous one left behind. */
export const buildSnapshot = (): PendingSnapshot => {
  const merged = new Map<string, Group>();

  const add = (matchId: string, group: Group) => {
    const existing = merged.get(matchId);
    if (existing) {
      existing.entries += group.entries;
      existing.since = Math.min(existing.since, group.since);
    } else {
      merged.set(matchId, { ...group });
    }
  };

  carried?.groups.forEach((group) =>
    add(group.matchId, {
      title: group.title,
      entries: group.entries,
      since: group.since,
    })
  );
  groups.forEach((group, matchId) => add(matchId, group));

  const list: PendingGroup[] = [...merged.entries()]
    .filter(([, group]) => group.entries > 0)
    .map(([matchId, group]) => ({
      matchId,
      title: group.title || titleFor(matchId),
      entries: group.entries,
      since: group.since,
    }))
    // Oldest first: the entries most at risk of having been overtaken by another
    // device are the ones that have been waiting longest.
    .sort((a, b) => a.since - b.since);

  return {
    version: 1,
    total: list.reduce((sum, group) => sum + group.entries, 0),
    groups: list,
    savedAt: Date.now(),
  };
};

const persistNow = async () => {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  try {
    await setItem(STORAGE_ITEMS.PENDING_WRITES, buildSnapshot());
  } catch (error) {
    console.warn("Could not record unsynced writes:", error);
  }
};

const persistSoon = () => {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void persistNow();
  }, PERSIST_DEBOUNCE_MS);
};

const liveTotal = (): number => {
  let total = 0;
  groups.forEach((group) => (total += group.entries));
  return total;
};

const onDispatch = (id: number, label: string) => {
  const matchId = matchIdFromLabel(label) ?? context?.matchId ?? UNATTRIBUTED;
  inFlight.set(id, matchId);

  const wasIdle = liveTotal() === 0;
  const group = groups.get(matchId);
  if (group) {
    group.entries += 1;
  } else {
    groups.set(matchId, {
      title: titleFor(matchId),
      entries: 1,
      since: Date.now(),
    });
  }

  // First write of a backlog: record it straight away, so a crash moments later
  // still leaves evidence that this phone is holding data.
  if (wasIdle) void persistNow();
  else persistSoon();
};

const onSettle = (id: number) => {
  const matchId = inFlight.get(id);
  if (matchId === undefined) return;
  inFlight.delete(id);

  const group = groups.get(matchId);
  if (!group) return;
  group.entries -= 1;
  if (group.entries <= 0) groups.delete(matchId);

  // Everything this session wrote is acknowledged. If nothing was carried over
  // either, the phone is clean and the next launch must not ask the question.
  if (liveTotal() === 0 && !carried) void persistNow();
  else persistSoon();
};

/**
 * Registered from `firebase/services/firestore.ts`, which every write goes
 * through, so the recorder is in place before the first one can happen.
 */
export const startRecordingPendingWrites = () => {
  setWriteObserver({ onDispatch, onSettle: (id) => onSettle(id) });
};

/**
 * Reads what the previous session left behind and adopts it, so it shows up in
 * the count alongside anything written from now on. Returns null when this phone
 * has nothing outstanding.
 */
export const loadCarriedOverWrites =
  async (): Promise<PendingSnapshot | null> => {
    try {
      const stored: PendingSnapshot | null = await getItem(
        STORAGE_ITEMS.PENDING_WRITES
      );
      carried = stored && stored.total > 0 ? stored : null;
      carried?.groups.forEach((group) => {
        if (group.matchId !== UNATTRIBUTED) {
          titles.set(group.matchId, group.title);
        }
      });
      return carried;
    } catch (error) {
      console.warn("Could not read the unsynced-write record:", error);
      carried = null;
      return null;
    }
  };

/**
 * Call once Firestore confirms the replayed queue has drained. Nothing else can
 * establish it: those writes were issued by a process that no longer exists.
 */
export const clearCarriedOverWrites = async () => {
  carried = null;
  await persistNow();
};

/** Forgets everything, for the discard path where the queue itself is destroyed. */
export const forgetPendingWrites = async () => {
  groups.clear();
  inFlight.clear();
  titles.clear();
  carried = null;
  context = null;
  await persistNow();
};

/** Test seam only. */
export const __resetPendingWrites = () => {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  groups.clear();
  inFlight.clear();
  titles.clear();
  carried = null;
  context = null;
};

/** Test seam only: drives the observer without going through trackWrite. */
export const __observer = { onDispatch, onSettle };
