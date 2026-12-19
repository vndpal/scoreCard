import db from "../index";
import {
  readWithCacheFallback,
  trackWrite,
} from "@/utils/offlineSupport";
import { startRecordingPendingWrites } from "@/utils/pendingWrites";
import {
  collection,
  doc,
  setDoc,
  getDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  getDocsFromCache,
  getDocsFromServer,
  FirebaseFirestoreTypes,
  getDocFromCache,
  writeBatch,
  serverTimestamp,
} from "@react-native-firebase/firestore";

type WhereFilterOp = FirebaseFirestoreTypes.WhereFilterOp;
type Filter = { field: string; operator: WhereFilterOp; value: any };

// The offline read/write behaviour lives in utils/offlineSupport so it can be
// unit tested; this file imports firebase/index, which calls getApp() at import
// time and is therefore unusable from jest.
export {
  getSyncState,
  subscribeToSyncState,
  clearFailedWrites,
  PENDING_WARNING_THRESHOLD,
} from "@/utils/offlineSupport";
export type { SyncState } from "@/utils/offlineSupport";

// Registered at module scope because every write in the app goes through this
// file: by the time anything can call a write method, the recorder that survives
// an app kill is already listening.
startRecordingPendingWrites();

const buildQuery = (
  collectionName: string,
  filters: Filter[],
  orderByField?: string,
  direction?: "asc" | "desc"
): any => {
  let q: any = collection(db, collectionName);
  filters.forEach(({ field, operator, value }) => {
    q = query(q, where(field, operator, value));
  });
  if (orderByField) {
    q = query(q, orderBy(orderByField, direction ?? "asc"));
  }
  return q;
};

const mapDocs = <T,>(snapshot: any): T[] =>
  snapshot.docs.map((d: any) => ({ id: d.id, ...(d.data() as any) } as T));

const readQuery = (q: any): Promise<any> =>
  readWithCacheFallback(
    () => getDocs(q),
    () => getDocsFromCache(q)
  );

/**
 * As readQuery, but getDocFromCache *rejects* for an uncached document where the
 * query form just returns an empty snapshot. Callers read null as "does not
 * exist", so log the difference rather than letting the two look identical.
 */
const readDoc = async (ref: any): Promise<any | null> => {
  try {
    return await readWithCacheFallback(
      () => getDoc(ref),
      () => getDocFromCache(ref)
    );
  } catch (error: any) {
    console.warn(
      "firestore doc unreachable and not cached:",
      ref?.path,
      error?.message ?? error
    );
    return null;
  }
};

