import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  BackHandler,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import { Icon } from "react-native-elements";
import { Text } from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppContext } from "@/context/AppContext";

interface UpdateBannerProps {
  isVisible: boolean;
  onUpdate: () => void;
  isDownloading?: boolean;
  hasFailed?: boolean;
}

const ACCENT = "#2F6BEA";

// The sheet can appear right under a thumb that is entering a ball, so its
// buttons ignore taps for a moment to avoid an accidental restart.
const TAP_GUARD_MS = 800;

/**
 * Bottom sheet over the scoring buttons, styled like WicketModal. It blocks the
 * screen behind it, so the scorer picks Later or Update before entering
 * anything else.
 *
 * It is a plain overlay and not a Modal because Update reloads the app while
 * the sheet is open. The dimmed layer must not have an elevation: Android would
 * draw that layer's shadow through it as a darker box.
 */
export const UpdateBanner: React.FC<UpdateBannerProps> = ({
  isVisible,
  onUpdate,
  isDownloading = false,
  hasFailed = false,
}) => {
  const { currentTheme } = useAppContext();
  const themeStyles = currentTheme === "dark" ? darkStyles : lightStyles;
  const insets = useSafeAreaInsets();
  const [isDismissed, setIsDismissed] = useState(false);
  const canTap = useRef(false);
  const progress = useRef(new Animated.Value(0)).current;
  const isShown = isVisible && !isDismissed;

  useEffect(() => {
    if (!isShown) {
      return;
    }
    Animated.timing(progress, {
      toValue: 1,
      duration: 220,
      useNativeDriver: true,
    }).start();
    const timer = setTimeout(() => {
      canTap.current = true;
    }, TAP_GUARD_MS);
    return () => clearTimeout(timer);
  }, [isShown, progress]);

  // Android's back button means Later, instead of moving the screen behind.
  useEffect(() => {
    if (!isShown) {
      return;
    }
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (!isDownloading) {
          setIsDismissed(true);
        }
        return true;
      },
    );
    return () => subscription.remove();
  }, [isShown, isDownloading]);

  if (!isShown) {
    return null;
  }

  const handleLater = () => {
    if (canTap.current) {
      setIsDismissed(true);
    }
  };

  const handleUpdate = () => {
    if (canTap.current) {
      onUpdate();
    }
  };

  return (
    <Animated.View
      style={[styles.overlay, { opacity: progress }]}
      onStartShouldSetResponder={() => true}
      accessibilityViewIsModal
    >
      <Animated.View
        style={[
          styles.container,
          themeStyles.container,
          { paddingBottom: insets.bottom + 16 },
          {
            transform: [
              {
                translateY: progress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [80, 0],
                }),
              },
            ],
          },
        ]}
      >
        <View style={styles.headerRow}>
          <View style={styles.badge}>
            <Icon
              name={hasFailed ? "alert-circle" : "download"}
              type="feather"
              size={22}
              color="#FFFFFF"
            />
          </View>
          <View style={styles.headerContent}>
            <Text style={[styles.headerText, themeStyles.headerText]}>
              {hasFailed ? "Update didn't install" : "Update available"}
            </Text>
            <Text style={[styles.message, themeStyles.message]}>
              {hasFailed
                ? "Check your internet and try again."
                : "The app will restart to install it."}
            </Text>
          </View>
        </View>
        <View style={styles.actions}>
          <TouchableOpacity
            style={[
              styles.button,
              styles.laterButton,
              themeStyles.laterButton,
              isDownloading && styles.buttonDisabled,
            ]}
            onPress={handleLater}
            disabled={isDownloading}
            accessibilityRole="button"
          >
            <Text style={[styles.buttonText, themeStyles.laterText]}>
              Later
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.button, styles.updateButton]}
            onPress={handleUpdate}
            disabled={isDownloading}
            accessibilityRole="button"
          >
            {isDownloading && (
              <ActivityIndicator size="small" color="#FFFFFF" />
            )}
            <Text style={[styles.buttonText, styles.updateText]}>
              {isDownloading
                ? "Updating..."
                : hasFailed
                  ? "Try again"
                  : "Update now"}
            </Text>
          </TouchableOpacity>
        </View>
      </Animated.View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: "flex-end",
    backgroundColor: "rgba(20, 24, 30, 0.52)",
    // Above CelebrationOverlay.
    zIndex: 1001,
  },
  container: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 20,
    paddingTop: 24,
    gap: 24,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  badge: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: ACCENT,
    alignItems: "center",
    justifyContent: "center",
  },
  headerContent: {
    flex: 1,
    gap: 2,
  },
  headerText: {
    fontSize: 20,
    fontWeight: "800",
    letterSpacing: 0,
  },
  message: {
    fontSize: 15,
    lineHeight: 21,
    letterSpacing: 0,
  },
  actions: {
    flexDirection: "row",
    gap: 10,
  },
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minHeight: 52,
    borderRadius: 14,
    paddingHorizontal: 12,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  buttonText: {
    fontSize: 16,
    fontWeight: "800",
    letterSpacing: 0,
  },
  laterButton: {
    flex: 1,
    borderWidth: 1.5,
  },
  updateButton: {
    flex: 1.4,
    backgroundColor: ACCENT,
  },
  updateText: {
    color: "#FFFFFF",
  },
});

const lightStyles = StyleSheet.create({
  container: { backgroundColor: "#FFFFFF" },
  headerText: { color: "#151A21" },
  message: { color: "#4A5666" },
  laterButton: { backgroundColor: "#FFFFFF", borderColor: "#E1E5EC" },
  laterText: { color: "#4A5666" },
});

const darkStyles = StyleSheet.create({
  container: { backgroundColor: "#0F172A" },
  headerText: { color: "#F8FAFC" },
  message: { color: "#94A3B8" },
  laterButton: { backgroundColor: "#1E293B", borderColor: "#334155" },
  laterText: { color: "#CBD5E1" },
});
