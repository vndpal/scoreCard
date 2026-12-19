import {
  disableNetwork,
  enableNetwork,
  getFirestore,
} from "@react-native-firebase/firestore";
import { getApp } from "@react-native-firebase/app";

const app = getApp();
const db = getFirestore(app);

// Offline behaviour is load-bearing for this app: a scorer at a remote ground
// records a whole day of matches with no signal, and the local cache is the only
// copy until they get back in range. None of this was configured before, so the
// app relied on SDK defaults — including a ~100MB LRU-evicted cache, which a full
// day of scoring can approach.
//
// Must run before any other Firestore call, which is why it sits at module scope:
// every model imports this file before it touches the database.
db.settings({
  persistence: true,
  // CACHE_SIZE_UNLIMITED. A day's queued writes must never be evicted before they
  // sync. (Firestore never evicts un-synced writes, but cached documents share the
  // same budget, so a bounded cache can still push the total against the limit.)
  cacheSizeBytes: -1,
  // Firestore rejects `undefined` outright; several models hand-sanitise it today.
  ignoreUndefinedProperties: true,
  // Without this, `updatedAt: serverTimestamp()` reads back as null on the writing
  // device until the server acks — which offline means "all day".
  serverTimestampBehavior: "estimate",
}).catch((error: any) =>
  console.error("Failed to apply Firestore settings", error)
);

// ---------------------------------------------------------------------------
// The launch gate
// ---------------------------------------------------------------------------

/**
 * Every launch starts with the network switched off, and stays that way until
 * the app has checked whether this phone is holding entries the server has never
 * seen.
 *
 * The gate has to be unconditional, and it has to be here. Once a write is in
 * Firestore's mutation queue there is no API to take it back, so the only moment
 * the app can still decide the fate of a day's offline scoring is *before* the
 * client reconnects — and the client starts reconnecting on its own, within a
 * few hundred milliseconds of initialising. Waiting to read the marker out of
 * AsyncStorage first would lose that race, so the network goes off for every
 * launch and comes back a moment later on the overwhelmingly common clean path.
 *
 * Reads are unaffected while it is held: Firestore serves them from the cache,
 * which is what the app does offline anyway.
 */
const gate = disableNetwork(db).catch((error: any) =>
  console.error("Failed to hold the Firestore network gate", error)
);

let gateHeld = true;

export const isNetworkGateHeld = () => gateHeld;

/**
 * Lets Firestore connect. Safe to call more than once; the first call wins.
 *
 * Awaits the gate before lifting it, so a release that arrives before the
 * disable has landed cannot be undone by it.
 */
export const releaseNetworkGate = async (): Promise<void> => {
  if (!gateHeld) return;
  gateHeld = false;
  await gate;
  await enableNetwork(db).catch((error: any) =>
    console.error("Failed to release the Firestore network gate", error)
  );
};

export default db;
