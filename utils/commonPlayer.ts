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
 * first. Nobody moves when they aren't the extra player (`isExtra`), which a
 * change outside Team setup can cause.
 */
export const placeCommonPlayer = (
  batting: player[],
  fielding: player[],
): {
  batting: player[];
  fielding: player[];
  common?: player;
  moved: boolean;
  isExtra: boolean;
} => {
  const common = findCommonPlayer(batting, fielding);
  const isExtra = !!common && isExtraPlayer(common.id, batting, fielding);
  if (!isExtra || !fielding.some((p) => p.id === common.id)) {
    return { batting, fielding, common, moved: false, isExtra };
  }
  return {
    batting: markCommonPlayer(
      [...without(batting, common.id), common],
      common.id,
    ),
    fielding: markCommonPlayer(without(fielding, common.id), null),
    common,
    moved: true,
    isExtra,
  };
};
