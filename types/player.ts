type PlayerRole = "BAT" | "BOWL";

type player = {
  id: string;
  name: string;
  clubId: string;
  role?: PlayerRole;
  /** Only set on a saved team: the extra player, moved to the team batting first. */
  common?: boolean;
};

export type { player, PlayerRole };
