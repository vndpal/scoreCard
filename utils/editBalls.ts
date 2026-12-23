import { Match } from "@/firebase/models/Match";
import { MatchScore } from "@/firebase/models/MatchScores";
import { PlayerMatchStats } from "@/firebase/models/PlayerMatchStats";
import { scorePerInning } from "@/types/scorePerInnig";
import { matchResult } from "@/types/matchResult";
import { BothInnings, diffBall, statsAfterEdit } from "./editBalls.core";
import { publishLiveMatchEdit } from "./liveMatchEdits";
import { adjustAggregatesForPlayers } from "./swapMatchPlayers";
import { BallDoc, ballNumberOf } from "./swapMatchPlayers.core";

export type EditableOver = {
  teamId: string;
  inningNumber: number;
  overNumber: number;
  /** Newest first, like everywhere else. */
  balls: BallDoc[];
};

export type EditedBall = { before: BallDoc; after: BallDoc };

/** Finished matches whose player stats have been added to career totals. */
export const isFinishedAndEditable = (status?: matchResult | null): boolean =>
  status === "completed" || status === "tied";

export const ballKeyOf = (
  over: Pick<EditableOver, "inningNumber" | "overNumber">,
  ball: BallDoc
): string => `${over.inningNumber}_${over.overNumber}_${ball.id}`;

export const loadEditableOvers = async (
  matchId: string
): Promise<[EditableOver[], EditableOver[]]> => {
  const [first, second] = await Promise.all([
    MatchScore.getByMatchIdInningNumber(matchId, 1),
    MatchScore.getByMatchIdInningNumber(matchId, 2),
  ]);
  const toOvers = (scores: MatchScore[] | null): EditableOver[] =>
    (scores ?? [])
      .map((s) => ({
        teamId: s.teamId,
        inningNumber: s.inningNumber,
        overNumber: s.overNumber,
        balls: s.overSummary as BallDoc[],
      }))
      .filter((o) => o.balls.length > 0);
  return [toOvers(first), toOvers(second)];
};

/**
 * Saves corrected balls and updates only what follows from them:
 *  - the edited ball docs
 *  - playerMatchStats, for the players whose figures moved
 *  - playerTournamentStats and playerCareerStats for those same players, once
 *    the match is finished (a live match hasn't been added to them yet)
 *
 * Team totals, wickets, winner, standings and player of the match are not
 * touched.
 */
export const saveBallEdits = async (
  matchId: string,
  edits: Map<string, EditedBall>
): Promise<void> => {
  // Read everything again: a live match may have moved on since it was opened.
  const [match, matchStats, [overs1, overs2]] = await Promise.all([
    Match.getById(matchId),
    PlayerMatchStats.getByMatchId(matchId),
    loadEditableOvers(matchId),
  ]);
  if (!match) throw new Error("Match not found.");
  if (!matchStats) throw new Error("Match scorecard not found.");
  const isLive = match.status === "live";
  if (!isLive && !isFinishedAndEditable(match.status)) {
    throw new Error("Only live, completed and tied matches can be edited.");
  }

  const writes: { over: EditableOver; ball: BallDoc; data: any }[] = [];
  const seen = new Set<string>();
  const applyTo = (overs: EditableOver[]): scorePerInning =>
    overs.map((over) =>
      over.balls.map((ball) => {
        const key = ballKeyOf(over, ball);
        const edit = edits.get(key);
        if (!edit) return ball;
        if (diffBall(edit.before, ball) || edit.before.run !== ball.run) {
          throw new Error(
            "These balls were changed somewhere else. Open the editor again."
          );
        }
        seen.add(key);
        const data = diffBall(ball, edit.after);
        if (!data) return ball;
        writes.push({ over, ball, data });
        return { ...ball, ...edit.after };
      })
    );

  const before: BothInnings = [
    overs1.map((o) => o.balls),
    overs2.map((o) => o.balls),
  ];
  const after: BothInnings = [applyTo(overs1), applyTo(overs2)];
  if (seen.size !== edits.size) {
    throw new Error(
      "Some of these balls no longer exist. Open the editor again."
    );
  }
  if (writes.length === 0) return;

  const oldStats = matchStats.playerMatchStats;
  const { stats, changedIds } = statsAfterEdit(oldStats, before, after);

  await Promise.all(
    writes.map(({ over, ball, data }) =>
      MatchScore.updateBallScore(
        matchId,
        over.teamId,
        over.inningNumber,
        over.overNumber,
        ballNumberOf(ball.id),
        data
      )
    )
  );
  if (changedIds.length > 0) {
    await PlayerMatchStats.update(matchId, { playerMatchStats: stats });
  }

  if (isLive) {
    publishLiveMatchEdit({
      matchId,
      before: { innings: before, stats: oldStats },
      after: { innings: after, stats },
    });
  } else {
    await adjustAggregatesForPlayers(
      match.tournamentId,
      oldStats,
      stats,
      changedIds
    );
  }
};
