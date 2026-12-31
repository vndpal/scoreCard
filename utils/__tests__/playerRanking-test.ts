import { rankPlayers, STATS, displayStat } from "@/utils/playerRanking";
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
