import type { playerCareerStats } from "@/types/playerCareerStats";

export type Discipline = "batting" | "bowling" | "fielding";

export type StatDef = {
  key: string;
  /** On the chip. */
  label: string;
  /** Above the leader, e.g. "Most runs". */
  leader: string;
  value: (row: playerCareerStats) => number;
  format?: (row: playerCareerStats) => string;
  /** A lower number is the better one (economy). */
  lowerIsBetter?: boolean;
  /** An average rather than a count, so it needs a minimum to be fair. */
  isRate?: boolean;
};

/** Same minimum the stats website uses for its strike rate and economy lists. */
export const MIN_BALLS_FOR_RATES = 30;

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
  leader: string,
): StatDef => ({ key, label, leader, value: (row) => num(row[key]) });

const WINS = count("matchesWon", "Wins", "Most wins");
const MATCHES = count("matches", "Matches", "Most matches");

export const STATS: Record<Discipline, StatDef[]> = {
  batting: [
    count("runs", "Runs", "Most runs"),
    {
      key: "strikeRate",
      label: "Strike rate",
      leader: "Best strike rate",
      value: (row) => num(row.strikeRate),
      format: (row) => formatRate(row.strikeRate, 1),
      isRate: true,
    },
    {
      key: "average",
      label: "Average",
      leader: "Best average",
      value: (row) => num(row.average),
      format: (row) => formatRate(row.average, 1),
      isRate: true,
    },
    count("sixes", "Sixes", "Most sixes"),
    count("fours", "Fours", "Most fours"),
    count("ballsFaced", "Balls", "Most balls faced"),
    count("notOuts", "Not outs", "Most not outs"),
    count("innings", "Innings", "Most innings"),
    WINS,
    MATCHES,
  ],
  bowling: [
    count("wickets", "Wickets", "Most wickets"),
    {
      key: "bowlingEconomy",
      label: "Economy",
      leader: "Best economy",
      value: (row) => num(row.bowlingEconomy),
      // Not formatRate: an economy of 0 is a real (and very good) one.
      format: (row) => num(row.bowlingEconomy).toFixed(2),
      lowerIsBetter: true,
      isRate: true,
    },
    {
      key: "overs",
      label: "Overs",
      leader: "Most overs",
      value: ballsBowledTotal,
      format: formatOvers,
    },
    count("runsConceded", "Runs given", "Most runs given"),
    count("extras", "Extras", "Most extras"),
    count("sixesConceded", "Sixes given", "Most sixes given"),
    count("foursConceded", "Fours given", "Most fours given"),
    WINS,
    MATCHES,
  ],
  fielding: [
    {
      key: "fielding",
      label: "All",
      leader: "Most dismissals",
      value: fieldingTotal,
    },
    count("catches", "Catches", "Most catches"),
    count("runOuts", "Run outs", "Most run outs"),
    count("stumpings", "Stumpings", "Most stumpings"),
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
  /** Level players share a rank. null = too few balls to be ranked. */
  rank: number | null;
};

export type Ranking = {
  /** Best first; players with too few balls for a rate come last, unranked. */
  players: RankedPlayer[];
  /** Everyone with nothing to show for this discipline. */
  absent: playerCareerStats[];
  /** Balls needed to be ranked, or 0 when there is no minimum. */
  minBalls: number;
};

export const rankPlayers = (
  rows: playerCareerStats[],
  discipline: Discipline,
  stat: StatDef,
): Ranking => {
  const present = rows.filter((row) => tookPart(row, discipline));
  const absent = rows.filter((row) => !tookPart(row, discipline));

  const balls = (row: playerCareerStats) =>
    discipline === "bowling" ? ballsBowledTotal(row) : num(row.ballsFaced);
  // Early in a tournament nobody has reached the minimum yet; rank them all
  // then rather than show a list without a leader.
  const minBalls =
    stat.isRate && present.some((row) => balls(row) >= MIN_BALLS_FOR_RATES)
      ? MIN_BALLS_FOR_RATES
      : 0;

  const sorted = [...present].sort((a, b) => {
    const diff = stat.value(b) - stat.value(a);
    return (stat.lowerIsBetter ? -diff : diff) || tieBreak(a, b, discipline);
  });
  const qualified = sorted.filter((row) => balls(row) >= minBalls);
  const short = sorted.filter((row) => balls(row) < minBalls);

  const players: RankedPlayer[] = [];
  qualified.forEach((row, i) => {
    const previous = players[i - 1];
    const level =
      previous && displayStat(stat, previous.row) === displayStat(stat, row);
    players.push({ row, rank: level ? previous.rank : i + 1 });
  });
  short.forEach((row) => players.push({ row, rank: null }));

  return { players, absent, minBalls };
};
