import {
  DarkTheme,
  DefaultTheme,
  ThemeProvider,
} from "@react-navigation/native";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect, useRef, useState } from "react";
import "react-native-reanimated";
import { AppContextProvider } from "@/context/AppContext";
import { settings } from "@/types/settings";
import { useColorScheme } from "@/hooks/useColorScheme";
import { MD3DarkTheme, MD3LightTheme, PaperProvider } from "react-native-paper";
import { useMaterial3Theme } from "@pchmn/expo-material3-theme";
import { useSettings } from "@/hooks/useSettings";
import { Club } from "@/firebase/models/Club";
import { Match } from "@/firebase/models/Match";
import { STORAGE_ITEMS } from "@/constants/StorageItems";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getItem } from "@/utils/asyncStorage";
import { Tournament } from "@/firebase/models/Tournament";
import { View, Image, ActivityIndicator, Button, Alert } from "react-native";
import { getCrashlytics, log } from "@react-native-firebase/crashlytics";
import { useUpdateCheck } from "@/hooks/useUpdateCheck";
import { UpdateBanner } from "@/components/UpdateBanner";
import { CelebrationProvider } from "@/context/CelebrationContext";
import CelebrationOverlay from "@/components/celebrations/CelebrationOverlay";
import {
  isWarmedRecently,
  warmOfflineCache,
} from "@/utils/warmOfflineCache";
import {
  PENDING_WARNING_THRESHOLD,
  subscribeToSyncState,
} from "@/firebase/services/firestore";
import {
  checkForUnsyncedHandover,
  discardUnsyncedWrites,
  holdUnsyncedWrites,
  uploadUnsyncedWrites,
} from "@/utils/handoverOnLaunch";
import { PendingSnapshot } from "@/utils/pendingWrites";
import {
  UnsyncedHandoverDialog,
  UploadsPausedBanner,
} from "@/components/UnsyncedHandoverDialog";
// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const [loaded] = useFonts({
    SpaceMono: require("../assets/fonts/SpaceMono-Regular.ttf"),
  });

  const { theme } = useMaterial3Theme();
  const { settings } = useSettings();
  const { isUpdateAvailable, isDownloading, downloadAndRestart } =
    useUpdateCheck();

  const [customTheme, setTheme] = useState(
    colorScheme === "dark" ? DarkTheme : DefaultTheme,
  );
  const [currentTheme, setCurrentTheme] = useState<"dark" | "light">(
    colorScheme === "dark" ? "dark" : "light",
  );
  const [currentSettings, setCurrentSettings] = useState<settings>(settings);

  const [club, setClub] = useState<Club>({
    id: "",
    name: "",
  });
  const [isAppInitialized, setIsAppInitialized] = useState(false);

  const [currentTournament, setCurrentTournament] = useState<string>("");

  // Decides the landing screen: when a match is already live at cold start the
  // app opens the read-only viewer instead of the scoring screen. Always the id
  // of a match in the *current* club — `updateClub` re-resolves it whenever the
  // club changes. `entryMode` is the one-way escape hatch out of the viewer and
  // it resets on the next launch, or on a club change.
  const [liveMatchIdOnLaunch, setLiveMatchIdOnLaunch] = useState<string | null>(
    null,
  );
  const [entryMode, setEntryMode] = useState(false);

  // Entries this phone wrote that the server has never seen. Launch stops here
  // until the scorer answers, because once Firestore reconnects the queue is
  // gone: there is no API to recall a mutation, and the writes it replays would
  // land on top of whatever a second phone recorded for the same match.
  const [pendingSnapshot, setPendingSnapshot] = useState<PendingSnapshot | null>(
    null,
  );
  const [handoverVisible, setHandoverVisible] = useState(false);
  const releaseLaunch = useRef<(() => void) | null>(null);

  const finishHandover = () => {
    setHandoverVisible(false);
    releaseLaunch.current?.();
    releaseLaunch.current = null;
  };

  const handleUploadPending = async () => {
    await uploadUnsyncedWrites();
    setPendingSnapshot(null);
    finishHandover();
  };

  const handleHoldPending = () => {
    holdUnsyncedWrites();
    // The snapshot stays put: it is what the paused banner reports, and what the
    // dialog shows again if the scorer taps it.
    finishHandover();
  };

  const handleDiscardPending = async () => {
    // Restarts the app on success, so reaching the next line means it failed and
    // said so. Uploads stay held either way — nothing has been sent.
    await discardUnsyncedWrites();
    finishHandover();
  };

  // A day of scoring queues thousands of writes. If the backlog gets large the
  // device is heading for the cache limit, where Firestore starts refusing
  // writes — warn once per session rather than letting that happen silently.
  useEffect(() => {
    let warnedThisSession = false;
    return subscribeToSyncState((state) => {
      if (!state.warned || warnedThisSession) return;
      warnedThisSession = true;
      Alert.alert(
        "A lot of data is waiting to sync",
        `More than ${PENDING_WARNING_THRESHOLD} entries are still only on this ` +
          "phone. Please connect to the internet soon, and keep the app open " +
          "until they finish uploading."
      );
    });
  }, []);

  useEffect(() => {
    if (loaded) {
      SplashScreen.hideAsync();

      // Log app mount to Crashlytics
      try {
        log(getCrashlytics(), "App mounted.");
      } catch (error) {
        console.error("Failed to log to Crashlytics:", error);
      }

      setCurrentSettings(settings);

      // Keeps the local cache close to the server so the app still works the
      // moment the phone goes into airplane mode. Deliberately not awaited:
      // nothing renders until isAppInitialized flips, so blocking on this would
      // hold the app on the splash logo whenever the connection is poor.
      const refreshOfflineCache = async () => {
        try {
          const club = await AsyncStorage.getItem(STORAGE_ITEMS.USER_CLUB);
          if (!club) return;
          const clubId = JSON.parse(club)?.id;
          if (!clubId) return;
          // Throttled: this costs one read per cached document, and the manual
          // "Prepare for offline" button in Settings is there for the moment it
          // actually matters.
          if (await isWarmedRecently()) return;
          await warmOfflineCache(clubId);
        } catch (error) {
          console.warn("Background cache warm-up skipped:", error);
        }
      };

      const initializeApp = async () => {
        try {
          // Before anything else touches Firestore. Every launch starts with the
          // network held (see firebase/index.ts); this either lifts it straight
          // away or waits here, on the splash screen, until the scorer has
          // decided what to do with the backlog. Nothing can be uploaded, and no
          // screen can be reached to add to it, while that question is open.
          const carried = await checkForUnsyncedHandover();
          if (carried) {
            setPendingSnapshot(carried);
            setHandoverVisible(true);
            await new Promise<void>((resolve) => {
              releaseLaunch.current = resolve;
            });
          }

          // Get saved theme
          const savedTheme = await AsyncStorage.getItem(STORAGE_ITEMS.THEME);
          if (savedTheme) {
            const theme = savedTheme as "dark" | "light";
            setCurrentTheme(theme);
            setTheme(theme === "dark" ? DarkTheme : DefaultTheme);
          }

          // Get saved club
          const club = await AsyncStorage.getItem(STORAGE_ITEMS.USER_CLUB);
          if (club) {
            const parsedClub = JSON.parse(club);
            setClub(parsedClub);

            // Run alongside the tournament lookup so launch costs the same one
            // round trip it did before. `getLatestMatch` swallows its own
            // errors, but guard anyway — a failure here must never block
            // startup, it just means landing on the scoring screen as usual.
            const [currentTournament, isNewMatch, latestMatch] =
              await Promise.all([
                Tournament.getByStatus("ongoing", parsedClub.id),
                // Must go through the parsing helper: the flag is written with
                // JSON.stringify, so a raw read yields the string "false" —
                // truthy, and the gate would never fire.
                getItem(STORAGE_ITEMS.IS_NEW_MATCH),
                Match.getLatestMatch(parsedClub.id).catch((error) => {
                  console.error("Error detecting live match on launch:", error);
                  return null;
                }),
              ]);

            // Length-checked: an empty array is truthy, and reading [0].id on
            // it threw out of the whole try block — which left currentTournament
            // empty *and* skipped the live-match landing below.
            if (currentTournament && currentTournament.length > 0) {
              setCurrentTournament(currentTournament[0].id);
            }

            // A live match means this launch lands on the read-only viewer.
            // Skipped while IS_NEW_MATCH is set — that flag marks a create/toss
            // flow in progress, which owns navigation until the scoring screen
            // clears it.
            if (
              !isNewMatch &&
              latestMatch?.status === "live" &&
              latestMatch.matchId
            ) {
              setLiveMatchIdOnLaunch(latestMatch.matchId);
            }
          }
        } catch (error) {
          console.error("Error initializing app:", error);
        } finally {
          setIsAppInitialized(true);
          void refreshOfflineCache();
        }
      };

      initializeApp();
    }
  }, [loaded]);

  if (!loaded) {
    return null;
  }

  const toggleTheme = () => {
    setTheme((prevTheme) => {
      const newTheme = prevTheme === DarkTheme ? DefaultTheme : DarkTheme;
      const newThemeType = newTheme === DarkTheme ? "dark" : "light";
      setCurrentTheme(newThemeType);
      // Save theme preference
      AsyncStorage.setItem(STORAGE_ITEMS.THEME, newThemeType);
      return newTheme;
    });
  };

  const updateSettings = (settings: settings) => {
    setCurrentSettings(settings);
  };

  // Everything launch worked out is scoped to the club that was selected at the
  // time, so joining or switching clubs has to re-scope it. Without this the
  // Scorecard tab keeps showing the live viewer for a match in the club the user
  // just left — the new club has no business seeing it.
  const updateClub = async (nextClub: Club) => {
    const isSameClub = !!nextClub?.id && nextClub.id === club.id;
    setClub(nextClub);
    if (isSameClub) return;

    setEntryMode(false);
    setLiveMatchIdOnLaunch(null);
    if (!nextClub?.id) return;

    // Re-resolved rather than only cleared, so joining a club that is already
    // mid-match lands on the viewer exactly as a cold start would. Awaited by
    // the caller before it navigates back into the tabs, so the Scorecard tab
    // mounts once, on the right screen.
    const latestMatch = await Match.getLatestMatch(nextClub.id).catch(
      (error) => {
        console.error("Error detecting live match after club change:", error);
        return null;
      },
    );
    if (latestMatch?.status === "live" && latestMatch.matchId) {
      setLiveMatchIdOnLaunch(latestMatch.matchId);
    }
  };

  const updateCurrentTournament = (tournament: string) => {
    setCurrentTournament(tournament);
  };

  const handleUpdatePress = async () => {
    await downloadAndRestart();
  };

  const paperTheme =
    currentTheme === "dark"
      ? { ...MD3DarkTheme, colors: theme.dark }
      : { ...MD3LightTheme, colors: theme.light };

  return (
    <ThemeProvider value={customTheme}>
      <PaperProvider theme={paperTheme}>
        <AppContextProvider
          toggleTheme={toggleTheme}
          currentTheme={currentTheme}
          currentSettings={currentSettings}
          applySettingsChanges={updateSettings}
          club={club}
          updateClub={updateClub}
          currentTournament={currentTournament}
          updateCurrentTournament={updateCurrentTournament}
          liveMatchIdOnLaunch={liveMatchIdOnLaunch}
          entryMode={entryMode}
          setEntryMode={setEntryMode}
        >
          <CelebrationProvider>
          <View style={{ flex: 1 }}>
            <UpdateBanner
              isVisible={isUpdateAvailable}
              onUpdate={handleUpdatePress}
              isDownloading={isDownloading}
            />
            {pendingSnapshot && !handoverVisible && (
              <UploadsPausedBanner
                total={pendingSnapshot.total}
                onPress={() => setHandoverVisible(true)}
              />
            )}
            {isAppInitialized ? (
              <Stack>
                <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                <Stack.Screen name="+not-found" />
                <Stack.Screen
                  name="createMatch"
                  options={{
                    headerTitle: "Create match",
                    animation: "slide_from_right",
                  }}
                />
                <Stack.Screen
                  name="toss"
                  options={{
                    headerTitle: "Toss",
                    animation: "slide_from_right",
                  }}
                />
                <Stack.Screen
                  name="createTeam"
                  options={{
                    headerTitle: "Create new team",
                    animation: "slide_from_right",
                  }}
                />
                <Stack.Screen
                  name="editTeam"
                  options={{
                    headerTitle: "Edit team",
                    animation: "slide_from_right",
                  }}
                />
                <Stack.Screen
                  name="teamLineup"
                  options={{
                    headerShown: false,
                    animation: "slide_from_right",
                  }}
                />
                <Stack.Screen
                  name="matchSettings"
                  options={{
                    headerTitle: "Match settings",
                    animation: "slide_from_right",
                  }}
                />
                <Stack.Screen
                  name="players"
                  options={{
                    headerTitle: "Players",
                    animation: "slide_from_right",
                  }}
                />
                <Stack.Screen
                  name="createPlayer"
                  options={{
                    headerTitle: "Add new player",
                    animation: "slide_from_right",
                  }}
                />
                <Stack.Screen
                  name="player/[id]"
                  options={{
                    headerTitle: "Player profile",
                    animation: "slide_from_right",
                  }}
                />
                <Stack.Screen
                  name="matchSummary"
                  options={{
                    headerTitle: "Match summary",
                    animation: "slide_from_right",
                  }}
                />
                <Stack.Screen
                  name="liveScore"
                  options={{ headerShown: false }}
                />
                <Stack.Screen
                  name="editMatch"
                  options={{
                    headerTitle: "Edit match",
                    animation: "slide_from_right",
                  }}
                />
                <Stack.Screen
                  name="playerRecords"
                  options={{
                    headerTitle: "Player stats",
                    animation: "slide_from_right",
                  }}
                />
                <Stack.Screen
                  name="settings"
                  options={{
                    headerTitle: "Settings",
                    animation: "slide_from_right",
                  }}
                />
                <Stack.Screen
                  name="club"
                  options={{
                    headerShown: false,
                    animation: "flip",
                  }}
                />
                <Stack.Screen
                  name="tournaments"
                  options={{
                    headerTitle: "Tournaments",
                    animation: "slide_from_right",
                  }}
                />
                <Stack.Screen
                  name="teams"
                  options={{
                    headerTitle: "Teams",
                    animation: "slide_from_right",
                  }}
                />
              </Stack>
            ) : (
              <View
                style={{
                  flex: 1,
                  justifyContent: "center",
                  alignItems: "center",
                }}
              >
                <Image
                  source={require("../assets/images/logo.png")}
                  style={{ width: 350, height: 350, resizeMode: "contain" }}
                />
              </View>
            )}
            {/* Temporary Crash Button for Testing */}
            {/* <Button title="Crash" onPress={() => crashlytics().crash()} /> */}
            <CelebrationOverlay />
            {handoverVisible && (
              <UnsyncedHandoverDialog
                snapshot={pendingSnapshot}
                onUpload={handleUploadPending}
                onHold={handleHoldPending}
                onDiscard={handleDiscardPending}
              />
            )}
          </View>
          </CelebrationProvider>
        </AppContextProvider>
      </PaperProvider>
    </ThemeProvider>
  );
}
