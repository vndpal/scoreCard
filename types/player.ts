type PlayerRole = "BAT" | "BOWL";

type player = {
  id: string;
  name: string;
  clubId: string;
  role?: PlayerRole;
  /** Only set on a saved team: a label for the extra player, with no effect. */
  common?: boolean;
};

export type { player, PlayerRole };
