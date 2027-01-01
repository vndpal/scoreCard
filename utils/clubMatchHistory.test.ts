import AsyncStorage from "@react-native-async-storage/async-storage";
import { Match } from "../firebase/models/Match";
import { PlayerMatchStats } from "../firebase/models/PlayerMatchStats";
import { loadClubMatchHistory } from "./clubMatchHistory";

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("../firebase/models/Match", () => ({
  Match: { getLatestMatchIds: jest.fn() },
}));
jest.mock("../firebase/models/PlayerMatchStats", () => ({
  PlayerMatchStats: {
    getAllFromClub: jest.fn(),
    getAllFromClubCache: jest.fn(),
    getByMatchIds: jest.fn(),
  },
}));

const latest = Match.getLatestMatchIds as jest.Mock;
const full = PlayerMatchStats.getAllFromClub as jest.Mock;
const cache = PlayerMatchStats.getAllFromClubCache as jest.Mock;
const byIds = PlayerMatchStats.getByMatchIds as jest.Mock;

/** Matches m<from> to m<to>, newest first, like the app's query. */
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `m${to - i}`);
const docs = (ids: string[], note = "") => ids.map((matchId) => ({ matchId, note }));

beforeEach(async () => {
  [latest, full, cache, byIds].forEach((m) => m.mockReset());
  await AsyncStorage.clear();
  latest.mockResolvedValue(range(71, 100));
  full.mockResolvedValue({ stats: docs(range(1, 100)), fromCache: false });
});

it("downloads everything once, then only the latest matches", async () => {
  expect(await loadClubMatchHistory("c")).toHaveLength(100);

  latest.mockResolvedValue(range(73, 102));
  cache.mockResolvedValue(docs(range(1, 100), "old"));
  byIds.mockResolvedValue(docs(range(73, 102), "fresh"));
  const again = (await loadClubMatchHistory("c")) as unknown as { matchId: string; note: string }[];

  expect(full).toHaveBeenCalledTimes(1);
  expect(again).toHaveLength(102);
  expect(again.find((d) => d.matchId === "m80")?.note).toBe("fresh");
});

it.each([
  ["matches were missed", range(1, 60)],
  ["a live match was seen after missing others", ["m100", ...range(1, 60)]],
  ["the cache was trimmed", range(50, 100)],
])("downloads everything again when %s", async (_why, cached) => {
  await AsyncStorage.setItem("clubMatchHistoryCount:c", "60");
  cache.mockResolvedValue(docs(cached));
  expect(await loadClubMatchHistory("c")).toHaveLength(100);
  expect(full).toHaveBeenCalledTimes(1);
});

it("fails rather than use the few matches on an offline phone", async () => {
  full.mockResolvedValue({ stats: docs(["m100"]), fromCache: true });
  await expect(loadClubMatchHistory("c")).rejects.toThrow();
});
