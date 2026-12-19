import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View, ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { doc, onSnapshot } from "@react-native-firebase/firestore";
import db from "@/firebase";
import { subscribeToSyncState } from "@/firebase/services/firestore";
import { useAppContext } from "@/context/AppContext";

/**
 * How long a connection state must hold before the chip reacts. A poor-signal
 * ground flaps constantly, and a chip strobing on and off mid-over would be
 * worse than no chip at all — but the two directions do not deserve the same
 * patience. Appearing late is the expensive mistake: the scorer carries on
 * believing their entries are uploading. Disappearing late costs nothing.
 *
 * Firestore itself takes about a second to admit it has lost the backend in
 * airplane mode, so four seconds here puts the chip on screen around five
 * seconds after the signal goes.
 */
const OFFLINE_DEBOUNCE_MS = 4000;
const ONLINE_DEBOUNCE_MS = 8000;

/**
 * A handful of unsent entries is the normal state of a phone on a ground with
 * patchy signal — Firestore clears them on its own the moment the connection
 * returns, so saying anything about it is noise. The chip only earns its place
 * once a backlog has built up that the scorer might want to act on (stay on the
 * app, walk towards signal, don't kill the process).
 */
export const CHIP_PENDING_THRESHOLD = 10;

/**
 * Tells the scorer their entries have not left the phone yet.
 *
 * Offline is read from Firestore itself — a document listener with
 * `includeMetadataChanges` reports `fromCache` whenever the client loses the
 * backend — rather than from a networking library. That is both one dependency
 * fewer and more honest: what matters is whether *Firestore* can reach its
 * server, not whether a radio is switched on.
 *
 * Note it reacts slowly by design, and slower still when a connection dies
 * silently (router down, phone still showing bars) because Firestore itself can
 * take up to a minute to notice.
 *
 * It floats over the screen rather than sitting in the layout: appearing
 * mid-over must not push the scoring pad down under the scorer's finger.
 */
export const OfflineChip: React.FC<{ style?: ViewStyle }> = ({ style }) => {
  const { club } = useAppContext();
  const [pending, setPending] = useState(0);
  const [showOffline, setShowOffline] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // What the chip currently says, and what a running timer is about to make it
  // say. Both are refs because the snapshot callback below outlives a render.
  const shownRef = useRef(false);
  const targetRef = useRef<boolean | null>(null);

  useEffect(() => subscribeToSyncState((s) => setPending(s.pending)), []);

  useEffect(() => {
    if (!club?.id) return;

    const clearTimer = () => {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      targetRef.current = null;
    };

    /**
     * Only act once a state has held long enough to be real — but measure that
     * from the *first* snapshot reporting it, not the latest. Restarting the
     * timer on every snapshot meant a connection that kept re-reporting the same
     * state pushed the deadline out indefinitely and the chip never appeared.
     */
    const settle = (offline: boolean) => {
      if (targetRef.current === offline) return; // already on its way
      clearTimer();
      if (offline === shownRef.current) return; // already there
      targetRef.current = offline;
      timer.current = setTimeout(
        () => {
          timer.current = null;
          targetRef.current = null;
          shownRef.current = offline;
          setShowOffline(offline);
        },
        offline ? OFFLINE_DEBOUNCE_MS : ONLINE_DEBOUNCE_MS
      );
    };

    const unsubscribe = onSnapshot(
      doc(db, "clubs", club.id),
      { includeMetadataChanges: true },
      (snapshot: any) => settle(!!snapshot?.metadata?.fromCache),
      // A listener error means we are certainly not connected.
      () => settle(true)
    );

    return () => {
      clearTimer();
      unsubscribe();
    };
  }, [club?.id]);

  // Offline earns the chip on its own, with or without a backlog: it is the
  // fact the scorer has to act on — stay in the app, don't hand the phone over,
  // walk back towards signal. Online it is the reverse. A few unsent writes is
  // just Firestore catching up and drains by itself, so wait for a real backlog
  // before saying anything.
  if (!showOffline && pending < CHIP_PENDING_THRESHOLD) {
    return null;
  }

  // "saved" is doing real work here: a bare count mid-match reads as "I have
  // lost 812 things" rather than "812 things are safe but not uploaded".
  const label = showOffline
    ? pending > 0
      ? `Offline · ${pending} saved on phone`
      : "Offline"
    : `Uploading ${pending}`;

  return (
    <View
      style={[
        styles.chip,
        { backgroundColor: showOffline ? "rgba(38,50,56,0.92)" : "rgba(150,80,0,0.92)" },
        style,
      ]}
      pointerEvents="none"
    >
      <Ionicons
        name={showOffline ? "cloud-offline" : "cloud-upload"}
        size={12}
        color="#FFFFFF"
      />
      <Text style={styles.text} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  chip: {
    position: "absolute",
    top: 6,
    right: 10,
    zIndex: 10,
    elevation: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.25)",
  },
  text: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.2,
  },
});

export default OfflineChip;