export const firestoreService = {
  create: async <T extends FirebaseFirestoreTypes.DocumentData>(
    collectionName: string,
    id: string,
    data: T
  ): Promise<void> => {
    try {
      // Deliberately not awaited: offline the promise would not settle for
      // hours. trackWrite keeps it visible in the sync indicator instead.
      trackWrite(
        setDoc(doc(db, collectionName, id), {
          ...data,
          updatedAt: serverTimestamp(),
        }),
        "create " + collectionName + "/" + id
      );
    } catch (error: any) {
      console.error("error in creating doc", collectionName, id, error);
    }
  },

  createWithAutoId: async <T extends FirebaseFirestoreTypes.DocumentData>(
    collectionName: string,
    data: T
  ): Promise<string> => {
    const docRef = doc(collection(db, collectionName));
    trackWrite(
      setDoc(docRef, { ...data, updatedAt: serverTimestamp() }),
      "create " + collectionName + "/" + docRef.id
    );
    return docRef.id;
  },

  get: async <T>(collectionName: string, id: string): Promise<T | null> => {
    const docSnap = await readDoc(doc(db, collectionName, id));
    return docSnap?.exists ? (docSnap.data() as T) : null;
  },

  getAll: async <T>(collectionName: string): Promise<T[]> => {
    const querySnapshot = await readQuery(collection(db, collectionName));
    return mapDocs<T>(querySnapshot);
  },

  /**
   * Forces a server read purely to refresh the local cache. Plain getDocs can be
   * served from cache, which would make the offline warm-up a silent no-op that
   * reports success. Returns the number of documents cached.
   */
  fetchFromServer: async (
    collectionName: string,
    filters: Filter[]
  ): Promise<number> => {
    const snapshot = await getDocsFromServer(buildQuery(collectionName, filters));
    return snapshot.size;
  },

  getAllFromCache: async <T>(collectionName: string): Promise<T[]> => {
    const querySnapshot = await getDocsFromCache(
      collection(db, collectionName)
    );
    return querySnapshot.docs.map(
      (doc) => ({ id: doc.id, ...(doc.data() as any) } as T)
    );
  },

  getFromCache: async <T>(
    collectionName: string,
    filters: { field: string; operator: WhereFilterOp; value: any }
  ): Promise<T[]> => {
    const q = query(
      collection(db, collectionName),
      where(filters.field, filters.operator, filters.value)
    );
    const querySnapshot = await getDocsFromCache(q);
    return querySnapshot.docs.map(
      (doc) => ({ id: doc.id, ...(doc.data() as any) } as T)
    );
  },

  getAllOrderby: async <T>(
    collectionName: string,
    orderByField: string,
    direction: "asc" | "desc",
    filters: { field: string; operator: WhereFilterOp; value: any }[]
  ): Promise<T[]> => {
    try {
      const q = query(
        collection(db, collectionName),
        orderBy(orderByField, direction),
        ...filters.map(({ field, operator, value }) =>
          where(field, operator, value)
        )
      );

      const querySnapshot = await readQuery(q);

      return mapDocs<T>(querySnapshot);
    } catch (error: any) {
      throw error;
    }
  },

  update: async (
    collectionName: string,
    id: string,
    updates: Record<string, any>
  ): Promise<void> => {
    const docRef = doc(db, collectionName, id);
    trackWrite(
      updateDoc(docRef, { ...updates, updatedAt: serverTimestamp() }),
      "update " + collectionName + "/" + id
    );
  },

  upsert: async (
    collectionName: string,
    id: string,
    updates: Record<string, any>
  ): Promise<void> => {
    const docRef = doc(db, collectionName, id);
    trackWrite(
      setDoc(docRef, { ...updates, updatedAt: serverTimestamp() }),
      "upsert " + collectionName + "/" + id
    );
  },

  delete: async (collectionName: string, id: string): Promise<void> => {
    trackWrite(
      deleteDoc(doc(db, collectionName, id)),
      "delete " + collectionName + "/" + id
    );
  },

  query: async <T>(
    collectionName: string,
    filters: { field: string; operator: WhereFilterOp; value: any }[],
    orderByField?: string,
    direction?: "asc" | "desc"
  ): Promise<T[]> => {
    const querySnapshot = await readQuery(
      buildQuery(collectionName, filters, orderByField, direction)
    );
    return mapDocs<T>(querySnapshot);
  },

  getLatest: async <T>(
    collectionName: string,
    filters: { field: string; operator: WhereFilterOp; value: any }[],
    orderByField: string,
    direction: "asc" | "desc"
  ): Promise<T | null> => {
    const q = query(
      collection(db, collectionName),
      ...filters.map(({ field, operator, value }) =>
        where(field, operator, value)
      ),
      orderBy(orderByField, direction),
      limit(1)
    );
    try {
      const querySnapshot = await readQuery(q);

      if (querySnapshot.empty) {
        return null;
      }

      const doc = querySnapshot.docs[0];
      return { id: doc.id, ...(doc.data() as any) } as T;
    } catch (error: any) {
      // Returning null reads downstream as "no such match", so this must never
      // quietly absorb a network problem — readQuery has already tried the
      // cache by the time we get here.
      console.error("error in getting latest", collectionName, error);
      return null;
    }
  },

  clearDatabase: async (): Promise<void> => {
    try {
      // Predefined list of collections to clear
      const collections = [
        "matches",
        "matchScores",
        "players",
        "playerCareerStats",
        "playerTournamentStats",
        "playerMatchStats",
        "teams",
        "teamPlayerMapping",
        "clubs",
        "tournaments",
        "tournamentStandings",
      ];

      // Clear each collection
      for (const collectionName of collections) {
        await firestoreService.clearCollection(collectionName);
      }

      console.log("Database and local cache reset successfully");
    } catch (error) {
      console.error("Error resetting database:", error);
      throw error;
    }
  },

  deleteEntireClub: async (clubId: string): Promise<void> => {
    try {
      // Predefined list of collections to clear
      const collections = [
        "matches",
        "matchScores",
        "players",
        "playerCareerStats",
        "playerTournamentStats",
        "playerMatchStats",
        "teams",
        "teamPlayerMapping",
        "tournaments",
        "tournamentStandings",
      ];

      // Clear each collection
      for (const collectionName of collections) {
        await firestoreService.clearCollectionByClubId(collectionName, clubId);
      }

      await deleteDoc(doc(db, "clubs", clubId));

      console.log("Database and local cache reset successfully");
    } catch (error) {
      console.error("Error resetting database:", error);
      throw error;
    }
  },

  clearCollection: async (collectionName: string): Promise<void> => {
    try {
      // Get all documents in batches
      while (true) {
        const snapshot = await getDocs(
          query(collection(db, collectionName), limit(500))
        );

        if (snapshot.empty) {
          break;
        }

        const batch = writeBatch(db);
        for (const docSnapshot of snapshot.docs) {
          if (collectionName === "matchScores") {
            const subSnapshot = await getDocs(
              collection(docSnapshot.ref, "balls")
            );
            for (const subDoc of subSnapshot.docs) {
              await deleteDoc(subDoc.ref);
            }
          }
          batch.delete(docSnapshot.ref);
        }

        await batch.commit();

        if (snapshot.docs.length < 500) {
          break;
        }
      }

      console.log(`Cleared collection: ${collectionName}`);
    } catch (error) {
      console.error(`Error clearing collection ${collectionName}:`, error);
      throw error;
    }
  },

  clearCollectionByClubId: async (
    collectionName: string,
    clubId: string
  ): Promise<void> => {
    try {
      // Get all documents in batches
      while (true) {
        const snapshot = await getDocs(
          query(
            collection(db, collectionName),
            where("clubId", "==", clubId),
            limit(500)
          )
        );

        if (snapshot.empty) {
          break;
        }

        const batch = writeBatch(db);
        for (const docSnapshot of snapshot.docs) {
          if (collectionName === "matchScores") {
            const subSnapshot = await getDocs(
              collection(docSnapshot.ref, "balls")
            );
            for (const subDoc of subSnapshot.docs) {
              await deleteDoc(subDoc.ref);
            }
          }
          batch.delete(docSnapshot.ref);
        }

        await batch.commit();

        if (snapshot.docs.length < 500) {
          break;
        }
      }

      console.log(`Cleared collection: ${collectionName}`);
    } catch (error) {
      console.error(`Error clearing collection ${collectionName}:`, error);
      throw error;
    }
  },
};
