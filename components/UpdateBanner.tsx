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
 * Floats over the bottom of the screen, above the phone's navigation bar. It is
 * kept short enough to cover the tab bar but not the scoring buttons above it,
 * so nobody restarts the app by accident while entering a ball.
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
      style={[styles.position, { bottom: insets.bottom + 4 }]}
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
              ? "Check your internet."
              : "Installing restarts the app."}
          </Text>
        </View>
        {!isDownloading && (
          <Button mode="text" onPress={() => setIsDismissed(true)}>
            Later
          </Button>
        )}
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
    paddingVertical: 8,
    paddingLeft: 16,
    paddingRight: 10,
    gap: 4,
  },
  content: {
    flex: 1,
  },
});
