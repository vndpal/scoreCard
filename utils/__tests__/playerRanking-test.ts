import { rankPlayers, STATS, displayStat } from "@/utils/playerRanking";
import type { playerCareerStats } from "@/types/playerCareerStats";

const player = (playerId: string, over: Partial<playerCareerStats>) =>
  ({ playerId, ...over }) as playerCareerStats;
const stat = (d: keyof typeof STATS, key: string) =>
  STATS[d].find((s) => s.key === key)!;
const order = (r: ReturnType<typeof rankPlayers>) =>
  r.players.map((p) => [p.row.playerId, p.rank]);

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

  it("puts the lowest economy first and leaves out players who never bowled", () => {
    const rows = [
      player("never", { overs: 0, ballsBowled: 0, bowlingEconomy: NaN }),
      player("dear", { overs: 10, ballsBowled: 0, bowlingEconomy: 11 }),
      player("tight", { overs: 8, ballsBowled: 2, bowlingEconomy: 6.5 }),
    ];
    const r = rankPlayers(rows, "bowling", stat("bowling", "bowlingEconomy"));
    expect(order(r)).toEqual([
      ["tight", 1],
      ["dear", 2],
    ]);
    expect(r.absent.map((p) => p.playerId)).toEqual(["never"]);
  });

  it("does not let one lucky ball lead the strike rate list", () => {
    const rows = [
      player("oneBall", { runs: 6, ballsFaced: 1, strikeRate: 600 }),
      player("regular", { runs: 90, ballsFaced: 45, strikeRate: 200 }),
    ];
    const r = rankPlayers(rows, "batting", stat("batting", "strikeRate"));
    expect(order(r)).toEqual([
      ["regular", 1],
      ["oneBall", null],
    ]);
    expect(r.minBalls).toBe(30);
  });

  it("drops the minimum while nobody has reached it", () => {
    const rows = [
      player("a", { runs: 6, ballsFaced: 6, strikeRate: 100 }),
      player("b", { runs: 12, ballsFaced: 6, strikeRate: 200 }),
    ];
    const r = rankPlayers(rows, "batting", stat("batting", "strikeRate"));
    expect(order(r)).toEqual([
      ["b", 1],
      ["a", 2],
    ]);
    expect(r.minBalls).toBe(0);
  });

  it("copes with old records that have no fielding or win fields", () => {
    const row = player("old", { runs: 5, ballsFaced: 5, matchesWon: NaN });
    expect(rankPlayers([row], "fielding", stat("fielding", "fielding")).players).toEqual([]);
    expect(displayStat(stat("batting", "matchesWon"), row)).toBe("0");
  });
});
