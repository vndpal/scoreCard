import { PlayerTournamentStats } from "@/firebase/models/PlayerTournamentStats";
import { Tournament } from "@/firebase/models/Tournament";
import type { FormMap } from "./teamBalance";

/** A player is judged on this many of their own latest tournaments. */
const FORM_TOURNAMENTS = 4;
/** How many of the club's latest tournaments are read for everyone. */
const CLUB_TOURNAMENTS = 8;

type Row = Pick<
  PlayerTournamentStats,
  | "playerId"
  | "tournamentId"
  | "matches"
  | "runs"
  | "ballsFaced"
  | "wickets"
  | "overs"
  | "ballsBowled"
  | "runsConceded"
>;

export type RecentTournaments = {
  clubId: string;
  /** All of the club's tournaments, newest first. */
  order: string[];
  /** Each player's tournaments, by tournament id. */
  rows: Record<string, Record<string, Row>>;
  /** Players who have played in one of the club's latest tournaments. */
  regulars: Set<string>;
  /** Players for whom every tournament has been read. */
  complete: Set<string>;
};

const num = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) ? v : 0;

const addRows = (data: RecentTournaments, rows: Row[]) => {
  for (const row of rows) {
    // An undone match can leave a tournament with none.
    if (num(row.matches) <= 0) continue;
    (data.rows[row.playerId] ??= {})[row.tournamentId] = row;
  }
};

const count = (data: RecentTournaments, playerId: string) =>
  Object.keys(data.rows[playerId] ?? {}).length;

/** The player totals of the club's latest tournaments. */
export const loadRecentTournaments = async (
  clubId: string,
): Promise<RecentTournaments> => {
  const tournaments = await Tournament.getAllByClubId(clubId);
  const order = tournaments
    .sort((a, b) => num(b.date?.seconds) - num(a.date?.seconds))
    .map((t) => t.id);
  const data: RecentTournaments = {
    clubId,
    order,
    rows: {},
    regulars: new Set(),
    complete: new Set(),
  };
  const recent = await Promise.all(
    order
      .slice(0, CLUB_TOURNAMENTS)
      .map((id) =>
        PlayerTournamentStats.getAllFromTournamentAndClub(id, clubId),
      ),
  );
  addRows(data, recent.flat());
  data.regulars = new Set(Object.keys(data.rows));
  return data;
};

/** Reads further back for those who missed too many of the latest ones. */
export const loadPlayersTournaments = async (
  data: RecentTournaments,
  playerIds: string[],
): Promise<void> => {
  if (data.order.length <= CLUB_TOURNAMENTS) return;
  await Promise.all(
    playerIds
      .filter(
        (id) => count(data, id) < FORM_TOURNAMENTS && !data.complete.has(id),
      )
      .map(async (id) => {
        addRows(
          data,
          await PlayerTournamentStats.getAllForPlayer(id, data.clubId),
        );
        data.complete.add(id);
      }),
  );
};

/** Each player's totals over their own last 4 tournaments. */
export const buildForm = (data: RecentTournaments): FormMap => {
  const place = new Map(data.order.map((id, i) => [id, i]));
  const form: FormMap = {};
  for (const [playerId, rows] of Object.entries(data.rows)) {
    const latest = Object.values(rows)
      .filter((r) => place.has(r.tournamentId))
      .sort((a, b) => place.get(a.tournamentId)! - place.get(b.tournamentId)!)
      .slice(0, FORM_TOURNAMENTS);
    if (latest.length === 0) continue;
    const sum = (value: (r: Row) => number) =>
      latest.reduce((total, r) => total + value(r), 0);
    form[playerId] = {
      matches: sum((r) => num(r.matches)),
      runs: sum((r) => num(r.runs)),
      ballsFaced: sum((r) => num(r.ballsFaced)),
      wickets: sum((r) => num(r.wickets)),
      // `ballsBowled` holds only the balls of an unfinished over.
      ballsBowled: sum((r) => num(r.overs) * 6 + num(r.ballsBowled)),
      runsConceded: sum((r) => num(r.runsConceded)),
      regular: data.regulars.has(playerId),
    };
  }
  return form;
};
