import { getPlayerRole } from "@/constants/playerRoles";
import { player, PlayerRole } from "@/types/player";
import type { playerMatchStats } from "@/types/playerMatchStats";

/** A player's totals over their own last matches. */
export type PlayerForm = {
  matches: number;
  runs: number;
  ballsFaced: number;
  wickets: number;
  ballsBowled: number;
  runsConceded: number;
  /** When they last played, in seconds. */
  lastPlayed: number;
};

export type FormMap = Record<string, PlayerForm>;

type PlayerType = "BOWL" | "BAT" | "ALL";

const FORM_MATCHES = 100;
/** Under this many balls, a strike rate or economy says too little. */
const MIN_BALLS = 30;
/** Types are decided against the club's regulars: played in this many days. */
const REGULAR_DAYS = 90;
/** In the top half of both lists makes an all-rounder. */
const ALL_ROUNDER_CUT = 0.5;
/** Strike rate or economy counts for this much, runs or wickets for the rest. */
const RATE_WEIGHT = 0.6;

const num = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) ? v : 0;

/** Each player's totals over the last 100 matches they were picked for. */
export const buildForm = (
  history: Pick<playerMatchStats, "playerMatchStats" | "timestamp">[],
): FormMap => {
  const form: FormMap = {};
  const newestFirst = [...history].sort(
    (a, b) => num(b.timestamp) - num(a.timestamp),
  );
  for (const match of newestFirst) {
    const lines = match.playerMatchStats ?? [];
    const wasPlayed = lines.some(
      (l) => num(l.ballsFaced) + num(l.overs) + num(l.ballsBowled) > 0,
    );
    if (!wasPlayed) continue;
    for (const line of lines) {
      const f = (form[line.playerId] ??= {
        matches: 0,
        runs: 0,
        ballsFaced: 0,
        wickets: 0,
        ballsBowled: 0,
        runsConceded: 0,
        lastPlayed: num(match.timestamp),
      });
      if (f.matches >= FORM_MATCHES) continue;
      f.matches += 1;
      f.runs += num(line.runs);
      f.ballsFaced += num(line.ballsFaced);
      f.wickets += num(line.wickets);
      // `ballsBowled` holds only the balls of an unfinished over.
      f.ballsBowled += num(line.overs) * 6 + num(line.ballsBowled);
      f.runsConceded += num(line.runsConceded);
    }
  }
  return form;
};

const strikeRate = (f?: PlayerForm) =>
  f && f.ballsFaced >= MIN_BALLS ? (f.runs / f.ballsFaced) * 100 : null;

const economy = (f?: PlayerForm) =>
  f && f.ballsBowled >= MIN_BALLS ? (f.runsConceded / f.ballsBowled) * 6 : null;

/** 1 for the best; level players share a position. No value, no position. */
const positions = (
  ids: string[],
  value: (id: string) => number | null,
  lowerIsBetter = false,
): Map<string, number> => {
  const rated = ids.flatMap((id) => {
    const v = value(id);
    return v === null ? [] : [{ id, v: lowerIsBetter ? -v : v }];
  });
  return new Map(
    rated.map(({ id, v }) => [id, 1 + rated.filter((o) => o.v > v).length]),
  );
};

type Decided = { type: PlayerType; role: PlayerRole };

/**
 * Batter, bowler or all-rounder for each player, from where their strike rate
 * and economy stand among the club's regulars. Someone in the top half of both
 * is an all-rounder; everyone else is whichever they stand higher in, which
 * covers the top 40% of each list too. `role` is the tag to save: there is no
 * all-rounder tag, so theirs is their stronger side. Without enough balls to
 * judge, a player keeps the tag they have.
 */
export const decideTypes = (
  players: player[],
  form: FormMap,
  nowSeconds: number,
): Record<string, Decided> => {
  const since = nowSeconds - REGULAR_DAYS * 24 * 60 * 60;
  const pool = [
    ...new Set([
      ...players.map((p) => p.id),
      ...Object.keys(form).filter((id) => form[id].lastPlayed >= since),
    ]),
  ];
  const bat = positions(pool, (id) => strikeRate(form[id]));
  const bowl = positions(pool, (id) => economy(form[id]), true);

  const out: Record<string, Decided> = {};
  for (const p of players) {
    const batPos = bat.get(p.id);
    const bowlPos = bowl.get(p.id);
    const batShare = batPos === undefined ? Infinity : batPos / bat.size;
    const bowlShare = bowlPos === undefined ? Infinity : bowlPos / bowl.size;
    const role: PlayerRole =
      batShare === bowlShare
        ? getPlayerRole(p)
        : batShare < bowlShare
          ? "BAT"
          : "BOWL";
    const isAllRounder =
      batShare <= ALL_ROUNDER_CUT && bowlShare <= ALL_ROUNDER_CUT;
    out[p.id] = { type: isAllRounder ? "ALL" : role, role };
  }
  return out;
};

