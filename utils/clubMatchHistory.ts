import AsyncStorage from "@react-native-async-storage/async-storage";
import { Match } from "@/firebase/models/Match";
import { PlayerMatchStats } from "@/firebase/models/PlayerMatchStats";
import type { playerMatchStats } from "@/types/playerMatchStats";
import type { playerStats } from "@/types/playerStats";

// Firestore allows at most 30 ids in one `in` filter.
const RECENT = 30;
const storageKey = (clubId: string) => `clubMatchHistory:v1:${clubId}`;

/** The figures Balance uses. */
const FIELDS = [
  "runs",
  "ballsFaced",
  "overs",
  "ballsBowled",
  "runsConceded",
  "wickets",
] as const;

export type HistoryMatch = {
  matchId: string;
  timestamp: number;
  playerMatchStats: Pick<playerStats, "playerId" | (typeof FIELDS)[number]>[];
};

/**
 * Packed for storage: every player id once, and per match its id, time and a
 * flat list of player index and figures. Some 700 matches take a few hundred
 * KB, against several MB as Firestore documents.
 */
type Packed = { players: string[]; matches: [string, number, number[]][] };
const STEP = FIELDS.length + 1;

const pack = (history: HistoryMatch[]): Packed => {
  const index = new Map<string, number>();
  const matches = history.map((m): Packed["matches"][number] => [
    m.matchId,
    m.timestamp,
    m.playerMatchStats.flatMap((line) => {
      if (!index.has(line.playerId)) index.set(line.playerId, index.size);
      return [index.get(line.playerId)!, ...FIELDS.map((f) => line[f])];
    }),
  ]);
  return { players: [...index.keys()], matches };
};

const unpack = ({ players, matches }: Packed): HistoryMatch[] =>
  matches.map(([matchId, timestamp, flat]) => ({
    matchId,
    timestamp,
    playerMatchStats: Array.from({ length: flat.length / STEP }, (_, i) => {
      const at = i * STEP;
      const line = { playerId: players[flat[at]] } as Record<string, unknown>;
      FIELDS.forEach((f, j) => (line[f] = flat[at + 1 + j]));
      return line as HistoryMatch["playerMatchStats"][number];
    }),
  }));

const num = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) ? v : 0;

const trim = (doc: playerMatchStats): HistoryMatch => ({
  matchId: doc.matchId,
  timestamp: num(doc.timestamp),
  playerMatchStats: (doc.playerMatchStats ?? []).map((line) => {
    const out = { playerId: line.playerId } as Record<string, unknown>;
    FIELDS.forEach((f) => (out[f] = num(line[f])));
    return out as HistoryMatch["playerMatchStats"][number];
  }),
});

/** The history as last saved on this phone, or null. */
export const loadSavedClubMatchHistory = async (
  clubId: string,
): Promise<HistoryMatch[] | null> => {
  try {
    const raw = await AsyncStorage.getItem(storageKey(clubId));
    return raw ? unpack(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
};

/**
 * Every match's player stats for a club, up to date. The whole history is
 * downloaded once per phone; after that only the latest matches are fetched and
 * added to the saved copy. Throws when it can't be loaded.
 */
export const loadClubMatchHistory = async (
  clubId: string,
): Promise<HistoryMatch[]> => {
  const recentIds = await Match.getLatestMatchIds(clubId, RECENT);
  if (recentIds.length === 0) return [];

  const byMatch = new Map(
    ((await loadSavedClubMatchHistory(clubId)) ?? []).map((m) => [
      m.matchId,
      m,
    ]),
  );
  // If none of the latest are saved, some before them may be missing too.
  if (recentIds.some((id) => byMatch.has(id))) {
    const recent = await PlayerMatchStats.getByMatchIds(clubId, recentIds);
    recent.forEach((doc) => byMatch.set(doc.matchId, trim(doc)));
  } else {
    const all = await PlayerMatchStats.getAllFromClub(clubId);
    // Offline, Firestore answers with whatever happens to be on the phone.
    if (all.fromCache) throw new Error("Match history needs a connection");
    byMatch.clear();
    all.stats.forEach((doc) => byMatch.set(doc.matchId, trim(doc)));
  }

  const history = [...byMatch.values()];
  // Not being able to save only means fetching it again next time.
  await AsyncStorage.setItem(
    storageKey(clubId),
    JSON.stringify(pack(history)),
  ).catch((e) => console.log("couldn't save past matches", e));
  return history;
};
