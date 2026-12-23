import { playerStats } from "@/types/playerStats";
import { scorePerBall } from "@/types/scorePerBall";
import { scorePerInning } from "@/types/scorePerInnig";
import { rebuildPlayerMatchStats } from "./rebuildPlayerMatchStats";
import { BallDoc, PlayerRef } from "./swapMatchPlayers.core";

// Pure, Firestore-free logic for correcting individual balls, so it can be unit
// tested (see swapMatchPlayers.core.ts for why). Nothing here can change runs,
// extras or the number of wickets, so team totals and the result never move.

/** Which end of the pitch a batsman is being assigned to. */
export type BatEnd = "striker" | "nonStriker";

export type WicketDetails = {
  outBatterId: string;
  /** Undefined on old balls recorded before dismissal types existed. */
  outType?: scorePerBall["outType"];
  fielder?: PlayerRef;
};

const END_FIELD = {
  striker: "strikerBatter",
  nonStriker: "nonStrikerBatter",
} as const;

export const refOf = (p?: PlayerRef | null): PlayerRef | undefined =>
  p ? { id: p.id, name: p.name } : undefined;

/** Who was out on this ball; old balls without outBatterId mean the striker. */
export const outIdOf = (ball: scorePerBall): string | undefined =>
  ball.isWicket ? ball.outBatterId || ball.strikerBatter?.id : undefined;

/**
 * Puts `player` at the given end. If they are already at the other end the two
 * batsmen trade places, so nobody is ever recorded at both ends. Returns the
 * same object when nothing changes. The dismissal is left alone: callers ask
 * the user who was out.
 */
export const assignBatsman = (
  ball: BallDoc,
  end: BatEnd,
  player: PlayerRef
): BallDoc => {
  const here = END_FIELD[end];
  const there = END_FIELD[end === "striker" ? "nonStriker" : "striker"];
  const current = refOf(ball[here]);
  if (current?.id === player.id) return ball;

  const next: any = { ...ball, [here]: refOf(player) };
  if (ball[there]?.id === player.id) next[there] = current;
  return next;
};

/**
 * Best guess at who was out after a batsman change, used to pre-fill the
 * question: the same person if still at the crease, otherwise whoever took
 * their place.
 */
export const suggestOutBatterId = (
  before: scorePerBall,
  after: scorePerBall
): string | undefined => {
  const out = outIdOf(before);
  const pair = [after.strikerBatter?.id, after.nonStrikerBatter?.id];
  if (out && pair.includes(out)) return out;
  return out && out === before.nonStrikerBatter?.id
    ? after.nonStrikerBatter?.id
    : after.strikerBatter?.id;
};

export const applyWicketDetails = (
  ball: BallDoc,
  details: WicketDetails
): BallDoc =>
  ball.isWicket
    ? ({
        ...ball,
        outBatterId: details.outBatterId,
        outType: details.outType,
        fielder:
          details.outType === "bowled" ? undefined : refOf(details.fielder),
      } as BallDoc)
    : ball;

/**
 * The Firestore payload that turns `before` into `after`, or null if they are
 * equivalent. Missing values become null because Firestore rejects undefined.
 */
export const diffBall = (
  before: scorePerBall,
  after: scorePerBall
): Record<string, any> | null => {
  const write: Record<string, any> = {};
  (["strikerBatter", "nonStrikerBatter", "fielder"] as const).forEach((key) => {
    if (before[key]?.id !== after[key]?.id) {
      write[key] = refOf(after[key]) ?? null;
    }
  });
  (["outBatterId", "outType"] as const).forEach((key) => {
    if ((before[key] ?? null) !== (after[key] ?? null)) {
      write[key] = after[key] ?? null;
    }
  });
  return Object.keys(write).length > 0 ? write : null;
};

const howOut = (ball: scorePerBall): string => {
  const type = ball.outType === "runout" ? "run out" : ball.outType;
  if (!type) return "not recorded";
  return ball.fielder ? `${type} (${ball.fielder.name})` : type;
};

/** One "original → changed" line for each thing an edit changes on a ball. */
export const describeEdit = (
  before: scorePerBall,
  after: scorePerBall
): string[] => {
  const lines: string[] = [];
  const name = (p?: PlayerRef | null) => p?.name ?? "nobody";
  const was = before.strikerBatter;
  const now = after.strikerBatter;
  if (was?.id !== now?.id) lines.push(`${name(was)} → ${name(now)}`);

  // When the two just swapped ends the line above already says it all.
  const wasOther = before.nonStrikerBatter;
  const nowOther = after.nonStrikerBatter;
  const swappedEnds = was?.id === nowOther?.id && now?.id === wasOther?.id;
  if (wasOther?.id !== nowOther?.id && !swappedEnds) {
    lines.push(`non-striker ${name(wasOther)} → ${name(nowOther)}`);
  }

  const outName = (ball: scorePerBall) =>
    name(
      [ball.strikerBatter, ball.nonStrikerBatter].find(
        (p) => p?.id === outIdOf(ball)
      )
    );
  if (outIdOf(before) !== outIdOf(after)) {
    lines.push(`out: ${outName(before)} → ${outName(after)}`);
  }
  if (before.isWicket && howOut(before) !== howOut(after)) {
    lines.push(`${howOut(before)} → ${howOut(after)}`);
  }
  return lines;
};

