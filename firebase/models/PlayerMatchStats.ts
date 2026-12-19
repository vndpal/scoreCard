import { firestoreService } from "../services/firestore";
import { playerMatchStats } from "../../types/playerMatchStats";
import { playerStats } from "../../types/playerStats";
import { Match } from "./Match";
const COLLECTION_NAME = "playerMatchStats";

export class PlayerMatchStats implements playerMatchStats {
  matchId: string;
  tournamentId: string;
  clubId: string;
  playerMatchStats: playerStats[];
  timestamp: number;

  constructor(data: playerMatchStats) {
    this.matchId = data.matchId;
    this.tournamentId = data.tournamentId;
    this.clubId = data.clubId;
    this.playerMatchStats = data.playerMatchStats;
    this.timestamp = data.timestamp;
  }

  static async create(data: playerMatchStats): Promise<PlayerMatchStats> {
    const id = await firestoreService.createWithAutoId(COLLECTION_NAME, data);
    return new PlayerMatchStats(data);
  }

  static async getByMatchId(matchId: string): Promise<playerMatchStats | null> {
    if (!matchId) {
      return null;
    }

    const data = await firestoreService.query<playerMatchStats>(
      COLLECTION_NAME,
      [
        {
          field: "matchId",
          operator: "==",
          value: matchId,
        },
      ]
    );
    const res = data.length > 0 ? { ...data[0], id: data[0].id } : null;
    return res;
  }

  static async getAllByPlayerId(
    playerId: string,
    tournamentId: string
  ): Promise<playerStats[]> {
    const stats = await firestoreService.query<playerMatchStats>(
      COLLECTION_NAME,
      [{ field: "tournamentId", operator: "==", value: tournamentId }],
      "timestamp"
    );

    return stats.flatMap((stat) =>
      stat.playerMatchStats.filter(
        (playerStat) => playerStat.playerId === playerId
      )
    );
  }

  /**
   * Writes straight to a known document id.
   *
   * The scoring screen fetches this document when the match opens, so it already
   * holds the id. `update` below re-queried for it on every single ball, which
   * was the only blocking network call in the ball-entry path: on a weak signal
   * it either hung (freezing the entry pad) or threw, and a throw skipped the
   * ball write entirely. Prefer this everywhere on the hot path.
   */
  static async updateById(
    docId: string,
    data: Partial<playerMatchStats>
  ): Promise<void> {
    if (!docId) {
      console.error("PlayerMatchStats.updateById called without a document id");
      return;
    }
    await firestoreService.update(COLLECTION_NAME, docId, data);
  }

  /** Looks the document up first. Only use where the id is genuinely unknown. */
  static async update(
    matchId: string,
    data: Partial<playerMatchStats>
  ): Promise<void> {
    const stats = await this.getByMatchId(matchId);
    if (stats?.id) {
      await this.updateById(stats.id, data);
    } else {
      // Never throw: callers run this mid-scoring, and an exception here used to
      // abort the rest of the ball submission.
      console.error("PlayerMatchStats not found for matchId:", matchId);
    }
  }

  static async delete(matchId: string): Promise<void> {
    const stats = await this.getByMatchId(matchId);
    if (stats) {
      await firestoreService.delete(COLLECTION_NAME, stats.id || "");
    } else {
      throw new Error(`PlayerMatchStats not found for matchId: ${matchId}`);
    }
  }

  toObject(): playerMatchStats {
    return {
      matchId: this.matchId,
      tournamentId: this.tournamentId,
      clubId: this.clubId,
      playerMatchStats: this.playerMatchStats,
      timestamp: this.timestamp,
    };
  }
}
