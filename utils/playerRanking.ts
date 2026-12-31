import type { playerCareerStats } from "@/types/playerCareerStats";

export type Discipline = "batting" | "bowling" | "fielding";

export type StatDef = {
  key: string;
  /** Column heading. */
  label: string;
  /** What the heading stands for, read out by screen readers. */
  name: string;
  /** Column width in dp. */
  width: number;
  value: (row: playerCareerStats) => number;
  format?: (row: playerCareerStats) => string;
  /** The lower number is listed first (economy, runs given). */
  lowerIsBetter?: boolean;
  /** Worth celebrating: sorting by it hands out medals. */
  prized?: boolean;
};

const num = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) ? v : 0;

export const ballsBowledTotal = (row: playerCareerStats) =>
  num(row.overs) * 6 + num(row.ballsBowled);

export const fieldingTotal = (row: playerCareerStats) =>
  num(row.catches) + num(row.runOuts) + num(row.stumpings);

export const formatOvers = (row: playerCareerStats) =>
  `${num(row.overs)}${num(row.ballsBowled) > 0 ? `.${row.ballsBowled}` : ""}`;

export const formatRate = (value: number, digits: number) =>
  num(value) ? value.toFixed(digits) : "-";

const count = (
  key: keyof playerCareerStats,
  label: string,
  name: string,
  width: number,
  lowerIsBetter = false,
): StatDef => ({
  key,
  label,
  name,
  width,
  lowerIsBetter,
  value: (row) => num(row[key]),
});

const FIELDING: StatDef = {
  key: "fielding",
  label: "Ct",
  name: "Catches, run outs and stumpings",
  width: 50,
  value: fieldingTotal,
};
const WINS = count("matchesWon", "W", "Wins", 50);
const MATCHES = count("matches", "M", "Matches", 50);

const PRIZED = new Set([
  "runs",
  "strikeRate",
  "average",
  "sixes",
  "fours",
  "wickets",
  "bowlingEconomy",
  "fielding",
  "catches",
  "runOuts",
  "stumpings",
  "matchesWon",
]);

const markPrized = (stats: StatDef[]) =>
  stats.map((stat) => ({ ...stat, prized: PRIZED.has(stat.key) }));

/** Every stat, in column order. The first one is the default ranking. */
export const STATS: Record<Discipline, StatDef[]> = {
  batting: markPrized([
    count("runs", "Runs", "Runs", 62),
    count("ballsFaced", "Balls", "Balls faced", 62),
    {
      key: "strikeRate",
      label: "SR",
      name: "Strike rate",
      width: 66,
      value: (row) => num(row.strikeRate),
      format: (row) => formatRate(row.strikeRate, 1),
    },
    {
      key: "average",
      label: "Avg",
      name: "Average",
      width: 60,
      value: (row) => num(row.average),
      format: (row) => formatRate(row.average, 1),
    },
    count("sixes", "6s", "Sixes", 50),
    count("fours", "4s", "Fours", 50),
    count("notOuts", "NO", "Not outs", 50),
    count("innings", "Inn", "Innings", 50),
    FIELDING,
    WINS,
    MATCHES,
  ]),
  bowling: markPrized([
    count("wickets", "Wkts", "Wickets", 62),
    {
      key: "overs",
      label: "Overs",
      name: "Overs",
      width: 64,
      value: ballsBowledTotal,
      format: formatOvers,
    },
    {
      key: "bowlingEconomy",
      label: "Econ",
      name: "Economy",
      width: 66,
      value: (row) => num(row.bowlingEconomy),
      format: (row) =>
        ballsBowledTotal(row) > 0 ? num(row.bowlingEconomy).toFixed(2) : "-",
      lowerIsBetter: true,
    },
    count("runsConceded", "Runs", "Runs given", 62, true),
    count("extras", "Ext", "Extras", 54, true),
    count("sixesConceded", "6s", "Sixes given", 50, true),
    count("foursConceded", "4s", "Fours given", 50, true),
    FIELDING,
    WINS,
    MATCHES,
  ]),
  fielding: markPrized([
    { ...FIELDING, label: "Total", name: "All dismissals", width: 64 },
    count("catches", "Catches", "Catches", 78),
    count("runOuts", "Run outs", "Run outs", 82),
    count("stumpings", "Stumpings", "Stumpings", 92),
    { ...WINS, label: "Wins", width: 62 },
    { ...MATCHES, label: "Matches", width: 80 },
  ]),
};

