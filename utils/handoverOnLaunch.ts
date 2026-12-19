import { Alert } from "react-native";
import {
  clearPersistence,
  terminate,
  waitForPendingWrites,
} from "@react-native-firebase/firestore";
import * as Updates from "expo-updates";
import db, { releaseNetworkGate } from "@/firebase";
import { STORAGE_ITEMS } from "@/constants/StorageItems";
import { removeItem } from "./asyncStorage";
import {
  clearCarriedOverWrites,
  forgetPendingWrites,
  loadCarriedOverWrites,
  PendingSnapshot,
} from "./pendingWrites";

/**
 * The handover question, asked once at launch.
 *
 * The scenario it exists for: a scorer is entering a match when the signal dies.
 * They carry on — the entries are safe on that phone, but only there. Later the
 * phone is swapped for a second one, which cannot see any of it and so has the
 * match re-entered from scratch. When the first phone finds signal again its
 * queue flushes, and because ball ids are deterministic and `currentScore` and
 * the `playerMatchStats` array are whole-object writes, the older data lands on
 * top of the newer and wins.
 *
 * No amount of merging fixes that: the two phones hold genuinely different
 * accounts of the same overs, and only a person knows which one is real. So the
 * app stops before uploading anything and asks. That is the whole design — one
 * question, at the one moment there is still a choice to make.
 */

/**
 * How long to keep waiting for the replayed queue before giving up on clearing
 * the record. Only affects whether the question is asked again next launch.
 */
const DRAIN_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * Returns what this phone is holding, or null if there is nothing to ask about —
 * in which case the network is already back on by the time this resolves.
 *
 * Must be awaited before anything else touches Firestore at launch.
 */
export const checkForUnsyncedHandover =
  async (): Promise<PendingSnapshot | null> => {
    const carried = await loadCarriedOverWrites();

    if (!carried || carried.total === 0) {
      await releaseNetworkGate();
      return null;
    }

    return carried;
  };

/**
 * Uploads the backlog: the answer for "nobody else touched this match".
 *
 * The replayed writes were issued by a process that no longer exists, so they
 * never pass back through `trackWrite` and nothing in the app can count them
 * down. Firestore itself is the only witness to the queue draining, which is
 * what `waitForPendingWrites` reports — deliberately not awaited here, because
 * a day's backlog takes minutes and the app must not wait on it.
 */
export const uploadUnsyncedWrites = async (): Promise<void> => {
  await releaseNetworkGate();

  Promise.race([
    waitForPendingWrites(db).then(() => true),
    new Promise<boolean>((resolve) =>
      setTimeout(() => resolve(false), DRAIN_TIMEOUT_MS)
    ),
  ])
    .then((drained) => {
      // On a timeout the entries are still queued and still only on this phone,
      // so the record has to stand — asking again next launch is correct.
      if (drained) return clearCarriedOverWrites();
    })
    .catch((error) =>
      console.warn("Could not confirm the write queue drained:", error)
    );
};

/**
 * Keeps uploads held for the rest of the session: the answer for "I need to go
 * and check the other phone first".
 *
 * Nothing is destroyed and nothing is sent. The app runs from its cache exactly
 * as it does at a ground with no signal, and the question comes back on the next
 * launch. This is the only answer of the three that can be taken back, which is
 * why it is the one offered when the scorer is unsure.
 */
export const holdUnsyncedWrites = (): void => {
  // Nothing to do — the gate is already held. Named so the call site reads as a
  // deliberate choice rather than a missing branch.
};

/**
 * Throws away everything this phone has queued: the answer for "the other phone
 * has the real version of this match".
 *
 * `clearPersistence` is the only way to drop queued mutations — there is no
 * per-write or per-match API — and it must run on a terminated instance before
 * any further database call, which is why the app restarts immediately
 * afterwards. Note that `terminate` alone would not do it: the SDK documents
 * that a terminated instance resumes sending its pending writes on next start.
 *
 * The cost of that bluntness: it also discards the warmed offline cache and any
 * queued entries for *other* matches. The dialog lists both before asking.
 */
export const discardUnsyncedWrites = async (): Promise<void> => {
  try {
    await terminate(db);
    await clearPersistence(db);
  } catch (error) {
    console.error("Failed to discard unsynced writes", error);
    Alert.alert(
      "Could not discard the entries",
      "Nothing has been deleted and nothing has been uploaded. Close the app " +
        "completely and open it again to try once more."
    );
    return;
  }

  // Only after the queue is definitely gone. If clearing the record failed
  // instead, the worst case is being asked again next launch about entries that
  // no longer exist — where "Upload now" does nothing. The reverse order could
  // let a surviving queue sync silently with no question asked at all.
  await forgetPendingWrites();
  // The cache this describes has just been destroyed along with everything else.
  await removeItem(STORAGE_ITEMS.OFFLINE_CACHE);

  try {
    await Updates.reloadAsync();
  } catch (error) {
    // Expected in a development build, where reloading is not permitted. The
    // Firestore instance is terminated at this point, so the app cannot carry
    // on regardless.
    console.warn("Could not restart automatically:", error);
    Alert.alert(
      "Entries discarded",
      "Close the app completely and open it again to finish. It will then " +
        "download the current data from the server."
    );
  }
};

export type { PendingSnapshot };
