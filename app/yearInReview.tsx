// Year in Review: the website's story pages inside a WebView, so every change
// on the website shows up here without an app update.
// Route params: p = a player id, "club" for the club's season, or none for the name list.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, BackHandler, Linking, Share, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { useLocalSearchParams, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useAppContext } from "@/context/AppContext";
import { getYearInReviewLink, STATS_SITE } from "@/utils/statsApi";

// Messages the website page sends (see lib/appBridge.ts on the website).
type PageMessage =
  | { type: "ready" }
  | { type: "openAi"; question: string }
  | { type: "share"; title: string; url: string }
  | { type: "shareImage"; name: string; data: string } // a PNG, base64
  | { type: "storyOpened"; id: string }
  | { type: "storyClosed" };

const DARK = "#15130F";
const CREAM = "#EFE9DD";
const GOLD = "#E9B949";

// Opens the phone's share options with a picture of one slide.
async function sharePicture(name: string, data: string) {
  try {
    const path = `${FileSystem.cacheDirectory}${name.replace(/[^\p{L}\p{N}.-]/gu, "") || "slide.png"}`;
    await FileSystem.writeAsStringAsync(path, data, { encoding: "base64" });
    await Sharing.shareAsync(path, { mimeType: "image/png", UTI: "public.png", dialogTitle: "Share this slide" });
  } catch (e) {
    console.error("Year in Review picture share error", e);
    Alert.alert("Could not share", "The picture could not be shared. Please try again.");
  }
}

export default function YearInReviewScreen() {
  const { club } = useAppContext();
  const { p } = useLocalSearchParams<{ p?: string }>();
  const router = useRouter();
  const webRef = useRef<WebView>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [canGoBack, setCanGoBack] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError("");
    setUrl(null);
    if (!club?.name) {
      setError("Pick your club first.");
      return;
    }
    getYearInReviewLink(club.name, typeof p === "string" ? p : undefined)
      .then((link) => !cancelled && setUrl(link.url))
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : "Could not open the Year in Review."));
    return () => {
      cancelled = true;
    };
  }, [club?.name, p, attempt]);

  // Android Back: close an open story first (the page adds a history step for it).
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (canGoBack) {
        webRef.current?.goBack();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [canGoBack]);

  const onMessage = useCallback(
    (e: WebViewMessageEvent) => {
      let msg: PageMessage;
      try {
        msg = JSON.parse(e.nativeEvent.data);
      } catch {
        return;
      }
      if (msg.type === "openAi") {
        router.push({ pathname: "/scorecardAi", params: { q: msg.question } } as any);
      } else if (msg.type === "share") {
        Share.share({ message: `${msg.title}\n${msg.url}` });
      } else if (msg.type === "shareImage") {
        sharePicture(msg.name, msg.data);
      }
    },
    [router],
  );

  if (error || !url) {
    return (
      <SafeAreaView style={styles.centre}>
        <StatusBar style="light" />
        {error ? (
          <>
            <Text style={styles.errorText}>{error}</Text>
            <TouchableOpacity style={styles.button} onPress={() => setAttempt((n) => n + 1)}>
              <Text style={styles.buttonText}>Try again</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => router.back()}>
              <Text style={styles.link}>Go back</Text>
            </TouchableOpacity>
          </>
        ) : (
          <ActivityIndicator color={GOLD} size="large" />
        )}
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.full}>
      <StatusBar style="light" />
      <WebView
        ref={webRef}
        source={{ uri: url }}
        style={styles.full}
        onMessage={onMessage}
        // Tells the page this version can share pictures ("shareImage"). The page
        // hides its Share button on slides in versions without this.
        applicationNameForUserAgent="ScoreCardApp/2"
        // Only the stats site opens inside the app (it is the only page whose
        // messages the app should trust). Any other link opens in the browser.
        originWhitelist={["https://*"]}
        setSupportMultipleWindows={false}
        onShouldStartLoadWithRequest={(req) => {
          if (req.url === "about:blank" || req.url.startsWith(`${STATS_SITE}/`)) return true;
          Linking.openURL(req.url).catch(() => {});
          return false;
        }}
        onNavigationStateChange={(s) => setCanGoBack(s.canGoBack)}
        startInLoadingState
        renderLoading={() => (
          <View style={[StyleSheet.absoluteFill, styles.centre]}>
            <ActivityIndicator color={GOLD} size="large" />
          </View>
        )}
        onError={() => setError("Could not load the Year in Review. Check your internet.")}
        javaScriptEnabled
        domStorageEnabled
        bounces={false}
        overScrollMode="never"
        setBuiltInZoomControls={false}
        allowsBackForwardNavigationGestures
        pullToRefreshEnabled={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  full: { flex: 1, backgroundColor: DARK },
  centre: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: DARK, padding: 24, gap: 16 },
  errorText: { color: CREAM, fontSize: 16, textAlign: "center" },
  button: { backgroundColor: GOLD, paddingHorizontal: 24, paddingVertical: 12, borderRadius: 8 },
  buttonText: { color: DARK, fontWeight: "700", fontSize: 15 },
  link: { color: CREAM, opacity: 0.7, fontSize: 14, marginTop: 4 },
});
