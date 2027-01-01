import { PlayerTournamentStats } from "@/firebase/models/PlayerTournamentStats";
import { Tournament } from "@/firebase/models/Tournament";
import {
  buildForm,
  loadPlayersTournaments,
  loadRecentTournaments,
} from "./tournamentForm";

jest.mock("@/firebase/models/Tournament", () => ({
  Tournament: { getAllByClubId: jest.fn() },
}));
jest.mock("@/firebase/models/PlayerTournamentStats", () => ({
  PlayerTournamentStats: {
    getAllFromTournamentAndClub: jest.fn(),
    getAllForPlayer: jest.fn(),
  },
}));

const list = Tournament.getAllByClubId as jest.Mock;
const ofTournament =
  PlayerTournamentStats.getAllFromTournamentAndClub as jest.Mock;
const ofPlayer = PlayerTournamentStats.getAllForPlayer as jest.Mock;

const row = (playerId: string, tournamentId: string, over = {}) => ({
  playerId,
  tournamentId,
  matches: 5,
  runs: 10,
  ballsFaced: 10,
  wickets: 1,
  overs: 2,
  ballsBowled: 3,
  runsConceded: 20,
  ...over,
});

/** `played[id]` lists the tournaments (1 is the oldest) a player was in. */
const setUp = (count: number, played: Record<string, number[]>, over = {}) => {
  const rows = Object.entries(played).flatMap(([id, ns]) =>
    ns.map((n) => row(id, `t${n}`, { runs: n, ...over })),
  );
  list.mockResolvedValue(
    Array.from({ length: count }, (_, i) => ({
      id: `t${i + 1}`,
      date: { seconds: i + 1 },
    })),
  );
  ofTournament.mockImplementation(async (id: string) =>
    rows.filter((r) => r.tournamentId === id),
  );
  ofPlayer.mockImplementation(async (id: string) =>
    rows.filter((r) => r.playerId === id),
  );
};

const load = async (ids: string[]) => {
  const data = await loadRecentTournaments("c");
  await loadPlayersTournaments(data, ids);
  return { data, form: buildForm(data) };
};

beforeEach(() => jest.clearAllMocks());

it("adds up a player's last 4 tournaments, whole overs included", async () => {
  setUp(20, { a: [1, 14, 16, 17, 18, 20] });
  const { form } = await load(["a"]);
  expect(form.a).toEqual({
    matches: 20,
    runs: 16 + 17 + 18 + 20,
    ballsFaced: 40,
    wickets: 4,
    ballsBowled: 60,
    runsConceded: 80,
    regular: true,
  });
  expect(ofTournament).toHaveBeenCalledTimes(8);
  expect(ofPlayer).not.toHaveBeenCalled();
});

it("reads further back only for a player short of 4, and only once", async () => {
  setUp(20, { a: [17, 18, 19, 20], b: [2, 3, 4, 20], gone: [1, 2], c: [13] });
  const { data, form } = await load(["a", "b", "gone", "c"]);
  expect(ofPlayer.mock.calls.map(([id]) => id)).toEqual(["b", "gone", "c"]);
  expect(form.b.runs).toBe(2 + 3 + 4 + 20);
  expect(form.gone).toMatchObject({ matches: 10, regular: false });
  expect(form.c).toMatchObject({ matches: 5, regular: true });
  await loadPlayersTournaments(data, ["b", "gone", "c"]);
  expect(ofPlayer).toHaveBeenCalledTimes(3);
});

it("doesn't look back when the club has no older tournaments", async () => {
  setUp(3, { a: [1, 2] });
  const { form } = await load(["a", "new"]);
  expect(form.a.runs).toBe(3);
  expect(form.new).toBeUndefined();
  expect(ofPlayer).not.toHaveBeenCalled();
});

it("doesn't count a tournament whose matches were all undone", async () => {
  setUp(1, { a: [1] }, { matches: 0 });
  expect((await load(["a"])).form).toEqual({});
});