export const displayStat = (stat: StatDef, row: playerCareerStats) =>
  stat.format ? stat.format(row) : String(stat.value(row));

const tookPart = (row: playerCareerStats, discipline: Discipline) => {
  if (discipline === "batting") return num(row.ballsFaced) > 0 || num(row.runs) > 0;
  if (discipline === "bowling") return ballsBowledTotal(row) > 0;
  return fieldingTotal(row) > 0;
};

/** Splits level players: strike rate for batters, economy for bowlers. */
const tieBreak = (
  a: playerCareerStats,
  b: playerCareerStats,
  discipline: Discipline,
) => {
  if (discipline === "batting") {
    return num(b.runs) - num(a.runs) || num(b.strikeRate) - num(a.strikeRate);
  }
  if (discipline === "bowling") {
    return (
      num(b.wickets) - num(a.wickets) ||
      num(a.bowlingEconomy) - num(b.bowlingEconomy)
    );
  }
  return fieldingTotal(b) - fieldingTotal(a);
};

export type RankedPlayer = {
  row: playerCareerStats;
  /** Level players share a rank. null = nothing to rank them on yet. */
  rank: number | null;
};

/**
 * Every player, best first. Those who never batted, bowled or fielded come
 * last without a rank, so an empty economy can't lead the list.
 */
export const rankPlayers = (
  rows: playerCareerStats[],
  discipline: Discipline,
  stat: StatDef,
): RankedPlayer[] => {
  const present = rows
    .filter((row) => tookPart(row, discipline))
    .sort((a, b) => {
      const diff = stat.value(b) - stat.value(a);
      return (stat.lowerIsBetter ? -diff : diff) || tieBreak(a, b, discipline);
    });

  const players: RankedPlayer[] = [];
  present.forEach((row, i) => {
    const previous = players[i - 1];
    const level =
      previous && displayStat(stat, previous.row) === displayStat(stat, row);
    players.push({ row, rank: level ? previous.rank : i + 1 });
  });
  rows
    .filter((row) => !tookPart(row, discipline))
    .forEach((row) => players.push({ row, rank: null }));

  return players;
};

/**
 * Who holds the best figure in a column: the most, or the fewest where low is
 * good. Everyone level on it counts, but when that is most of the players it
 * says nothing, so then nobody does.
 */
export const bestAt = (
  rows: playerCareerStats[],
  discipline: Discipline,
  stat: StatDef,
): Set<string> => {
  // Someone who never bowled hasn't given away the fewest runs. For the rest
  // everyone counts: a player who never batted can still have most catches.
  const pool = stat.lowerIsBetter
    ? rows.filter((row) => tookPart(row, discipline))
    : rows.filter((row) => stat.value(row) > 0);
  if (pool.length === 0) return new Set();

  const values = pool.map(stat.value);
  const best = stat.lowerIsBetter ? Math.min(...values) : Math.max(...values);
  const shown = displayStat(stat, pool[values.indexOf(best)]);
  const holders = pool.filter((row) => displayStat(stat, row) === shown);
  const tooMany = holders.length > 1 && holders.length > pool.length / 2;
  return new Set(tooMany ? [] : holders.map((row) => row.playerId));
};

/** Gold, silver and bronze, unless so many are level that it means nothing. */
export const medalsFor = (
  players: RankedPlayer[],
  stat: StatDef | undefined,
): Map<string, 1 | 2 | 3> => {
  const podium = players.filter(
    (p) => p.rank !== null && p.rank <= 3 && !!stat && stat.value(p.row) > 0,
  );
  return new Map(
    stat?.prized && podium.length <= 5
      ? podium.map((p) => [p.row.playerId, p.rank as 1 | 2 | 3])
      : [],
  );
};

/** How far a sorted column's bar fills its cell: 1 for the best player. */
export const barLength = (
  stat: StatDef,
  row: playerCareerStats,
  best: number,
): number => {
  const value = stat.value(row);
  if (value <= 0 || best <= 0) return 0;
  return Math.min(1, stat.lowerIsBetter ? best / value : value / best);
};
