import AsyncStorage from "@react-native-async-storage/async-storage";
import { Match } from "../firebase/models/Match";
import { PlayerMatchStats } from "../firebase/models/PlayerMatchStats";
import {
  loadClubMatchHistory,
  loadSavedClubMatchHistory,
} from "./clubMatchHistory";

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("../firebase/models/Match", () => ({
  Match: { getLatestMatchIds: jest.fn() },
}));
jest.mock("../firebase/models/PlayerMatchStats", () => ({
  PlayerMatchStats: {
    getAllFromClub: jest.fn(),
    getByMatchIds: jest.fn(),
  },
}));

const latest = Match.getLatestMatchIds as jest.Mock;
const full = PlayerMatchStats.getAllFromClub as jest.Mock;
const byIds = PlayerMatchStats.getByMatchIds as jest.Mock;

/** Matches m<from> to m<to>, newest first, like the app's query. */
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `m${to - i}`);
const docs = (ids: string[], runs = 1) =>
  ids.map((matchId) => ({
    matchId,
    timestamp: Number(matchId.slice(1)),
    playerMatchStats: [
      { playerId: "a", name: "A", runs, ballsFaced: 2, overs: 3, ballsBowled: 4, runsConceded: 5, wickets: 6 },
      { playerId: "b", name: "B", runs: 7 },
    ],
  }));

beforeEach(async () => {
  [latest, full, byIds].forEach((m) => m.mockReset());
  await AsyncStorage.clear();
  latest.mockResolvedValue(range(71, 100));
  full.mockResolvedValue({ stats: docs(range(1, 100)), fromCache: false });
});

it("downloads everything once, then only the latest matches", async () => {
  expect(await loadSavedClubMatchHistory("c")).toBeNull();
  const first = await loadClubMatchHistory("c");
  expect(first).toHaveLength(100);
  expect(await loadSavedClubMatchHistory("c")).toEqual(first);
  expect(first[0].playerMatchStats).toEqual([
    { playerId: "a", runs: 1, ballsFaced: 2, overs: 3, ballsBowled: 4, runsConceded: 5, wickets: 6 },
    { playerId: "b", runs: 7, ballsFaced: 0, overs: 0, ballsBowled: 0, runsConceded: 0, wickets: 0 },
  ]);

  latest.mockResolvedValue(range(73, 102));
  byIds.mockResolvedValue(docs(range(73, 102), 50));
  const again = await loadClubMatchHistory("c");

  expect(full).toHaveBeenCalledTimes(1);
  expect(again).toHaveLength(102);
  const runs = (id: string) =>
    again.find((m) => m.matchId === id)?.playerMatchStats[0].runs;
  expect([runs("m80"), runs("m60")]).toEqual([50, 1]);
  expect(await loadSavedClubMatchHistory("c")).toEqual(again);
});

it("downloads everything again when matches were missed", async () => {
  await loadClubMatchHistory("c");
  latest.mockResolvedValue(range(171, 200));
  full.mockResolvedValue({ stats: docs(range(1, 200)), fromCache: false });
  expect(await loadClubMatchHistory("c")).toHaveLength(200);
  expect(full).toHaveBeenCalledTimes(2);
});

it("keeps clubs apart and ignores a damaged copy", async () => {
  await loadClubMatchHistory("c");
  expect(await loadSavedClubMatchHistory("other")).toBeNull();
  await AsyncStorage.setItem("clubMatchHistory:v1:c", "{broken");
  expect(await loadSavedClubMatchHistory("c")).toBeNull();
  expect(await loadClubMatchHistory("c")).toHaveLength(100);
});

it("fails rather than use the few matches on an offline phone", async () => {
  full.mockResolvedValue({ stats: docs(["m100"]), fromCache: true });
  await expect(loadClubMatchHistory("c")).rejects.toThrow();
});
