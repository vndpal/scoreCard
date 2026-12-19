import React from "react";
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Button, Dialog, Portal, useTheme } from "react-native-paper";
import { PendingSnapshot, UNATTRIBUTED } from "@/utils/pendingWrites";

const entryWord = (count: number) => (count === 1 ? "entry" : "entries");

const whenText = (at: number) => {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "earlier";
  const time = date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  const sameDay = new Date().toDateString() === date.toDateString();
  return sameDay
    ? `since ${time}`
    : `since ${date.toLocaleDateString([], {
        day: "numeric",
        month: "short",
      })}, ${time}`;
};

type Props = {
  snapshot: PendingSnapshot | null;
  onUpload: () => void;
  onHold: () => void;
  onDiscard: () => void;
};

/**
 * Asked once at launch, when this phone is holding entries the server has never
 * seen.
 *
 * The wording carries the whole feature. A scorer who reads "unsynced data" will
 * tap whatever dismisses it fastest, and both fast answers are destructive in
 * one direction or the other — uploading can bury a second phone's version of
 * the match, discarding throws away a day of scoring. So the question is put in
 * the terms the scorer actually experienced: was this match re-entered on
 * another phone or not.
 *
 * Not dismissable by design. "Not yet" is the way out for someone who does not
 * know the answer, and unlike the other two it can be taken back.
 */
export const UnsyncedHandoverDialog: React.FC<Props> = ({
  snapshot,
  onUpload,
  onHold,
  onDiscard,
}) => {
  const theme = useTheme();

  if (!snapshot || snapshot.total === 0) {
    return null;
  }

  const matches = snapshot.groups.filter(
    (group) => group.matchId !== UNATTRIBUTED
  );

  const confirmDiscard = () => {
    const detail = matches.length
      ? matches.map((group) => `• ${group.title} — ${group.entries}`).join("\n")
      : `${snapshot.total} ${entryWord(snapshot.total)}`;

    Alert.alert(
      "Delete these entries from this phone?",
      `${detail}\n\nThis cannot be undone. Only do this if the match has ` +
        "already been re-entered on another phone. The app will restart and " +
        "download the current data from the server.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: onDiscard },
      ],
      { cancelable: true }
    );
  };

  return (
    <Portal>
      <Dialog visible dismissable={false} style={styles.dialog}>
        <Dialog.Title>Entries not yet uploaded</Dialog.Title>
        <Dialog.Content>
          <Text style={[styles.body, { color: theme.colors.onSurface }]}>
            This phone is holding {snapshot.total} {entryWord(snapshot.total)}{" "}
            that never reached the server.
          </Text>

          <View
            style={[
              styles.list,
              { borderColor: theme.colors.outlineVariant ?? "#8888" },
            ]}
          >
            <ScrollView style={styles.scroll}>
              {snapshot.groups.map((group) => (
                <View key={group.matchId} style={styles.row}>
                  <Text
                    style={[styles.rowTitle, { color: theme.colors.onSurface }]}
                    numberOfLines={1}
                  >
                    {group.title}
                  </Text>
                  <Text
                    style={[
                      styles.rowMeta,
                      { color: theme.colors.onSurfaceVariant },
                    ]}
                  >
                    {group.entries} {entryWord(group.entries)} ·{" "}
                    {whenText(group.since)}
                  </Text>
                </View>
              ))}
            </ScrollView>
          </View>

          <Text
            style={[styles.body, { color: theme.colors.onSurfaceVariant }]}
          >
            If this match was scored again on a different phone, uploading now
            will replace that version with this one.
          </Text>
        </Dialog.Content>

        <Dialog.Actions style={styles.actions}>
          <Button mode="contained" onPress={onUpload} style={styles.action}>
            Upload now
          </Button>
          <Button mode="outlined" onPress={onHold} style={styles.action}>
            Not yet — let me check the other phone
          </Button>
          <Button
            onPress={confirmDiscard}
            textColor={theme.colors.error}
            style={styles.action}
          >
            Another phone has it — delete these
          </Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
};

/**
 * Shown for the rest of the session after "Not yet".
 *
 * Without it that answer is a trap: the app looks normal, works from cache, and
 * silently uploads nothing — including anything scored afterwards. Tapping
 * brings the question back.
 */
export const UploadsPausedBanner: React.FC<{
  total: number;
  onPress: () => void;
}> = ({ total, onPress }) => {
  const theme = useTheme();

  return (
    <TouchableOpacity
      onPress={onPress}
      style={[styles.banner, { backgroundColor: theme.colors.errorContainer }]}
    >
      <Text
        style={[styles.bannerText, { color: theme.colors.onErrorContainer }]}
        numberOfLines={2}
      >
        Uploads paused · {total} {entryWord(total)} held on this phone. Tap to
        decide.
      </Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  dialog: {
    maxHeight: "85%",
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
  },
  list: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    marginVertical: 12,
  },
  scroll: {
    maxHeight: 170,
  },
  row: {
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  rowTitle: {
    fontSize: 14,
    fontWeight: "600",
  },
  rowMeta: {
    fontSize: 12,
    marginTop: 2,
  },
  actions: {
    flexDirection: "column",
    alignItems: "stretch",
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  action: {
    marginLeft: 0,
  },
  banner: {
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  bannerText: {
    fontSize: 13,
    fontWeight: "600",
  },
});

export default UnsyncedHandoverDialog;
