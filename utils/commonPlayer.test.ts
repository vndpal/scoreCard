import { player } from "@/types/player";
import { placeCommonPlayer } from "./commonPlayer";

const team = (ids: string, common?: string): player[] =>
  ids.split("").map((id) => ({
    id,
    name: id,
    clubId: "c",
    ...(id === common ? { common: true } : {}),
  }));
const place = (batting: player[], fielding: player[]) => {
  const r = placeCommonPlayer(batting, fielding);
  const ids = (players: player[]) => players.map((p) => p.id).join("");
  return [ids(r.batting), ids(r.fielding), r.moved, r.stays];
};

it("moves the common player into the team batting first", () => {
  expect(place(team("ab"), team("cdx", "x"))).toEqual(["abx", "cd", true, false]);
});

it("leaves them there when they already are in it", () => {
  expect(place(team("abx", "x"), team("cd"))).toEqual(["abx", "cd", false, false]);
});

it("changes nothing without a common player", () => {
  expect(place(team("ab"), team("cde"))).toEqual(["ab", "cde", false, false]);
});

it("never makes the teams more than one player apart", () => {
  // From the smaller team, and from equal teams.
  expect(place(team("abe"), team("cx", "x"))).toEqual(["abe", "cx", false, true]);
  expect(place(team("ab"), team("cx", "x"))).toEqual(["ab", "cx", false, true]);
});

it("never leaves them in both teams after a half finished save", () => {
  expect(place(team("abx", "x"), team("cdx", "x"))).toEqual(["abx", "cd", true, false]);
});
