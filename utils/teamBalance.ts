import { getPlayerRole } from "@/constants/playerRoles";
import { player, PlayerRole } from "@/types/player";
import type { playerStats } from "@/types/playerStats";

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
const TYPE_ORDER: PlayerType[] = ["BOWL", "BAT", "ALL"];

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
  history: {
    timestamp: number;
    playerMatchStats: Pick<
      playerStats,
      | "playerId"
      | "runs"
      | "ballsFaced"
      | "wickets"
      | "overs"
      | "ballsBowled"
      | "runsConceded"
    >[];
  }[],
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
    // Level: strike rate or economy decides, then the name.
    return rate(a.id) - rate(b.id) || a.name.localeCompare(b.name);
  });
};

const rankedGroups = (
  players: player[],
  form: FormMap,
  types: Record<string, Decided>,
): player[][] =>
  TYPE_ORDER.map((type) =>
    rankGroup(
      players.filter((p) => types[p.id].type === type),
      type,
      form,
    ),
  );

/**
 * A player's worth by place in their group, from about 1 for the best to about
 * 0.5 for the last. Every group averages 0.75, whatever its size, so no type
 * counts for more than another and only the place within it matters.
 */
const placeStrength = (place: number, size: number) =>
  0.75 + (size - 1 - 2 * place) / (4 * size);

/** How many splits to try for each tap of Balance. */
const TRIES = 2000;
/**
 * How far from the fairest split a tap may land: about one pair of neighbours
 * in a ranking swapped. Without it, small groups would have only a split or
 * two to choose from.
 */
const SLACK = 0.2;

const shuffled = <T>(items: T[], random: () => number): T[] => {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

/** The same whichever side is which. */
const pairingKey = (team1: player[], team2: player[]) =>
  [team1, team2]
    .map((t) =>
      t
        .map((p) => p.id)
        .sort()
        .join(),
    )
    .sort()
    .join("|");

/**
 * Shares the players of both teams out again, differently on every call.
 *
 * Each type is split evenly: bowlers, then batters, then all-rounders, with an
 * odd one out joining the smaller team, so the teams are equal, or one apart
 * when the total is odd. Of many random splits, those where each type is
 * closest in ranking, and no side gets the better half every time, are kept,
 * and one of them is picked. Each returned player carries the tag their stats
 * call for. With an odd total, `inBiggerTeam` can name a player who must be in
 * the team with the extra one.
 */
export const balanceTeams = (
  team1Players: player[],
  team2Players: player[],
  form: FormMap,
  nowSeconds: number,
  random: () => number = Math.random,
  inBiggerTeam?: string | null,
): { team1: player[]; team2: player[] } => {
  const all = [...team1Players, ...team2Players];
  const types = decideTypes(all, form, nowSeconds);
  const groups = rankedGroups(all, form, types).map((group) =>
    group.map((p, place) => ({
      p: { ...p, role: types[p.id].role },
      strength: placeStrength(place, group.length),
    })),
  );

  const split = () => {
    const sides: [player[], player[]] = [[], []];
    let perType = 0;
    let overall = 0;
    for (const group of groups) {
      if (group.length === 0) continue;
      const gap = sides[0].length - sides[1].length;
      const extraToTeam1 = gap === 0 ? random() < 0.5 : gap < 0;
      const half = group.length / 2;
      const size1 = extraToTeam1 ? Math.ceil(half) : Math.floor(half);
      const sums = [0, 0];
      shuffled(group, random).forEach(({ p, strength }, i) => {
        const side = i < size1 ? 0 : 1;
        sides[side].push(p);
        sums[side] += strength;
      });
      // Averages, so that having the odd one out isn't a lead in itself.
      const size2 = group.length - size1;
      const lead =
        size1 && size2 ? (sums[0] / size1 - sums[1] / size2) * half : 0;
      perType += Math.abs(lead);
      overall += lead;
    }
    return { sides, unfairness: perType + Math.abs(overall) };
  };

  const tries = Array.from({ length: TRIES }, split);
  const allowed = tries.filter(({ sides: [a, b] }) => {
    if (a.length === b.length) return true;
    const smaller = a.length < b.length ? a : b;
    return !smaller.some((p) => p.id === inBiggerTeam);
  });
  const splits = allowed.length > 0 ? allowed : tries;
  const now = pairingKey(team1Players, team2Players);
  const fresh = splits.filter((s) => pairingKey(...s.sides) !== now);
  const options = fresh.length > 0 ? fresh : splits;
  const fairest = Math.min(...options.map((s) => s.unfairness));
  const pool = options.filter((s) => s.unfairness <= fairest + SLACK);
  // Of a few picked at random, take the one that mixes the teams up the most.
  const inTeam1 = new Set(team1Players.map((p) => p.id));
  const unchanged = ([side]: [player[], player[]]) => {
    const kept =
      side.filter((p) => inTeam1.has(p.id)).length +
      (all.length - inTeam1.size) -
      side.filter((p) => !inTeam1.has(p.id)).length;
    return Math.max(kept, all.length - kept); // swapped sides are no change
  };
  const [team1, team2] = Array.from(
    { length: 3 },
    () => pool[Math.floor(random() * pool.length)].sides,
  ).reduce((a, b) => (unchanged(b) < unchanged(a) ? b : a));
  return { team1, team2 };
};

/**
 * Team 1's share of the strength on the balance bar, 0 to 1. Each player counts
 * by their place among both teams' players of their own type, and a team's
 * strength is what its players add up to. Two equally good teams are level, and
 * an extra player shows as a small lead.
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
    group.forEach((p, place) => {
      const strength = placeStrength(place, group.length);
      total += strength;
      if (inTeam1.has(p.id)) team1 += strength;
    });
  }
  return team1 / total;
};
