import { Match } from "../firebase/models/Match";
import { Player } from "../firebase/models/Player";
import { PlayerCareerStats } from "../firebase/models/PlayerCareerStats";
import { PlayerMatchStats } from "../firebase/models/PlayerMatchStats";
import { Team } from "../firebase/models/Team";
import { TeamPlayerMapping } from "../firebase/models/TeamPlayerMapping";
import { loadSavedTeamSetup, loadTeamSetup, sameTeams } from "./teamSetup";

jest.mock("../firebase/models/Match", () => ({ Match: { getLatestMatch: jest.fn() } }));
jest.mock("../firebase/models/Player", () => ({ Player: { getAllFromClub: jest.fn() } }));
jest.mock("../firebase/models/PlayerCareerStats", () => ({ PlayerCareerStats: { getAllFromClub: jest.fn() } }));
jest.mock("../firebase/models/PlayerMatchStats", () => ({ PlayerMatchStats: { getByMatchId: jest.fn() } }));
jest.mock("../firebase/models/Team", () => ({ Team: { getAllByClubId: jest.fn() } }));
jest.mock("../firebase/models/TeamPlayerMapping", () => ({ TeamPlayerMapping: { getAllFromClub: jest.fn() } }));

const set = (fn: unknown, value: unknown) => (fn as jest.Mock).mockResolvedValue(value);
const match = (status: string) => ({ matchId: "m", team1: "A", team2: "B", status });
const teams = (a: string[], b: string[], common?: string) =>
  [["A", a], ["B", b]].map(([team, ids]) => ({
    team,
    players: (ids as string[]).map((id) => ({ id, ...(id === common ? { common: true } : {}) })),
  }));

beforeEach(() => {
  set(Match.getLatestMatch, match("completed"));
  set(Player.getAllFromClub, ["y", "x", "z"].map((id) => ({ id, name: id })));
  set(PlayerCareerStats.getAllFromClub, []);
  set(PlayerMatchStats.getByMatchId, null);
  set(Team.getAllByClubId, [{ teamInitials: "A" }, { teamInitials: "B" }]);
  set(TeamPlayerMapping.getAllFromClub, teams(["x"], ["y"]));
});

it("reads the phone's copy only, and sorts the players", async () => {
  const saved = await loadSavedTeamSetup("c");
  expect(saved?.players.map((p) => p.id)).toEqual(["x", "y", "z"]);
  for (const fn of [Match.getLatestMatch, Player.getAllFromClub, TeamPlayerMapping.getAllFromClub]) {
    expect(fn).toHaveBeenLastCalledWith("c", true);
  }
});

it("has nothing to show when the phone's copy is incomplete", async () => {
  set(Player.getAllFromClub, [{ id: "x", name: "x" }]);
  expect(await loadSavedTeamSetup("c")).toBeNull();
  set(Player.getAllFromClub, [{ id: "x", name: "x" }, { id: "y", name: "y" }]);
  set(TeamPlayerMapping.getAllFromClub, teams(["x"], ["y"]).slice(1));
  expect(await loadSavedTeamSetup("c")).toBeNull();
  set(TeamPlayerMapping.getAllFromClub, teams(["x"], ["y"]));
  set(Match.getLatestMatch, match("live"));
  expect(await loadSavedTeamSetup("c")).toBeNull();
  set(Match.getLatestMatch, null);
  expect(await loadSavedTeamSetup("c")).toBeNull();
});

it("tells when the teams or the match changed elsewhere", async () => {
  const before = await loadTeamSetup("c");
  expect(sameTeams(before, await loadTeamSetup("c"))).toBe(true);
  set(TeamPlayerMapping.getAllFromClub, teams(["x"], ["y", "z"]));
  const grown = await loadTeamSetup("c");
  expect(sameTeams(before, grown)).toBe(false);
  set(TeamPlayerMapping.getAllFromClub, teams(["x"], ["y", "z"], "z"));
  expect(sameTeams(grown, await loadTeamSetup("c"))).toBe(false);
  set(TeamPlayerMapping.getAllFromClub, teams(["x"], ["y"]));
  set(Match.getLatestMatch, match("live"));
  expect(sameTeams(before, await loadTeamSetup("c"))).toBe(false);
});
