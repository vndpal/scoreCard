import { player, PlayerRole } from "../types/player";
import type { playerStats } from "../types/playerStats";
import {
  FormMap,
  PlayerForm,
  balanceTeams,
  buildForm,
  compareTeams,
  decideTypes,
} from "./teamBalance";

const NOW = 1_800_000_000;
const DAY = 24 * 60 * 60;

const p = (id: string, role?: PlayerRole): player => ({
  id,
  name: id,
  clubId: "club",
  role,
});
const ids = (players: player[]) => players.map((x) => x.id);

/** 10 matches, 100 balls each way, unless said otherwise. */
const f = (
  sr: number | null,
  eco: number | null,
  extra: Partial<PlayerForm> = {},
): PlayerForm => ({
  matches: 10,
  runs: sr ?? 0,
  ballsFaced: sr === null ? 0 : 100,
  wickets: 5,
  ballsBowled: eco === null ? 0 : 60,
  runsConceded: (eco ?? 0) * 10,
  lastPlayed: NOW - DAY,
  ...extra,
});

const line = (playerId: string, over: Partial<playerStats>) =>
  ({ playerId, runs: 0, ballsFaced: 0, overs: 0, ballsBowled: 0, ...over }) as playerStats;

describe("buildForm", () => {
  it("counts whole overs as well as the leftover balls", () => {
    const form = buildForm([
      {
        timestamp: 1,
        playerMatchStats: [line("a", { overs: 2, ballsBowled: 3, runsConceded: 20 })],
      },
    ]);
    expect(form.a.ballsBowled).toBe(15);
  });

  it("uses only a player's own last 100 matches, in any order", () => {
    const history = Array.from({ length: 130 }, (_, i) => ({
      timestamp: i,
      playerMatchStats: [
        line("a", { runs: i < 30 ? 1000 : 1, ballsFaced: 1 }),
        ...(i < 50 ? [line("b", { runs: 2, ballsFaced: 1 })] : []),
      ],
    }));
    const form = buildForm(history);
    expect(form.a).toMatchObject({ matches: 100, runs: 100, lastPlayed: 129 });
    expect(form.b).toMatchObject({ matches: 50, runs: 100, lastPlayed: 49 });
  });

  it("skips a match in which no ball was bowled", () => {
    expect(buildForm([{ timestamp: 1, playerMatchStats: [line("a", {})] }])).toEqual({});
  });
});

describe("decideTypes", () => {
  const form: FormMap = {
    bat: f(300, 20),
    both: f(280, 8),
    bowl: f(100, 7),
    weak: f(150, 19),
  };

  it("finds batters, bowlers and all-rounders, whatever tag they had", () => {
    const types = decideTypes(
      [p("bat", "BOWL"), p("both"), p("bowl", "BAT"), p("weak")],
      form,
      NOW,
    );
    expect(types.bat).toEqual({ type: "BAT", role: "BAT" });
    expect(types.both.type).toBe("ALL");
    expect(types.bowl).toEqual({ type: "BOWL", role: "BOWL" });
  });

  it("only ever gives batter or bowler as the tag to save", () => {
    const more = { ...form, best: f(400, 9), tail: f(90, 21) };
    const types = decideTypes(Object.keys(more).map((id) => p(id)), more, NOW);
    expect(types.both).toEqual({ type: "ALL", role: "BOWL" });
    expect(types.best).toEqual({ type: "ALL", role: "BAT" });
  });

  it("keeps the tag of a player with under 30 balls", () => {
    const few = { ...form, new: f(500, 1, { ballsFaced: 29, ballsBowled: 29 }) };
    expect(decideTypes([p("new", "BOWL")], few, NOW).new.role).toBe("BOWL");
    expect(decideTypes([p("new", "BAT")], few, NOW).new.role).toBe("BAT");
  });

  it("compares with the club's regulars, not with those long gone", () => {
    const old = { lastPlayed: NOW - 91 * DAY };
    const gone = { g1: f(50, 6, old), g2: f(40, 6, old), g3: f(30, 6, old) };
    const alone = decideTypes([p("weak")], form, NOW);
    expect(decideTypes([p("weak")], { ...form, ...gone }, NOW)).toEqual(alone);
  });
});

