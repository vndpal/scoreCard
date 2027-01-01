import { player } from "@/types/player";
import {
  findCommonPlayer,
  markCommonPlayer,
  placeCommonPlayer,
} from "./commonPlayer";

const team = (ids: string, common?: string): player[] =>
  ids.split("").map((id) => ({
    id,
    name: id,
    clubId: "c",
    ...(id === common ? { common: true } : {}),
  }));
const ids = (players: player[]) => players.map((p) => p.id).join("");

describe("placeCommonPlayer", () => {
  it("moves the common player into the team batting first", () => {
    const r = placeCommonPlayer(team("ab"), team("cdx", "x"));
    expect([ids(r.batting), ids(r.fielding)]).toEqual(["abx", "cd"]);
    expect(r.moved).toBe(true);
    expect(r.common?.id).toBe("x");
  });

  it("leaves them there when they already are in it", () => {
    const r = placeCommonPlayer(team("abx", "x"), team("cd"));
    expect([ids(r.batting), ids(r.fielding)]).toEqual(["abx", "cd"]);
    expect(r.moved).toBe(false);
  });

  it("changes nothing without a common player", () => {
    const r = placeCommonPlayer(team("ab"), team("cdx"));
    expect([ids(r.batting), ids(r.fielding)]).toEqual(["ab", "cdx"]);
  });

  it("changes nothing when the others are not equal", () => {
    const r = placeCommonPlayer(team("abe"), team("cdx", "x"));
    expect([ids(r.batting), ids(r.fielding)]).toEqual(["abe", "cdx"]);
    expect(r.common).toBeUndefined();
  });

  it("never leaves them in both teams after a half finished save", () => {
    const r = placeCommonPlayer(team("abx", "x"), team("cdx", "x"));
    expect([ids(r.batting), ids(r.fielding)]).toEqual(["abx", "cd"]);
    expect(r.moved).toBe(true);
  });
});

it("ignores marks on two different players", () => {
  expect(
    findCommonPlayer([...team("ab", "a"), ...team("cd", "c")]),
  ).toBeUndefined();
});

it("marks one player and clears the rest", () => {
  const saved = markCommonPlayer(team("abc", "a"), "b");
  expect(saved.filter((p) => p.common).map((p) => p.id)).toEqual(["b"]);
  expect("common" in saved[0]).toBe(false);
});
