import { player } from "@/types/player";
import {
  findCommonPlayer,
  isExtraPlayer,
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
const place = (batting: player[], fielding: player[]) => {
  const r = placeCommonPlayer(batting, fielding);
  return [ids(r.batting), ids(r.fielding), r.moved, !!r.common];
};

describe("isExtraPlayer", () => {
  it("is anyone in the team that is one bigger, and nobody else", () => {
    expect(isExtraPlayer("c", team("ab"), team("cde"))).toBe(true);
    expect(isExtraPlayer("a", team("ab"), team("cde"))).toBe(false);
  });

  it("is nobody with equal teams, a wider gap, or outside both teams", () => {
    expect(isExtraPlayer("a", team("ab"), team("cd"))).toBe(false);
    expect(isExtraPlayer("c", team("ab"), team("cdef"))).toBe(false);
    expect(isExtraPlayer("z", team("ab"), team("cd"))).toBe(false);
  });
});

describe("placeCommonPlayer", () => {
  it("moves the common player into the team batting first", () => {
    expect(place(team("ab"), team("cdx", "x"))).toEqual(["abx", "cd", true, true]);
  });

  it("leaves them there when they already are in it", () => {
    expect(place(team("abx", "x"), team("cd"))).toEqual(["abx", "cd", false, true]);
  });

  it("changes nothing without a common player", () => {
    expect(place(team("ab"), team("cde"))).toEqual(["ab", "cde", false, false]);
  });

  it("changes nothing when they aren't the extra player", () => {
    expect(place(team("abe"), team("cx", "x"))).toEqual(["abe", "cx", false, false]);
    expect(place(team("ab"), team("cx", "x"))).toEqual(["ab", "cx", false, false]);
  });

  it("never leaves them in both teams after a half finished save", () => {
    expect(place(team("abx", "x"), team("cdx", "x"))).toEqual(["abx", "cd", true, true]);
  });
});

it("keeps one common player when both teams were saved with one", () => {
  const [t1, t2] = [team("ab", "a"), team("cdx", "x")];
  expect(findCommonPlayer(t1, t2)?.id).toBe("x");
  const r = placeCommonPlayer(t1, t2);
  expect(ids([...r.batting, ...r.fielding].filter((p) => p.common))).toBe("x");
});

it("marks one player and clears the rest", () => {
  const saved = markCommonPlayer(team("abc", "a"), "b");
  expect(ids(saved.filter((p) => p.common))).toBe("b");
  expect("common" in saved[0]).toBe(false);
});
