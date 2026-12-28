import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Button, Surface, Text, useTheme } from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";

interface UpdateBannerProps {
  isVisible: boolean;
  onUpdate: () => void;
  isDownloading?: boolean;
  hasFailed?: boolean;
}

// The card can appear right under a thumb that is entering a ball, so its
// buttons ignore taps for a moment to avoid an accidental restart.
const TAP_GUARD_MS = 800;

/**
 * Sits over the scoring buttons and blocks the screen behind it, so the scorer
 * picks Later or Update before entering anything else.
 */
export const UpdateBanner: React.FC<UpdateBannerProps> = ({
  isVisible,
  onUpdate,
  isDownloading = false,
  hasFailed = false,
}) => {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [isDismissed, setIsDismissed] = useState(false);
  const [canTap, setCanTap] = useState(false);
  const isShown = isVisible && !isDismissed;

  useEffect(() => {
    if (!isShown) {
      return;
    }
    const timer = setTimeout(() => setCanTap(true), TAP_GUARD_MS);
    return () => clearTimeout(timer);
  }, [isShown]);

  if (!isShown) {
    return null;
  }

  const handleLater = () => {
    if (canTap) {
      setIsDismissed(true);
    }
  };

  const handleUpdate = () => {
    if (canTap) {
      onUpdate();
    }
  };

  return (
    <View
      style={[styles.backdrop, { paddingBottom: insets.bottom + 12 }]}
      onStartShouldSetResponder={() => true}
      accessibilityViewIsModal
    >
      <Surface
        elevation={4}
        style={[
          styles.card,
          { backgroundColor: theme.colors.elevation.level3 },
        ]}
      >
        <Text variant="titleMedium">
          {hasFailed ? "Update didn't install" : "Update ready"}
        </Text>
        <Text
          variant="bodyMedium"
          style={{ color: theme.colors.onSurfaceVariant }}
        >
          {hasFailed
            ? "Check your internet and try again."
            : "Installing restarts the app. If you choose Later, it installs the next time you open ScoreCard."}
        </Text>
        <View style={styles.actions}>
          <Button
            mode="outlined"
            style={styles.button}
            onPress={handleLater}
            disabled={isDownloading}
          >
            Later
          </Button>
          <Button
            mode="contained"
            style={styles.button}
            onPress={handleUpdate}
            loading={isDownloading}
            disabled={isDownloading}
          >
            {isDownloading ? "Updating" : "Update"}
          </Button>
        </View>
      </Surface>
    </View>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: "flex-end",
    paddingHorizontal: 12,
    backgroundColor: "rgba(0, 0, 0, 0.4)",
    zIndex: 10,
    elevation: 10,
  },
  card: {
    borderRadius: 20,
    padding: 20,
    gap: 8,
  },
  actions: {
    flexDirection: "row",
    gap: 12,
    marginTop: 8,
  },
  button: {
    flex: 1,
  },
});
