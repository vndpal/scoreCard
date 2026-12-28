import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Button, Surface, Text, useTheme } from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";

interface UpdateBannerProps {
  isVisible: boolean;
  onUpdate: () => void;
  isDownloading?: boolean;
  hasFailed?: boolean;
}

/**
 * Floats over the screen, below the status bar. Android gives touches on the
 * status bar to the system, so nothing tappable can sit underneath it.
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

  if (!isVisible || isDismissed) {
    return null;
  }

  return (
    <View
      style={[styles.position, { top: insets.top + 8 }]}
      pointerEvents="box-none"
    >
      <Surface
        elevation={4}
        style={[
          styles.card,
          { backgroundColor: theme.colors.elevation.level3 },
        ]}
      >
        <View style={styles.content}>
          <Text variant="titleSmall">
            {hasFailed ? "Update didn't install" : "Update ready"}
          </Text>
          <Text
            variant="bodySmall"
            style={{ color: theme.colors.onSurfaceVariant }}
          >
            {hasFailed
              ? "Check your internet and retry."
              : "Installing restarts the app."}
          </Text>
        </View>
        <Button
          mode="text"
          onPress={() => setIsDismissed(true)}
          disabled={isDownloading}
        >
          Later
        </Button>
        <Button
          mode="contained"
          onPress={onUpdate}
          loading={isDownloading}
          disabled={isDownloading}
        >
          {isDownloading ? "Updating" : "Update"}
        </Button>
      </Surface>
    </View>
  );
};

const styles = StyleSheet.create({
  position: {
    position: "absolute",
    left: 12,
    right: 12,
    zIndex: 10,
    elevation: 10,
  },
  card: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 16,
    paddingVertical: 10,
    paddingLeft: 16,
    paddingRight: 10,
    gap: 4,
  },
  content: {
    flex: 1,
  },
});
