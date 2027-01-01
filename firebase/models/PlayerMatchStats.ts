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

  static async getAllFromClub(
    clubId: string
  ): Promise<{ stats: playerMatchStats[]; fromCache: boolean }> {
    const { rows, fromCache } =
      await firestoreService.queryWithSource<playerMatchStats>(
        COLLECTION_NAME,
        [{ field: "clubId", operator: "==", value: clubId }]
      );
    return { stats: rows, fromCache };
  }

  static async getAllFromClubCache(
    clubId: string
  ): Promise<playerMatchStats[]> {
    return firestoreService.getFromCache<playerMatchStats>(COLLECTION_NAME, {
      field: "clubId",
      operator: "==",
      value: clubId,
    });
  }

  /** At most 30 ids, Firestore's limit for one query. */
  static async getByMatchIds(
    clubId: string,
    matchIds: string[]
  ): Promise<playerMatchStats[]> {
    return firestoreService.query<playerMatchStats>(COLLECTION_NAME, [
      { field: "clubId", operator: "==", value: clubId },
      { field: "matchId", operator: "in", value: matchIds },
    ]);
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

  static async update(
    matchId: string,
    data: Partial<playerMatchStats>
  ): Promise<void> {
    const stats = await this.getByMatchId(matchId);
    if (stats) {
      try {
        await firestoreService.update(COLLECTION_NAME, stats.id || "", data);
      } catch (error: any) {
        console.error("Error updating PlayerMatchStats:", error);
        throw error;
      }
    } else {
      throw new Error(`PlayerMatchStats not found for matchId: ${matchId}`);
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
