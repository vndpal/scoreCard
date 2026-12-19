import { Alert } from "react-native";
import { waitForPendingWrites } from "@react-native-firebase/firestore";
import db from "@/firebase";
import { getSyncState } from "@/firebase/services/firestore";

/** How long "Wait for sync" holds on before giving up and just finishing. */
const SYNC_WAIT_TIMEOUT_MS = 20000;

const entryWord = (count: number) => (count === 1 ? "entry" : "entries");

/**
 * Warns, at match completion, that entries are still only on this phone.
 *
 * Completing a match is when the phone tends to get handed over — to the next
 * scorer, or to whoever wants to see the scorecard. If writes are still sitting
 * in this device's local cache, that handover is exactly when the data appears
 * to vanish: the other phone reads the server, which has never seen those balls.
 * A chip on screen stops being noticed after two hours of scoring; this fires at
 * the one moment it matters.
 *
 * This deliberately never cancels the completion. Three of the four callers run
 * inside the ball-submission flow, where the match has already physically ended
 * — refusing to finalise there would strand a match that is over but not marked
 * complete, with no way back to that code path. Waiting is offered; refusing is
 * not. The data is safe either way.
 */
export const warnIfUnsyncedAtMatchEnd = async (): Promise<void> => {
  const { pending } = getSyncState();

  if (pending === 0) {
    return;
  }

  const shouldWait = await new Promise<boolean>((resolve) => {
    Alert.alert(
      "Entries not yet synced",
      `${pending} ${entryWord(pending)} ${
        pending === 1 ? "is" : "are"
      } still only on this phone. Keep this device until they sync — do not ` +
        "open this match on another phone yet.",
      [
        { text: "Finish anyway", onPress: () => resolve(false) },
        { text: "Wait for sync", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) }
    );
  });

  if (!shouldWait) {
    return;
  }

  const synced = await Promise.race([
    waitForPendingWrites(db).then(() => true),
    new Promise<boolean>((resolve) =>
      setTimeout(() => resolve(false), SYNC_WAIT_TIMEOUT_MS)
    ),
  ]).catch(() => false);

  if (synced) {
    return;
  }

  Alert.alert(
    "Still not synced",
    "The entries could not be sent, most likely because there is no " +
      "connection. They stay safe on this phone and upload automatically when " +
      "you get signal — keep using this device until then."
  );
};
