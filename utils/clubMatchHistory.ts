import AsyncStorage from "@react-native-async-storage/async-storage";
import { Match } from "@/firebase/models/Match";
import { PlayerMatchStats } from "@/firebase/models/PlayerMatchStats";
import type { playerMatchStats } from "@/types/playerMatchStats";

// Firestore allows at most 30 ids in one `in` filter.
const RECENT = 30;
const markerKey = (clubId: string) => `clubMatchHistoryCount:${clubId}`;

/**
 * Every match's player stats for a club. The whole history is several MB, so
 * it is downloaded once per phone and then read from Firestore's own cache,
 * with only the latest matches fetched again. Throws when it can't be loaded.
 */
export const loadClubMatchHistory = async (
  clubId: string,
): Promise<playerMatchStats[]> => {
  const recentIds = await Match.getLatestMatchIds(clubId, RECENT);
  if (recentIds.length === 0) return [];

  const known = Number(await AsyncStorage.getItem(markerKey(clubId)));
  if (known > 0) {
    const cached = await PlayerMatchStats.getAllFromClubCache(clubId);
    const byMatch = new Map(cached.map((s) => [s.matchId, s]));
    // If none of the older recent matches are here, some before them may be
    // missing too. Fewer than `known` means the cache was trimmed.
    const hasNoGap =
      recentIds.length < RECENT ||
      recentIds.slice(RECENT / 2).some((id) => byMatch.has(id));
    if (cached.length >= known && hasNoGap) {
      const recent = await PlayerMatchStats.getByMatchIds(clubId, recentIds);
      recent.forEach((s) => byMatch.set(s.matchId, s));
      return [...byMatch.values()];
    }
  }

  const all = await PlayerMatchStats.getAllFromClub(clubId);
  // Offline, Firestore answers with whatever happens to be on the phone.
  if (all.fromCache) throw new Error("Match history needs a connection");
  await AsyncStorage.setItem(markerKey(clubId), String(all.stats.length));
  return all.stats;
};
