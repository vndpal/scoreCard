import { player } from "@/types/player";

/**
 * The teams as they start a match: the common player goes to the team batting
 * first. They stay put (`stays`) when that would leave the teams more than one
 * player apart.
 */
export const placeCommonPlayer = (
  batting: player[],
  fielding: player[],
): {
  batting: player[];
  fielding: player[];
  common?: player;
  moved: boolean;
  stays: boolean;
} => {
  const common = [...batting, ...fielding].find((p) => p.common);
  if (!common || !fielding.some((p) => p.id === common.id)) {
    return { batting, fielding, common, moved: false, stays: false };
  }
  const nextBatting = [...batting.filter((p) => p.id !== common.id), common];
  const nextFielding = fielding.filter((p) => p.id !== common.id);
  if (Math.abs(nextBatting.length - nextFielding.length) > 1) {
    return { batting, fielding, common, moved: false, stays: true };
  }
  return {
    batting: nextBatting,
    fielding: nextFielding,
    common,
    moved: true,
    stays: false,
  };
};
