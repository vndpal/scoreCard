import { playerStats } from "@/types/playerStats";
import { scorePerBall } from "@/types/scorePerBall";
import {
  applyWicketDetails,
  assignBatsman,
  BothInnings,
  describeEdit,
  diffBall,
  findImpossibilities,
  reconcileCrease,
  statsAfterEdit,
  suggestOutBatterId,
} from "@/utils/editBalls.core";
import { BallDoc } from "@/utils/swapMatchPlayers.core";

const P = (id: string) => ({ id, name: id.toUpperCase() });

const mkStat = (id: string, team: string): playerStats => ({
  playerId: id,
  name: id.toUpperCase(),
  team,
  runs: 0,
  ballsFaced: 0,
  fours: 0,
  sixes: 0,
  strikeRate: 0,
  average: 0,
  isOut: false,
  wickets: 0,
  overs: 0,
  ballsBowled: 0,
  extras: 0,
  runsConceded: 0,
  foursConceded: 0,
  sixesConceded: 0,
  maidens: 0,
  bowlingEconomy: 0,
  dotBalls: 0,
  catches: 0,
  stumpings: 0,
  runOuts: 0,
});

const mkBall = (
  n: number,
  run: number,
  striker: string,
  nonStriker: string,
  extra: Partial<scorePerBall> = {}
): BallDoc =>
  ({
    id: `ball_${n}`,
    run,
    extra: 0,
    totalRun: run,
    isWicket: false,
    isNoBall: false,
    isWideBall: false,
    isOverEnd: false,
    strikerBatter: P(striker),
    nonStrikerBatter: P(nonStriker),
    bowler: P("x"),
    outType: null,
    outBatterId: null,
    fielder: null,
    ...extra,
  }) as any;

const squad = () => [
  ...["a", "b", "c", "d"].map((id) => mkStat(id, "T1")),
  ...["x", "y", "z"].map((id) => mkStat(id, "T2")),
];
const stored = (inn: BothInnings) =>
  statsAfterEdit(squad(), [[], []], inn).stats;
const of = (stats: playerStats[], id: string) =>
  stats.find((s) => s.playerId === id)!;

describe("assignBatsman", () => {
  it("swaps ends when the player was at the other end", () => {
    const after = assignBatsman(mkBall(1, 4, "a", "b"), "striker", P("b"));
    expect(after.strikerBatter?.id).toBe("b");
    expect(after.nonStrikerBatter?.id).toBe("a");
  });

  it("replaces only that end for a player who was not at the crease", () => {
    const ball = mkBall(1, 4, "a", "b");
    expect(assignBatsman(ball, "striker", P("c"))).toMatchObject({
      strikerBatter: { id: "c" },
      nonStrikerBatter: { id: "b" },
    });
    expect(assignBatsman(ball, "nonStriker", P("c"))).toMatchObject({
      strikerBatter: { id: "a" },
      nonStrikerBatter: { id: "c" },
    });
  });

  it("is a no-op for the same player", () => {
    const ball = mkBall(1, 4, "a", "b");
    expect(assignBatsman(ball, "striker", P("a"))).toBe(ball);
  });
});

describe("wicket details", () => {
  const caught = mkBall(1, 0, "a", "b", {
    isWicket: true,
    outType: "caught",
    outBatterId: "a",
    fielder: P("y") as any,
  });

  it("suggests the replacement, or the same player if still there", () => {
    const replaced = assignBatsman(caught, "striker", P("c"));
    expect(suggestOutBatterId(caught, replaced)).toBe("c");
    const swapped = assignBatsman(caught, "striker", P("b"));
    expect(suggestOutBatterId(caught, swapped)).toBe("a");
  });

  it("drops the fielder for bowled and never writes undefined", () => {
    const after = applyWicketDetails(caught, {
      outBatterId: "a",
      outType: "bowled",
      fielder: P("y"),
    });
    expect(diffBall(caught, after)).toEqual({
      outType: "bowled",
      fielder: null,
    });
  });

  it("treats null and undefined as equal", () => {
    const ball = mkBall(1, 0, "a", "b");
    expect(
      diffBall(ball, { ...ball, outType: undefined, fielder: undefined })
    ).toBeNull();
  });

  it("moves the fielder's credit and the bowler's wicket", () => {
    const before: BothInnings = [[[caught]], []];
    const after: BothInnings = [
      [
        [
          applyWicketDetails(caught, {
            outBatterId: "b",
            outType: "runout",
            fielder: P("z"),
          }),
        ],
      ],
      [],
    ];
    const { stats } = statsAfterEdit(stored(before), before, after);
    expect(of(stats, "a").isOut).toBe(false);
    expect(of(stats, "b").isOut).toBe(true);
    expect(of(stats, "y").catches).toBe(0);
    expect(of(stats, "z").runOuts).toBe(1);
    expect(of(stats, "x").wickets).toBe(0);
  });
});

