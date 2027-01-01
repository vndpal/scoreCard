import { Match } from "@/firebase/models/Match";
import { Player } from "@/firebase/models/Player";
import { PlayerCareerStats } from "@/firebase/models/PlayerCareerStats";
import { PlayerMatchStats } from "@/firebase/models/PlayerMatchStats";
import { Team } from "@/firebase/models/Team";
import { TeamPlayerMapping } from "@/firebase/models/TeamPlayerMapping";
import { player } from "@/types/player";
import { playerStats } from "@/types/playerStats";
import { team } from "@/types/team";

/** Everything Team setup shows, apart from the past matches for Balance. */
export type TeamSetup = {
  players: player[];
  mappings: TeamPlayerMapping[];
  teams: team[];
  careerStats: Record<string, { sr: number; eco: number }>;
  lastMatch: { id: string; team1: string; team2: string; live: boolean } | null;
  /** Player rows of the live match, if there is one. */
  liveStats: playerStats[] | null;
};

const load = async (clubId: string, fromCache: boolean): Promise<TeamSetup> => {
  const [mappings, players, career, teams, last] = await Promise.all([
    TeamPlayerMapping.getAllFromClub(clubId, fromCache),
    Player.getAllFromClub(clubId, fromCache),
    // Only shown next to the names, so not worth failing over.
    PlayerCareerStats.getAllFromClub(clubId, fromCache).catch(() => []),
    Team.getAllByClubId(clubId, fromCache),
    Match.getLatestMatch(clubId, fromCache),
  ]);
  const live = last?.status === "live";
  const liveDoc =
    last && live
      ? await PlayerMatchStats.getByMatchId(last.matchId, fromCache)
      : null;
  return {
    players: [...players].sort((a, b) => a.name.localeCompare(b.name)),
    mappings,
    teams,
    careerStats: Object.fromEntries(
      career.map((c) => [
        c.playerId,
        { sr: c.strikeRate ?? 0, eco: c.bowlingEconomy ?? 0 },
      ]),
    ),
    lastMatch: last && {
      id: last.matchId,
      team1: last.team1,
      team2: last.team2,
      live,
    },
    liveStats: liveDoc?.playerMatchStats ?? null,
  };
};

export const loadTeamSetup = (clubId: string) => load(clubId, false);

/**
 * What this phone already has, without waiting for the network. Null unless it
 * is enough to show both teams of the last match in full.
 */
export const loadSavedTeamSetup = async (
  clubId: string,
): Promise<TeamSetup | null> => {
  try {
    const setup = await load(clubId, true);
    const { lastMatch, mappings, teams, players, liveStats } = setup;
    if (!lastMatch || (lastMatch.live && !liveStats)) return null;
    const known = new Set(players.map((p) => p.id));
    const complete = [lastMatch.team1, lastMatch.team2].every(
      (initials) =>
        teams.some((t) => t.teamInitials === initials) &&
        mappings
          .find((m) => m.team === initials)
          ?.players.every((p) => known.has(p.id)),
    );
    return complete ? setup : null;
  } catch {
    return null;
  }
};

/** Whether both would show the same two teams, in the same match or none. */
export const sameTeams = (a: TeamSetup, b: TeamSetup): boolean => {
  const key = (s: TeamSetup) =>
    JSON.stringify([
      s.lastMatch,
      s.mappings
        .map((m) => [m.team, m.players.map((p) => [p.id, !!p.common]).sort()])
        .sort(),
    ]);
  return key(a) === key(b);
};