/** Best first. Players are only ever compared with others of their own type. */
const rankGroup = (
  group: player[],
  type: PlayerType,
  form: FormMap,
): player[] => {
  const ids = group.map((p) => p.id);
  const perMatch = (id: string, key: "runs" | "wickets") => {
    const f = form[id];
    return f && f.matches > 0 ? f[key] / f.matches : 0;
  };
  const sr = positions(ids, (id) => strikeRate(form[id]));
  const eco = positions(ids, (id) => economy(form[id]), true);
  const runs = positions(ids, (id) => perMatch(id, "runs"));
  const wickets = positions(ids, (id) => perMatch(id, "wickets"));

  const side = (
    id: string,
    rate: Map<string, number>,
    amount: Map<string, number>,
  ) => {
    const ratePos = rate.get(id);
    return ratePos === undefined
      ? Infinity // not enough balls to judge: after everyone who can be
      : RATE_WEIGHT * ratePos + (1 - RATE_WEIGHT) * amount.get(id)!;
  };
  const score = (id: string) =>
    (type === "BOWL" ? 0 : side(id, sr, runs)) +
    (type === "BAT" ? 0 : side(id, eco, wickets));
  const rate = (id: string) =>
    (type === "BOWL" ? 0 : (sr.get(id) ?? 0)) +
    (type === "BAT" ? 0 : (eco.get(id) ?? 0));

  return [...group].sort((a, b) => {
    const sa = score(a.id);
    const sb = score(b.id);
    if (Math.abs(sa - sb) > 1e-9) return sa < sb ? -1 : 1;
    // Level: strike rate or economy decides, then the name, so that the same
    // players always give the same teams.
    return rate(a.id) - rate(b.id) || a.name.localeCompare(b.name);
  });
};

const rankedGroups = (
  players: player[],
  form: FormMap,
  types: Record<string, Decided>,
): player[][] =>
  (["BOWL", "BAT", "ALL"] as PlayerType[]).map((type) =>
    rankGroup(
      players.filter((p) => types[p.id].type === type),
      type,
      form,
    ),
  );

/**
 * Shares the players of both teams out again: bowlers, then batters, then
 * all-rounders. Within a group the best goes to one team, the 2nd and 3rd to
 * the other, the 4th to the first, and so on. An odd one out joins the smaller
 * team, so the teams are equal, or one apart when the total is odd. Each
 * returned player carries the tag their stats call for.
 */
export const balanceTeams = (
  team1Players: player[],
  team2Players: player[],
  form: FormMap,
  nowSeconds: number,
): { team1: player[]; team2: player[] } => {
  const all = [...team1Players, ...team2Players];
  const types = decideTypes(all, form, nowSeconds);
  const sides: [player[], player[]] = [[], []];

  rankedGroups(all, form, types).forEach((group, g) => {
    // Take turns at getting the best of a group.
    const first = g % 2;
    group.forEach((p, i) => {
      const turn = [first, 1 - first, 1 - first, first][i % 4];
      const isOddOneOut = i === group.length - 1 && i % 2 === 0;
      const gap = sides[0].length - sides[1].length;
      const side = isOddOneOut && gap !== 0 ? (gap > 0 ? 1 : 0) : turn;
      sides[side].push({ ...p, role: types[p.id].role });
    });
  });

  return { team1: sides[0], team2: sides[1] };
};

/**
 * Team 1's share of the strength on the balance bar, 0 to 1. A player counts
 * by their place in their own group: 1 for the best, down to 1/n for the last.
 */
export const teamShare = (
  team1Players: player[],
  team2Players: player[],
  form: FormMap,
  nowSeconds: number,
): number => {
  const all = [...team1Players, ...team2Players];
  if (all.length === 0) return 0.5;
  const inTeam1 = new Set(team1Players.map((p) => p.id));
  const types = decideTypes(all, form, nowSeconds);
  let team1 = 0;
  let total = 0;
  for (const group of rankedGroups(all, form, types)) {
    group.forEach((p, i) => {
      const strength = (group.length - i) / group.length;
      total += strength;
      if (inTeam1.has(p.id)) team1 += strength;
    });
  }
  return team1 / total;
};