describe("balanceTeams", () => {
  const spread = (n: number): FormMap =>
    Object.fromEntries(
      Array.from({ length: n }, (_, i) => [
        `p${i}`,
        f(100 + ((i * 7) % n) * 10, 8 + ((i * 5) % n), {
          runs: 100 + ((i * 7) % n) * 10,
          wickets: (i * 3) % n,
        }),
      ]),
    );

  it("always ends equal, or one apart when the total is odd", () => {
    for (let n = 2; n <= 22; n++) {
      const all = Array.from({ length: n }, (_, i) => p(`p${i}`));
      for (const cut of [0, 1, Math.ceil(n * 0.7), n]) {
        for (const form of [spread(n), {}]) {
          const r = balanceTeams(all.slice(0, cut), all.slice(cut), form, NOW);
          expect(Math.abs(r.team1.length - r.team2.length)).toBe(n % 2);
          expect(ids([...r.team1, ...r.team2]).sort()).toEqual(ids(all).sort());
        }
      }
    }
  });

  it("weighs economy 60 and wickets 40 when ranking bowlers", () => {
    // The worked example agreed with Vinod ranks them B, A, C, D.
    const form: FormMap = {
      A: f(null, 6, { wickets: 1 }),
      B: f(null, 7, { wickets: 9 }),
      C: f(null, 8, { wickets: 7 }),
      D: f(null, 9, { wickets: 4 }),
    };
    const share = (t1: string[], t2: string[]) =>
      compareTeams(t1.map((x) => p(x)), t2.map((x) => p(x)), form, NOW).share;
    expect(share(["B", "D"], ["A", "C"])).toBeCloseTo(0.5);
    expect(share(["B", "C"], ["A", "D"])).toBeGreaterThan(0.5);
  });

  it("splits each type evenly, give or take one", () => {
    const form = spread(16);
    const all = Object.keys(form).map((id) => p(id));
    const types = decideTypes(all, form, NOW);
    const r = balanceTeams(all.slice(0, 8), all.slice(8), form, NOW);
    for (const type of ["BOWL", "BAT", "ALL"]) {
      const count = (t: player[]) => t.filter((x) => types[x.id].type === type).length;
      expect(Math.abs(count(r.team1) - count(r.team2))).toBeLessThanOrEqual(1);
    }
  });

  it("gives other teams on every tap, still close, with corrected tags", () => {
    for (const n of [4, 9, 14, 15]) {
      const form = spread(n);
      const all = Object.keys(form).map((id) => p(id, "BAT"));
      const types = decideTypes(all, form, NOW);
      let now = { team1: all.slice(0, n / 2), team2: all.slice(n / 2) };
      for (let tap = 0; tap < 10; tap++) {
        const next = balanceTeams(now.team1, now.team2, form, NOW);
        const before = ids(now.team1).sort().join();
        expect(ids(next.team1).sort().join()).not.toBe(before);
        expect(ids(next.team2).sort().join()).not.toBe(before);
        for (const x of [...next.team1, ...next.team2]) {
          expect(x.role).toBe(types[x.id].role);
        }
        if (n % 2 === 0) {
          const { share } = compareTeams(next.team1, next.team2, form, NOW);
          expect(Math.abs(share - 0.5)).toBeLessThan(0.06);
        }
        now = next;
      }
    }
  });
});

describe("compareTeams", () => {
  const form: FormMap = {
    a: f(400, null),
    b: f(300, null),
    c: f(200, null),
    d: f(100, null),
    e: f(null, 8),
  };

  it("compares each type on its own", () => {
    const even = compareTeams([p("a"), p("d")], [p("b"), p("c"), p("e")], form, NOW);
    expect(even.types.map((t) => [t.type, t.count1, t.count2])).toEqual([
      ["BOWL", 0, 1],
      ["BAT", 2, 2],
      ["ALL", 0, 0],
    ]);
    expect(even.types.map((t) => t.share)).toEqual([0, 0.5, null]);
    const lopsided = compareTeams([p("a"), p("b")], [p("c"), p("d")], form, NOW);
    expect(lopsided.types[1].share).toBeGreaterThan(0.55);
  });

  it("copes with empty teams", () => {
    expect(compareTeams([], [], {}, NOW).share).toBe(0.5);
  });
});
