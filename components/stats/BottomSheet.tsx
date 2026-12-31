import React, { useEffect, useRef } from "react";
import {
  Animated,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { MaterialCommunityIcons as Icon } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Theme } from "@/components/scorecard/ScorecardTables";

type Props = {
  visible: boolean;
  title: string;
  onClose: () => void;
  c: Theme;
  children: React.ReactNode;
};

/** A panel that slides up from the bottom over a dimmed screen. */
const BottomSheet = (props: Props) => (
  <Modal
    visible={props.visible}
    transparent
    statusBarTranslucent
    navigationBarTranslucent
    animationType="fade"
    onRequestClose={props.onClose}
  >
    <Panel {...props} />
  </Modal>
);

const Panel = ({ title, onClose, c, children }: Props) => {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const slide = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.spring(slide, {
      toValue: 1,
      speed: 18,
      bounciness: 4,
      useNativeDriver: true,
    }).start();
  }, [slide]);

  return (
    <View style={styles.root}>
      <Pressable
        style={[StyleSheet.absoluteFill, styles.backdrop]}
        onPress={onClose}
        accessibilityLabel="Close"
      />
      <Animated.View
        style={[
          styles.panel,
          {
            backgroundColor: c.surface,
            maxHeight: height * 0.88,
            // The extra room below hides the gap when the spring overshoots.
            paddingBottom: insets.bottom + 16 + OVERSHOOT,
            marginBottom: -OVERSHOOT,
            transform: [
              {
                translateY: slide.interpolate({
                  inputRange: [0, 1],
                  outputRange: [320, 0],
                }),
              },
            ],
          },
        ]}
      >
        <View style={[styles.handle, { backgroundColor: c.rule }]} />
        <View style={styles.titleRow}>
          <Text style={[styles.title, { color: c.ink }]}>{title}</Text>
          <Pressable
            onPress={onClose}
            hitSlop={10}
            style={[styles.close, { backgroundColor: c.btn }]}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <Icon name="close" size={18} color={c.ink} />
          </Pressable>
        </View>
        {children}
      </Animated.View>
    </View>
  );
};

const OVERSHOOT = 40;

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  backdrop: { backgroundColor: "rgba(0,0,0,0.55)" },
  panel: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 10,
  },
  handle: { alignSelf: "center", width: 40, height: 4, borderRadius: 2 },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 12,
  },
  title: { fontSize: 20, fontWeight: "800" },
  close: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
});

export default BottomSheet;
