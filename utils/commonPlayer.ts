import { player } from "@/types/player";

const without = (players: player[], id: string) =>
  players.filter((p) => p.id !== id);

/**
 * Whether this is the one extra player: in a team exactly one bigger than the
 * other, so that everyone else splits equally. Only then can they be common.
 */
export const isExtraPlayer = (
  id: string,
  team1: player[],
  team2: player[],
): boolean =>
  [...team1, ...team2].some((p) => p.id === id) &&
  without(team1, id).length === without(team2, id).length;

/** The saved common player. There is one for both teams together. */
export const findCommonPlayer = (
  team1: player[],
  team2: player[],
): player | undefined => {
  const marked = [...team1, ...team2].filter((p) => p.common);
  return marked.find((p) => isExtraPlayer(p.id, team1, team2)) ?? marked[0];
};

/** A team as saved, with only this player marked. */
export const markCommonPlayer = (
  players: player[],
  id: string | null,
): player[] =>
  players.map(({ common, ...p }) => (p.id === id ? { ...p, common: true } : p));

/**
 * The teams as they start a match: the common player goes to the team batting
 * first. A mark on anyone but the extra player, possible if the teams were
 * changed outside Team setup, is ignored.
 */
export const placeCommonPlayer = (
  batting: player[],
  fielding: player[],
): {
  batting: player[];
  fielding: player[];
  common?: player;
  moved: boolean;
} => {
  const common = findCommonPlayer(batting, fielding);
  if (!common || !isExtraPlayer(common.id, batting, fielding)) {
    return { batting, fielding, moved: false };
  }
  if (!fielding.some((p) => p.id === common.id)) {
    return { batting, fielding, common, moved: false };
  }
  return {
    batting: markCommonPlayer(
      [...without(batting, common.id), common],
      common.id,
    ),
    fielding: markCommonPlayer(without(fielding, common.id), null),
    common,
    moved: true,
  };
};