export type BothInnings = [scorePerInning, scorePerInning];

/**
 * New match stats after an edit. Only players whose ball-derived figures the
 * edit actually moves are replaced, everyone else keeps their stored row, so
 * correcting one ball in an old match never disturbs unrelated players.
 */
export const statsAfterEdit = (
  stored: playerStats[],
  before: BothInnings,
  after: BothInnings
): { stats: playerStats[]; changedIds: string[] } => {
  const was = rebuildPlayerMatchStats(stored, ...before);
  const now = rebuildPlayerMatchStats(stored, ...after);
  const changedIds: string[] = [];
  const stats = stored.map((row, i) => {
    if (JSON.stringify(was[i]) === JSON.stringify(now[i])) return row;
    changedIds.push(row.playerId);
    // The rebuild can't derive maidens, and this edit can't change them.
    return { ...now[i], maidens: row.maidens };
  });
  return { stats, changedIds };
};

/**
 * Things that can't happen in a real innings: a batsman out twice, or facing a
 * ball after getting out. Shown as warnings, not errors, because a fix that
 * takes several steps can pass through these states.
 */
export const findImpossibilities = (innings: BothInnings): string[] => {
  const found = new Set<string>();
  innings.forEach((inning) => {
    const out = new Set<string>();
    const names = new Map<string, string>();
    // Newest-first at both levels, so walk backwards for playing order.
    for (let o = inning.length - 1; o >= 0; o--) {
      for (let b = inning[o].length - 1; b >= 0; b--) {
        const ball = inning[o][b];
        [ball.strikerBatter, ball.nonStrikerBatter].forEach((p) => {
          if (p) names.set(p.id, p.name);
        });
        const facing = ball.strikerBatter;
        if (facing && out.has(facing.id)) {
          found.add(`${facing.name} faces a ball after getting out.`);
        }
        const outId = outIdOf(ball);
        if (outId) {
          if (out.has(outId)) {
            found.add(`${names.get(outId) ?? "A batsman"} is out twice.`);
          }
          out.add(outId);
        }
      }
    }
  });
  return Array.from(found);
};

export type Crease = { batter1?: PlayerRef; batter2?: PlayerRef };

export type EditSnapshot = {
  /** The innings being batted right now, newest over and ball first. */
  inning: scorePerInning;
  stats: playerStats[];
};

/**
 * Carries a live edit over to the two batsmen currently on the scoring screen.
 *
 * The scorer's own strike is kept as is. A batsman only changes when the edit
 * shows the wrong person is standing there:
 *  - the last ball they faced now belongs to someone not at the crease, or
 *  - the edit moved a dismissal onto them, in which case whoever it was moved
 *    from comes back.
 */
export const reconcileCrease = (
  crease: Crease,
  before: EditSnapshot,
  after: EditSnapshot
): Crease => {
  const next: Crease = { ...crease };
  const row = (s: EditSnapshot, id: string) =>
    s.stats.find((x) => x.playerId === id);
  const atCrease = (id: string) =>
    next.batter1?.id === id || next.batter2?.id === id;

  (["batter1", "batter2"] as const).forEach((slot) => {
    const current = next[slot];
    if (!current) return;

    // 1. Did the last ball they faced go to someone else?
    for (let o = 0; o < before.inning.length; o++) {
      const b = before.inning[o].findIndex(
        (ball) => ball.strikerBatter?.id === current.id
      );
      if (b === -1) continue;
      const nowFacing = after.inning[o]?.[b]?.strikerBatter;
      if (nowFacing && nowFacing.id !== current.id && !atCrease(nowFacing.id)) {
        const stat = row(after, nowFacing.id);
        if (stat && !stat.isOut && !stat.retired) {
          next[slot] = refOf(nowFacing);
          return;
        }
      }
      break;
    }

    // 2. Were they just marked out?
    const mine = row(after, current.id);
    if (mine?.isOut && !row(before, current.id)?.isOut) {
      const back = after.stats.find(
        (s) =>
          s.team === mine.team &&
          !s.isOut &&
          row(before, s.playerId)?.isOut &&
          !atCrease(s.playerId)
      );
      next[slot] = back ? { id: back.playerId, name: back.name } : undefined;
    }
  });
  return next;
};
