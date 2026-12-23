import { playerStats } from "@/types/playerStats";
import { BothInnings } from "./editBalls.core";

/**
 * Hands a ball edit made during a live match to the scoring screen, which stays
 * mounted underneath the editor.
 *
 * The scoring screen must not simply reload: on reload it takes the batsmen
 * from the last ball without rotating the strike, which would record the next
 * ball against the wrong batsman.
 */
export type LiveMatchEdit = {
  matchId: string;
  before: { innings: BothInnings; stats: playerStats[] };
  after: { innings: BothInnings; stats: playerStats[] };
};

let pending: LiveMatchEdit | null = null;

export const publishLiveMatchEdit = (edit: LiveMatchEdit): void => {
  // Several saves before returning to scoring collapse into one edit.
  pending =
    pending?.matchId === edit.matchId
      ? { ...edit, before: pending.before }
      : edit;
};

export const takeLiveMatchEdit = (): LiveMatchEdit | null => {
  const edit = pending;
  pending = null;
  return edit;
};
