import db from "../index";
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

export const firestoreService = {
  create: async <T extends FirebaseFirestoreTypes.DocumentData>(
    collectionName: string,
    id: string,
    data: T
  ): Promise<void> => {
    try {
      // Deliberately not awaited (offline support / responsiveness), but a
      // rejection means the server refused the write and rolled the local
      // cache back — log it so the failure isn't invisible.
      setDoc(doc(db, collectionName, id), {
        ...data,
        updatedAt: serverTimestamp(),
      }).catch((error: any) =>
        console.error("firestore create failed", collectionName, id, error)
      );
    } catch (error: any) {
      console.log("error in creating doc", error);
    }
  },

  createWithAutoId: async <T extends FirebaseFirestoreTypes.DocumentData>(
    collectionName: string,
    data: T
  ): Promise<string> => {
    const docRef = doc(collection(db, collectionName));
    setDoc(docRef, { ...data, updatedAt: serverTimestamp() }).catch(
      (error: any) =>
        console.error("firestore create failed", collectionName, error)
    );
    return docRef.id;
  },

  get: async <T>(collectionName: string, id: string): Promise<T | null> => {
    const docSnap = await getDoc(doc(db, collectionName, id));
    return docSnap.exists ? (docSnap.data() as T) : null;
  },

  getAll: async <T>(collectionName: string): Promise<T[]> => {
    const querySnapshot = await getDocs(collection(db, collectionName));
    return querySnapshot.docs.map(
      (doc) => ({ id: doc.id, ...(doc.data() as any) } as T)
    );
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

      const querySnapshot = await getDocs(q);

      return querySnapshot.docs.map(
        (doc) => ({ id: doc.id, ...(doc.data() as any) } as T)
      );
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
    updateDoc(docRef, { ...updates, updatedAt: serverTimestamp() }).catch(
      (error: any) =>
        console.error("firestore update failed", collectionName, id, error)
    );
  },

  upsert: async (
    collectionName: string,
    id: string,
    updates: Record<string, any>
  ): Promise<void> => {
    const docRef = doc(db, collectionName, id);
    setDoc(docRef, { ...updates, updatedAt: serverTimestamp() }).catch(
      (error: any) =>
        console.error("firestore upsert failed", collectionName, id, error)
    );
  },

  delete: async (collectionName: string, id: string): Promise<void> => {
    deleteDoc(doc(db, collectionName, id)).catch((error: any) =>
      console.error("firestore delete failed", collectionName, id, error)
    );
  },

  query: async <T>(
    collectionName: string,
    filters: { field: string; operator: WhereFilterOp; value: any }[],
    orderByField?: string,
    direction?: "asc" | "desc",
    fromCache = false
  ): Promise<T[]> => {
    let q: any = collection(db, collectionName);
    filters.forEach(({ field, operator, value }) => {
      q = query(q, where(field, operator, value));
    });
    if (orderByField) {
      q = query(q, orderBy(orderByField, direction));
    }
    const querySnapshot = await (fromCache ? getDocsFromCache(q) : getDocs(q));
    return querySnapshot.docs.map(
      (doc) => ({ id: doc.id, ...(doc.data() as any) } as T)
    );
  },

  getLatest: async <T>(
    collectionName: string,
    filters: { field: string; operator: WhereFilterOp; value: any }[],
    orderByField: string,
    direction: "asc" | "desc",
    fromCache = false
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
      const querySnapshot = await (fromCache
        ? getDocsFromCache(q)
        : getDocs(q));

      if (querySnapshot.empty) {
        return null;
      }

      const doc = querySnapshot.docs[0];
      return { id: doc.id, ...(doc.data() as any) } as T;
    } catch (error: any) {
      console.log("error in getting latest", error);
      return null;
    }
  },

  /** Like `query`, and says whether the answer came from the phone's cache. */
  queryWithSource: async <T>(
    collectionName: string,
    filters: { field: string; operator: WhereFilterOp; value: any }[]
  ): Promise<{ rows: T[]; fromCache: boolean }> => {
    const snapshot = await getDocs(
      query(
        collection(db, collectionName),
        ...filters.map(({ field, operator, value }) =>
          where(field, operator, value)
        )
      )
    );
    return {
      rows: snapshot.docs.map(
        (doc) => ({ id: doc.id, ...(doc.data() as any) } as T)
      ),
      fromCache: snapshot.metadata.fromCache,
    };
  },

  /** Ids of the latest documents, newest first. */
  getLatestIds: async (
    collectionName: string,
    filters: { field: string; operator: WhereFilterOp; value: any }[],
    orderByField: string,
    count: number
  ): Promise<string[]> => {
    const snapshot = await getDocs(
      query(
        collection(db, collectionName),
        ...filters.map(({ field, operator, value }) =>
          where(field, operator, value)
        ),
        orderBy(orderByField, "desc"),
        limit(count)
      )
    );
    return snapshot.docs.map((doc) => doc.id);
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