describe("describeEdit", () => {
  it("shows the original and the changed batsman", () => {
    const ball = mkBall(1, 4, "a", "b");
    expect(describeEdit(ball, assignBatsman(ball, "striker", P("b")))).toEqual([
      "A → B",
    ]);
    expect(
      describeEdit(ball, assignBatsman(ball, "nonStriker", P("c")))
    ).toEqual(["non-striker B → C"]);
  });

  it("shows changed wicket details", () => {
    const ball = mkBall(1, 0, "a", "b", {
      isWicket: true,
      outType: "caught",
      fielder: P("y") as any,
    });
    expect(
      describeEdit(
        ball,
        applyWicketDetails(ball, {
          outBatterId: "b",
          outType: "runout",
          fielder: P("z"),
        })
      )
    ).toEqual(["out: A → B", "caught (Y) → run out (Z)"]);
  });
});

describe("statsAfterEdit", () => {
  const b1 = mkBall(1, 4, "a", "b");
  const b2 = mkBall(2, 6, "a", "b");
  const before: BothInnings = [[[b2, b1]], []];
  const after: BothInnings = [
    [[b2, assignBatsman(b1, "striker", P("b"))]],
    [],
  ];

  it("moves one ball and keeps the total", () => {
    const { stats, changedIds } = statsAfterEdit(
      stored(before),
      before,
      after
    );
    expect(changedIds).toEqual(["a", "b"]);
    expect(of(stats, "a")).toMatchObject({ runs: 6, ballsFaced: 1, fours: 0 });
    expect(of(stats, "b")).toMatchObject({ runs: 4, ballsFaced: 1, fours: 1 });
    expect(of(stats, "a").runs + of(stats, "b").runs).toBe(10);
  });

  it("leaves unaffected rows exactly as stored, even if they had drifted", () => {
    const old = stored(before);
    of(old, "x").runsConceded = 99;
    of(old, "x").maidens = 2;
    expect(of(statsAfterEdit(old, before, after).stats, "x")).toBe(
      of(old, "x")
    );
  });
});

describe("findImpossibilities", () => {
  it("flags batting after getting out, and being out twice", () => {
    const out = (n: number) =>
      mkBall(n, 0, "a", "b", { isWicket: true, outBatterId: "a" });
    expect(findImpossibilities([[[mkBall(2, 1, "b", "c"), out(1)]], []])).toEqual(
      []
    );
    expect(findImpossibilities([[[out(2), out(1)]], []])).toEqual([
      "A faces a ball after getting out.",
      "A is out twice.",
    ]);
  });
});

describe("reconcileCrease", () => {
  const run = (
    crease: { batter1?: any; batter2?: any },
    before: BallDoc[],
    after: BallDoc[]
  ) => {
    const b: BothInnings = [[before], []];
    const a: BothInnings = [[after], []];
    const old = stored(b);
    return reconcileCrease(
      crease,
      { inning: b[0], stats: old },
      { inning: a[0], stats: statsAfterEdit(old, b, a).stats }
    );
  };

  it("keeps the scorer's strike when two batsmen trade a ball", () => {
    const ball = mkBall(1, 1, "a", "b");
    expect(
      run(
        { batter1: P("b"), batter2: P("a") },
        [ball],
        [assignBatsman(ball, "striker", P("b"))]
      )
    ).toEqual({ batter1: P("b"), batter2: P("a") });
  });

  it("brings in the right batsman when the wrong one was picked", () => {
    const ball = mkBall(1, 2, "a", "b");
    expect(
      run(
        { batter1: P("a"), batter2: P("b") },
        [ball],
        [assignBatsman(ball, "striker", P("c"))]
      )
    ).toEqual({ batter1: P("c"), batter2: P("b") });
  });

  it("does not move anyone for an older ball", () => {
    const old = mkBall(1, 2, "a", "b");
    const latest = mkBall(2, 2, "a", "b");
    expect(
      run(
        { batter1: P("a"), batter2: P("b") },
        [latest, old],
        [latest, assignBatsman(old, "striker", P("c"))]
      )
    ).toEqual({ batter1: P("a"), batter2: P("b") });
  });

  it("trades places when the wrong batsman was given out", () => {
    const ball = mkBall(1, 0, "a", "b", {
      isWicket: true,
      outType: "runout",
      outBatterId: "a",
    });
    expect(
      run(
        { batter1: undefined, batter2: P("b") },
        [ball],
        [applyWicketDetails(ball, { outBatterId: "b", outType: "runout" })]
      )
    ).toEqual({ batter1: undefined, batter2: P("a") });
  });
});
