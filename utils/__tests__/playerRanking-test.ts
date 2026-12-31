import {
  barLength,
  bestAt,
  displayStat,
  medalsFor,
  rankPlayers,
  STATS,
} from "@/utils/playerRanking";
import type { playerCareerStats } from "@/types/playerCareerStats";

const player = (playerId: string, over: Partial<playerCareerStats>) =>
  ({ playerId, ...over }) as playerCareerStats;
const stat = (d: keyof typeof STATS, key: string) =>
  STATS[d].find((s) => s.key === key)!;
const order = (r: ReturnType<typeof rankPlayers>) =>
  r.map((p) => [p.row.playerId, p.rank]);

describe("rankPlayers", () => {
  it("ranks by the stat, shares a rank when level, and splits ties by strike rate", () => {
    const rows = [
      player("a", { runs: 50, ballsFaced: 40, strikeRate: 125 }),
      player("b", { runs: 80, ballsFaced: 40, strikeRate: 200 }),
      player("c", { runs: 50, ballsFaced: 25, strikeRate: 200 }),
      player("d", { runs: 10, ballsFaced: 10, strikeRate: 100 }),
    ];
    expect(order(rankPlayers(rows, "batting", stat("batting", "runs")))).toEqual([
      ["b", 1],
      ["c", 2],
      ["a", 2],
      ["d", 4],
    ]);
  });

  it("puts the lowest economy first and keeps players who never bowled at the end", () => {
    const rows = [
      player("never", { overs: 0, ballsBowled: 0, bowlingEconomy: NaN }),
      player("dear", { overs: 10, ballsBowled: 0, bowlingEconomy: 11 }),
      player("tight", { overs: 8, ballsBowled: 2, bowlingEconomy: 6.5 }),
    ];
    const r = rankPlayers(rows, "bowling", stat("bowling", "bowlingEconomy"));
    expect(order(r)).toEqual([
      ["tight", 1],
      ["dear", 2],
      ["never", null],
    ]);
  });

  it("ranks everyone on strike rate, however few balls they faced", () => {
    const rows = [
      player("regular", { runs: 90, ballsFaced: 45, strikeRate: 200 }),
      player("oneBall", { runs: 6, ballsFaced: 1, strikeRate: 600 }),
    ];
    expect(
      order(rankPlayers(rows, "batting", stat("batting", "strikeRate"))),
    ).toEqual([
      ["oneBall", 1],
      ["regular", 2],
    ]);
  });

  it("copes with old records that have no fielding or win fields", () => {
    const row = player("old", { runs: 5, ballsFaced: 5, matchesWon: NaN });
    expect(order(rankPlayers([row], "fielding", stat("fielding", "fielding")))).toEqual([["old", null]]);
    expect(displayStat(stat("batting", "matchesWon"), row)).toBe("0");
  });
});

describe("the fun touches", () => {
  const sixes = stat("batting", "sixes");
  const hitter = (id: string, n: number) =>
    player(id, { runs: 10, ballsFaced: 10, sixes: n });

  it("gives medals to the top three and marks the best figure", () => {
    const rows = [hitter("a", 9), hitter("b", 7), hitter("c", 5), hitter("d", 1)];
    expect([...medalsFor(rankPlayers(rows, "batting", sixes), sixes)]).toEqual([
      ["a", 1],
      ["b", 2],
      ["c", 3],
    ]);
    expect([...bestAt(rows, "batting", sixes)]).toEqual(["a"]);
  });

  it("gives none when everyone is level or at zero", () => {
    const level = ["a", "b", "c", "d", "e", "f"].map((id) => hitter(id, 2));
    expect(medalsFor(rankPlayers(level, "batting", sixes), sixes).size).toBe(0);
    expect(bestAt(level, "batting", sixes).size).toBe(0);
    expect(bestAt([hitter("a", 0)], "batting", sixes).size).toBe(0);
  });

  it("marks every column, and all who are level for the best", () => {
    const rows = [
      player("a", { runs: 9, ballsFaced: 30, matches: 5, catches: 2 }),
      player("b", { runs: 8, ballsFaced: 20, matches: 5, catches: 1 }),
      player("c", { runs: 7, ballsFaced: 10, matches: 4, catches: 1 }),
      player("neverBatted", { matches: 3, catches: 4 }),
    ];
    const bests = (key: string) => [...bestAt(rows, "batting", stat("batting", key))];
    expect(bests("ballsFaced")).toEqual(["a"]);
    expect(bests("matches")).toEqual(["a", "b"]);
    expect(bests("fielding")).toEqual(["neverBatted"]);
  });

  it("marks the fewest extras, but only among players who bowled", () => {
    const rows = [
      player("never", { extras: 0 }),
      player("wild", { overs: 4, extras: 6 }),
      player("tidy", { overs: 4, extras: 1 }),
    ];
    expect([...bestAt(rows, "bowling", stat("bowling", "extras"))]).toEqual(["tidy"]);
  });

  it("fills the bar fully for the best economy, not the highest", () => {
    const econ = stat("bowling", "bowlingEconomy");
    expect(barLength(econ, player("a", { bowlingEconomy: 5 }), 5)).toBe(1);
    expect(barLength(econ, player("b", { bowlingEconomy: 10 }), 5)).toBe(0.5);
  });
});
