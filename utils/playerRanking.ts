import type { playerCareerStats } from "@/types/playerCareerStats";

export type Discipline = "batting" | "bowling" | "fielding";

export type StatDef = {
  key: string;
  /** Column heading. */
  label: string;
  /** What the heading stands for, read out by screen readers. */
  name: string;
  /** Share of the row's width; every column has to fit a phone. */
  width: number;
  value: (row: playerCareerStats) => number;
  format?: (row: playerCareerStats) => string;
  /** The lower number is listed first (economy, runs given). */
  lowerIsBetter?: boolean;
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
  width: 27,
  value: fieldingTotal,
};
const WINS = count("matchesWon", "W", "Wins", 28);
const MATCHES = count("matches", "M", "Matches", 28);

/** Every stat, in column order. The first one is the default ranking. */
export const STATS: Record<Discipline, StatDef[]> = {
  batting: [
    count("runs", "Runs", "Runs", 39),
    count("ballsFaced", "Balls", "Balls faced", 37),
    {
      key: "strikeRate",
      label: "SR",
      name: "Strike rate",
      width: 47,
      value: (row) => num(row.strikeRate),
      format: (row) => formatRate(row.strikeRate, 1),
    },
    {
      key: "average",
      label: "Avg",
      name: "Average",
      width: 38,
      value: (row) => num(row.average),
      format: (row) => formatRate(row.average, 1),
    },
    count("sixes", "6s", "Sixes", 29),
    count("fours", "4s", "Fours", 29),
    count("notOuts", "NO", "Not outs", 27),
    count("innings", "Inn", "Innings", 30),
    FIELDING,
    WINS,
    MATCHES,
  ],
  bowling: [
    count("wickets", "Wkts", "Wickets", 38),
    {
      key: "overs",
      label: "Overs",
      name: "Overs",
      width: 42,
      value: ballsBowledTotal,
      format: formatOvers,
    },
    {
      key: "bowlingEconomy",
      label: "Econ",
      name: "Economy",
      width: 46,
      value: (row) => num(row.bowlingEconomy),
      format: (row) =>
        ballsBowledTotal(row) > 0 ? num(row.bowlingEconomy).toFixed(2) : "-",
      lowerIsBetter: true,
    },
    count("runsConceded", "Runs", "Runs given", 40, true),
    count("extras", "Ext", "Extras", 31, true),
    count("sixesConceded", "6s", "Sixes given", 29, true),
    count("foursConceded", "4s", "Fours given", 29, true),
    FIELDING,
    WINS,
    MATCHES,
  ],
  fielding: [
    { ...FIELDING, label: "Total", name: "All dismissals", width: 22 },
    count("catches", "Catches", "Catches", 27),
    count("runOuts", "Run outs", "Run outs", 30),
    count("stumpings", "Stumpings", "Stumpings", 36),
    { ...WINS, label: "Wins", width: 20 },
    { ...MATCHES, label: "Matches", width: 27 },
  ],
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
