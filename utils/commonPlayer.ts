import { player } from "@/types/player";

/**
 * With an odd number of players, one can be marked common: the extra player who
 * joins whichever team bats first. Everyone else must split equally.
 */

/** The common player among these, unless the marks contradict each other. */
export const findCommonPlayer = (players: player[]): player | undefined => {
  const marked = players.filter((p) => p.common);
  return new Set(marked.map((p) => p.id)).size === 1 ? marked[0] : undefined;
};

export const withoutPlayer = (players: player[], id?: string | null) =>
  players.filter((p) => p.id !== id);

/** The team to save, with only this player marked. */
export const markCommonPlayer = (
  players: player[],
  id: string | null,
): player[] =>
  players.map(({ common, ...p }) => (p.id === id ? { ...p, common: true } : p));

/**
 * The teams as they start the match. Nobody moves when the rest aren't equal
 * without the common player, because then they are not the extra one.
 */
export const placeCommonPlayer = (
  batting: player[],
  fielding: player[],
): { batting: player[]; fielding: player[]; common?: player; moved: boolean } => {
  const common = findCommonPlayer([...batting, ...fielding]);
  const battingRest = withoutPlayer(batting, common?.id);
  const fieldingRest = withoutPlayer(fielding, common?.id);
  if (!common || battingRest.length !== fieldingRest.length) {
    return { batting, fielding, moved: false };
  }
  return {
    batting: [...battingRest, common],
    fielding: fieldingRest,
    common,
    moved: fieldingRest.length !== fielding.length,
  };
};
