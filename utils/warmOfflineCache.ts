import { Alert } from "react-native";
import { isNetworkGateHeld } from "@/firebase";
import { firestoreService } from "@/firebase/services/firestore";
import { Player } from "@/firebase/models/Player";
import { PlayerCareerStats } from "@/firebase/models/PlayerCareerStats";
import { STORAGE_ITEMS } from "@/constants/StorageItems";
import { getItem, setItem } from "./asyncStorage";
import { withTimeout } from "./offlineSupport";

/**
 * Fills the local Firestore cache so the app keeps working after the scorer puts
 * the phone in airplane mode.
 *
 * Reading a collection writes it into the cache, so a read-through while online
 * is all this takes. It matters because an offline query returns whatever happens
 * to be local *with no indication that the result is partial* — which is how
 * `updatePlayerCareerStats` ends up silently skipping players and producing a
 * match that looks complete but has statistics missing.
 */

/**
 * Ordered by consequence, because a warm-up on a poor connection may only get
 * part way through. `players` and `playerCareerStats` come first: without them a
 * match cannot be scored correctly at all. `matches` is last — history is not
 * needed to score a *new* match.
 *
 * `matchScores` and its `balls` sub-collection are deliberately excluded; they
 * run to thousands of documents and nothing needs them offline.
 *
 * Everything filters on `clubId`, a superset of what the screens query. Warming a
 * narrower slice than the app queries would reintroduce the silent-partial-result
 * problem this exists to prevent.
 */
const COLLECTIONS = [
  "players",
  "playerCareerStats",
  "teams",
  "teamPlayerMapping",
  "tournaments",
  "playerTournamentStats",
  "tournamentStandings",
  "matches",
] as const;

/** Per collection, so one slow collection cannot starve the rest. */
const COLLECTION_TIMEOUT_MS = 3000;

/** A verified cache younger than this is not re-fetched. */
export const WARM_CACHE_MAX_AGE_MS = 15 * 60 * 1000;

export type OfflineReadiness = {
  /**
   * verified — everything cached and every player has a career-stats row
   * partial  — some collections cached; scoring works but stats may be skipped
   * cold     — nothing usable cached; a match cannot be scored
   */
  state: "verified" | "partial" | "cold";
  at: number;
  counts: Record<string, number>;
  /** Collections that could not be fetched this time. */
  missing: string[];
  /** Players with no cached career-stats row — these get skipped at match end. */
  playersWithoutStats: number;
};

const COLD: OfflineReadiness = {
  state: "cold",
  at: 0,
  counts: {},
  missing: [...COLLECTIONS],
  playersWithoutStats: 0,
};

export const getReadiness = async (): Promise<OfflineReadiness> =>
  (await getItem(STORAGE_ITEMS.OFFLINE_CACHE)) ?? COLD;

/**
 * The check that actually matters: is there a cached career-stats row for every
 * cached player? That is the precise condition under which match completion
 * silently skips a player, so verify it rather than inferring from counts.
 *
 * Reads only from the cache, so it costs nothing and works offline.
 */
const countPlayersWithoutStats = async (): Promise<number> => {
  try {
    const [players, stats] = await Promise.all([
      Player.getAllFromCache(),
      PlayerCareerStats.getAllFromCache(),
    ]);
    const haveStats = new Set(stats.map((s) => s.playerId));
    return players.filter((p) => !haveStats.has(p.id)).length;
  } catch {
    // Cache not readable yet — treat as "cannot confirm".
    return -1;
  }
};

/**
 * Refreshes the cache and records what succeeded. Never throws.
 *
 * Only re-fetches collections that are still missing, so repeated attempts across
 * the day converge even on a connection that never manages a clean run.
 */
export const warmOfflineCache = async (
  clubId: string
): Promise<OfflineReadiness> => {
  const previous = await getReadiness();
  const counts: Record<string, number> = { ...previous.counts };
  const missing: string[] = [];

  if (!clubId) {
    return previous;
  }

  // Uploads are being held pending the scorer's decision about unsynced entries,
  // so every server read here would fail and be recorded as a missing
  // collection — quietly downgrading a verified cache to "partial" and putting a
  // false warning in front of the next match. Report the cache as it stands.
  if (isNetworkGateHeld()) {
    return previous;
  }

  const filters = [{ field: "clubId", operator: "==" as const, value: clubId }];

  for (const name of COLLECTIONS) {
    // Resume: keep what a previous attempt already managed to cache.
    const alreadyHave = previous.state === "verified" && counts[name] > 0;
    if (alreadyHave) continue;

    try {
      counts[name] = await withTimeout(
        firestoreService.fetchFromServer(name, filters),
        COLLECTION_TIMEOUT_MS
      );
    } catch {
      missing.push(name);
    }
  }

  const playersWithoutStats = await countPlayersWithoutStats();
  const hasPlayers = (counts.players ?? 0) > 0;

  const state: OfflineReadiness["state"] = !hasPlayers
    ? "cold"
    : missing.length === 0 && playersWithoutStats === 0
    ? "verified"
    : "partial";

  const readiness: OfflineReadiness = {
    state,
    at: Date.now(),
    counts,
    missing,
    playersWithoutStats: Math.max(playersWithoutStats, 0),
  };

  await setItem(STORAGE_ITEMS.OFFLINE_CACHE, readiness);
  return readiness;
};

/** True when a verified cache was refreshed recently enough to trust as-is. */
export const isWarmedRecently = async (
  maxAgeMs: number = WARM_CACHE_MAX_AGE_MS
): Promise<boolean> => {
  const readiness = await getReadiness();
  return readiness.state === "verified" && Date.now() - readiness.at < maxAgeMs;
};

export const totalCached = (readiness: OfflineReadiness | null): number =>
  readiness ? Object.values(readiness.counts).reduce((sum, n) => sum + n, 0) : 0;

/**
 * The gate in front of creating a tournament or a match.
 *
 * Deliberately keyed on whether this device *can score offline*, not on whether
 * it has internet: a device that prepared this morning is perfectly safe on match
 * 8 of 15 with no signal, and refusing there would break the very workflow this
 * is meant to support.
 *
 * Resolves true if the caller should proceed.
 */
export const ensureOfflineReady = async (clubId: string): Promise<boolean> => {
  if (await isWarmedRecently()) {
    return true;
  }

  const readiness = await warmOfflineCache(clubId);

  if (readiness.state === "verified") {
    return true;
  }

  const detail =
    readiness.playersWithoutStats > 0
      ? `${readiness.playersWithoutStats} player(s) have no saved records on this phone.`
      : "Some data could not be downloaded.";

  return new Promise<boolean>((resolve) => {
    if (readiness.state === "cold") {
      Alert.alert(
        "No offline data on this phone",
        "Nothing has been downloaded yet, so player and team lists will be " +
          "empty and statistics will not update. Connect to the internet and " +
          "try again.",
        [
          { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
          {
            text: "Continue anyway",
            style: "destructive",
            onPress: () => resolve(true),
          },
        ],
        { cancelable: true, onDismiss: () => resolve(false) }
      );
      return;
    }

    Alert.alert(
      "Offline data is incomplete",
      `${detail} You can carry on, but some statistics may not update. ` +
        "Connect to the internet and try again to be safe.",
      [
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
        { text: "Continue", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) }
    );
  });
};
