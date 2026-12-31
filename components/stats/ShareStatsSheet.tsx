import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { MaterialCommunityIcons as Icon } from "@expo/vector-icons";
import { WebView, WebViewMessageEvent } from "react-native-webview";
import type { Theme } from "@/components/scorecard/ScorecardTables";
import BottomSheet from "@/components/stats/BottomSheet";
import { MAKE_PICTURE, PictureType } from "@/utils/playerStatsPicture";

const TYPES: { key: PictureType; label: string }[] = [
  { key: "batting", label: "Batting" },
  { key: "bowling", label: "Bowling" },
  { key: "fielding", label: "Fielding" },
  { key: "all", label: "All" },
];

/** Longer than the page's own 10 second wait, in case it never answers. */
const GIVE_UP_MS = 30000;

type Props = {
  /** The tab on screen, picked to start with. */
  initial: PictureType;
  htmlFor: (type: PictureType) => string;
  /** Opens the phone's share menu. */
  onPicture: (base64: string) => Promise<void>;
  onClose: () => void;
  c: Theme;
};

const ShareStatsSheet = ({
  visible,
  ...props
}: Props & { visible: boolean }) => (
  <BottomSheet
    visible={visible}
    title="Share stats"
    onClose={props.onClose}
    c={props.c}
  >
    <Content {...props} />
  </BottomSheet>
);

const Content = ({ initial, htmlFor, onPicture, c }: Props) => {
  const { height } = useWindowDimensions();
  const [type, setType] = useState<PictureType>(initial);
  const [isMaking, setIsMaking] = useState(false);
  const page = useRef<WebView>(null);
  // The table can't change while the sheet covers it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const source = useMemo(() => ({ html: htmlFor(type) }), [type]);

  const failed = () => {
    setIsMaking(false);
    Alert.alert(
      "Couldn't make the picture",
      "Check your internet connection and try again.",
    );
  };

  useEffect(() => {
    if (!isMaking) return;
    const timer = setTimeout(failed, GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [isMaking]);

  const make = () => {
    setIsMaking(true);
    page.current?.injectJavaScript(MAKE_PICTURE);
  };

  const onMessage = async ({ nativeEvent }: WebViewMessageEvent) => {
    const [header, base64] = nativeEvent.data.split(",");
    if (!header.startsWith("data:image/png") || !base64) return failed();
    await onPicture(base64);
    setIsMaking(false);
  };

  return (
    <View style={styles.content}>
      <View style={[styles.types, { backgroundColor: c.btn }]}>
        {TYPES.map(({ key, label }) => {
          const active = key === type;
          return (
            <Pressable
              key={key}
              disabled={isMaking}
              onPress={() => setType(key)}
              style={[styles.type, active && { backgroundColor: c.surface }]}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
            >
              <Text
                style={[styles.typeText, { color: active ? c.accent : c.inkSoft }]}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View
        style={[
          styles.preview,
          {
            height: Math.min(380, height * 0.44),
            borderColor: c.rule,
            backgroundColor: c.surface,
          },
        ]}
      >
        <WebView
          ref={page}
          source={source}
          style={{ backgroundColor: c.surface }}
          onMessage={onMessage}
          javaScriptEnabled
          originWhitelist={["*"]}
          nestedScrollEnabled
          setDisplayZoomControls={false}
          showsHorizontalScrollIndicator={false}
        />
      </View>

      <Pressable
        onPress={make}
        disabled={isMaking}
        android_ripple={{ color: "rgba(255,255,255,0.2)" }}
        style={[styles.button, { backgroundColor: c.accentFill }]}
        accessibilityRole="button"
        accessibilityState={{ busy: isMaking }}
      >
        {isMaking ? (
          <ActivityIndicator color="#ffffff" />
        ) : (
          <Icon name="share-variant" size={20} color="#ffffff" />
        )}
        <Text style={styles.buttonText}>
          {isMaking ? "Making the picture" : "Share picture"}
        </Text>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, gap: 14 },
  types: { flexDirection: "row", borderRadius: 12, padding: 4 },
  type: {
    flex: 1,
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
  },
  typeText: { fontSize: 14, fontWeight: "700" },
  preview: { borderRadius: 14, borderWidth: 1, overflow: "hidden" },
  button: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    borderRadius: 14,
    overflow: "hidden",
  },
  buttonText: { color: "#ffffff", fontSize: 16, fontWeight: "700" },
});

export default ShareStatsSheet;
