import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  Switch,
  TouchableOpacity,
  ScrollView,
  Alert,
} from "react-native";
import { useAppContext } from "@/context/AppContext";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import TimePicker from "@/components/ui/timePicker";
import { updateSettings } from "@/utils/updateSettings";
import { getItem } from "@/utils/asyncStorage";
import { STORAGE_ITEMS } from "@/constants/StorageItems";
import { firestoreService } from "@/firebase/services/firestore";
import Loader from "../Loader";
import { waitForPendingWrites } from "@react-native-firebase/firestore";
import db from "@/firebase";
import {
  subscribeToSyncState,
  SyncState,
} from "@/firebase/services/firestore";
import {
  getReadiness,
  OfflineReadiness,
  totalCached,
  warmOfflineCache,
} from "@/utils/warmOfflineCache";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
const Settings = () => {
  const {
    currentTheme,
    toggleTheme,
    currentSettings,
    applySettingsChanges,
    club,
  } = useAppContext();
  const themeStyles = currentTheme === "dark" ? darkStyles : lightStyles;
  const insets = useSafeAreaInsets();

  const [showTimePicker, setShowTimePicker] = useState(false);
  const [notifications, setNotifications] = useState(false);
  const [showMatchTimer, setShowMatchTimer] = useState(false);
  const [matchTime, setMatchTime] = useState({
    hours: 0,
    minutes: 0,
    seconds: 30,
  });
  const [autoUpdate, setAutoUpdate] = useState(false);
  const [showLoader, setShowLoader] = useState(false);
  const [warmResult, setWarmResult] = useState<OfflineReadiness | null>(null);
  const [warming, setWarming] = useState(false);
  const [syncState, setSyncState] = useState<SyncState>({
    pending: 0,
    failed: 0,
    warned: false,
  });
  const [syncing, setSyncing] = useState(false);
  const [celebrations, setCelebrations] = useState(true);

  useEffect(() => {
    const fetchSettings = async () => {
      setNotifications(currentSettings.notifications);
      setShowMatchTimer(currentSettings.showMatchTimer);
      setAutoUpdate(currentSettings.autoUpdate);
      setMatchTime({
        hours: currentSettings?.matchTime?.hours || 0,
        minutes: currentSettings?.matchTime?.minutes || 0,
        seconds: currentSettings?.matchTime?.seconds || 0,
      });
      setCelebrations(currentSettings.celebrations);
    };
    fetchSettings();
  }, []);

  const handleClearDatabase = async () => {
    Alert.alert(
      "Clear Database",
      "Are you sure you want to clear the database?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clear",
          style: "destructive",
          onPress: clearDatabase,
        },
      ]
    );
  };

  const clearDatabase = async () => {
    setShowLoader(true);
    await firestoreService.clearDatabase();
    await AsyncStorage.clear();
    setShowLoader(false);
  };

  const handleClearClub = async () => {
    Alert.alert("Delete Club", "Are you sure you want to delete the club?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: clearClub,
      },
    ]);
  };

  const clearClub = async () => {
    setShowLoader(true);
    await firestoreService.deleteEntireClub(club.id);
    await AsyncStorage.clear();
    setShowLoader(false);
  };

  const handleClearCache = async () => {
    setShowLoader(true);
    await AsyncStorage.clear();
    setShowLoader(false);
  };

  useEffect(() => {
    getReadiness().then(setWarmResult);
    return subscribeToSyncState(setSyncState);
  }, []);

  const handlePrepareOffline = async () => {
    setWarming(true);
    try {
      const result = await warmOfflineCache(club.id);
      setWarmResult(result);
      const verified = result.state === "verified";
      Alert.alert(
        verified ? "Ready for offline" : "Not fully ready",
        verified
          ? `${totalCached(result)} records saved to this phone. You can now ` +
              "turn on airplane mode and keep scoring."
          : result.playersWithoutStats > 0
          ? `${result.playersWithoutStats} player(s) have no saved records, so ` +
              "their statistics may not update. Connect to the internet and try " +
              "again."
          : "Some data could not be downloaded. Connect to the internet and try " +
              "again before going offline."
      );
    } finally {
      setWarming(false);
    }
  };

  /**
   * Firestore only uploads while the app is open, so the useful thing here is to
   * hold the screen until the backlog clears rather than to trigger anything.
   */
  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      const done = await Promise.race([
        waitForPendingWrites(db).then(() => true),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 30000)),
      ]).catch(() => false);
      Alert.alert(
        done ? "All data synced" : "Still uploading",
        done
          ? "Everything on this phone has reached the server."
          : "The upload has not finished — most likely there is no connection. " +
              "Your data is safe on this phone; keep the app open once you are " +
              "back online."
      );
    } finally {
      setSyncing(false);
    }
  };

  const offlineStatusText = () => {
    if (warming) return "Preparing…";
    if (!warmResult || warmResult.state === "cold") {
      return "Not ready — tap to prepare";
    }
    const when = new Date(warmResult.at).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
    if (warmResult.state === "partial") {
      return `Incomplete · ${totalCached(warmResult)} records · ${when}`;
    }
    return `Ready · ${totalCached(warmResult)} records · saved ${when}`;
  };

  const syncStatusText = () => {
    if (syncState.failed > 0) {
      return `${syncState.failed} entries failed to upload`;
    }
    if (syncState.pending > 0) {
      return `${syncState.pending} entries not yet uploaded`;
    }
    return "All data synced";
  };

  const handleSettingChange = async (key: string, value: any) => {
    try {
      await updateSettings({ [key]: value });
      applySettingsChanges({ ...currentSettings, [key]: value });
      // Update local state
      switch (key) {
        case "darkMode":
          toggleTheme();
          break;
        case "notifications":
          setNotifications(value);
          break;
        case "showMatchTimer":
          setShowMatchTimer(value);
          break;
        case "autoUpdate":
          setAutoUpdate(value);
          break;
        case "celebrations":
          setCelebrations(value);
          break;
        case "clearCache":
          handleClearCache();
          break;
        case "clearDatabase":
          handleClearDatabase();
          break;
        case "clearClub":
          handleClearClub();
          break;
        case "matchTime":
          setMatchTime({
            hours: value.hours,
            minutes: value.minutes,
            seconds: value.seconds,
          });
          break;
      }
    } catch (error) {
      console.error("Error updating setting:", error);
      // Optionally, show an error message to the user
    }
  };

  const SettingItem = ({
    title,
    icon,
    value,
    onValueChange,
    type = "switch",
    settingKey,
    buttonStyle,
  }: {
    title: string;
    icon: string;
    value: boolean;
    onValueChange: (value: boolean) => void;
    type?: "switch" | "button";
    settingKey: string;
    buttonStyle?: ViewStyle;
  }) => (
    <View style={themeStyles.settingItem}>
      <View style={themeStyles.settingLeft}>
        <Ionicons
          name={icon as any}
          size={24}
          color={currentTheme === "dark" ? "#B0B0B0" : "#666"}
        />
        <Text style={themeStyles.settingTitle}>{title}</Text>
      </View>
      {type === "switch" ? (
        <Switch
          value={value}
          onValueChange={(newValue) =>
            handleSettingChange(settingKey, newValue)
          }
          trackColor={{
            false: currentTheme === "dark" ? "#767577" : "#D1D1D1",
            true: currentTheme === "dark" ? "#81b0ff" : "#4CAF50",
          }}
          thumbColor={value ? "#f5dd4b" : "#f4f3f4"}
        />
      ) : (
        <TouchableOpacity
          style={[themeStyles.button, buttonStyle]}
          onPress={() => handleSettingChange(settingKey, !value)}
        >
          <Text style={themeStyles.buttonText}>
            {settingKey === "darkMode"
              ? currentTheme === "dark"
                ? "Light Mode"
                : "Dark Mode"
              : title}
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );

  /**
   * Like SettingItem's button variant, but with a status line under the title —
   * these rows report state and offer an action, rather than toggling a setting.
   * The status is the part that grows (record counts, timestamps, "3 entries
   * failed to upload"), so it wraps in its own column and the button keeps a
   * fixed width instead of being pushed off the right edge.
   */
  const ActionItem = ({
    title,
    status,
    icon,
    buttonText,
    onPress,
    disabled,
  }: {
    title: string;
    status: string;
    icon: string;
    buttonText: string;
    onPress: () => void;
    disabled?: boolean;
  }) => (
    <View style={themeStyles.settingItem}>
      <View style={themeStyles.settingLeft}>
        <Ionicons
          name={icon as any}
          size={24}
          color={currentTheme === "dark" ? "#B0B0B0" : "#666"}
        />
        <View style={themeStyles.settingTextGroup}>
          <Text style={[themeStyles.settingTitle, themeStyles.settingTitleTight]}>
            {title}
          </Text>
          <Text style={themeStyles.settingStatus} numberOfLines={2}>
            {status}
          </Text>
        </View>
      </View>
      <TouchableOpacity
        style={[
          themeStyles.button,
          themeStyles.actionButton,
          disabled ? { opacity: 0.6 } : null,
        ]}
        onPress={onPress}
        disabled={disabled}
      >
        <Text style={themeStyles.buttonText} numberOfLines={1}>
          {buttonText}
        </Text>
      </TouchableOpacity>
    </View>
  );

  return (
    <View
      style={[
        themeStyles.container,
        { paddingBottom: insets.bottom, paddingTop: insets.top },
      ]}
    >
      <ScrollView showsVerticalScrollIndicator={false}>
        <LinearGradient
          colors={
            currentTheme === "dark"
              ? ["#2c3e50", "#34495e"]
              : ["#ffffff", "#f5f5f5"]
          }
          style={themeStyles.card}
        >
          <ActionItem
            title="Offline data"
            status={offlineStatusText()}
            icon="cloud-download-outline"
            buttonText={warming ? "Working…" : "Prepare"}
            onPress={handlePrepareOffline}
            disabled={warming}
          />
          <ActionItem
            title="Upload"
            status={syncStatusText()}
            icon={
              syncState.pending > 0 ? "cloud-upload-outline" : "cloud-done-outline"
            }
            buttonText={syncing ? "Waiting…" : "Sync now"}
            onPress={handleSyncNow}
            disabled={syncing || syncState.pending === 0}
          />
          <SettingItem
            title="Dark Mode"
            icon="moon-outline"
            value={currentTheme === "dark"}
            onValueChange={toggleTheme}
            type="button"
            settingKey="darkMode"
          />
          <SettingItem
            title="Notifications"
            icon={notifications ? "notifications" : "notifications-off"}
            value={notifications}
            onValueChange={setNotifications}
            settingKey="notifications"
          />
          <SettingItem
            title="Show match timer"
            icon="timer-outline"
            value={showMatchTimer}
            onValueChange={setShowMatchTimer}
            settingKey="showMatchTimer"
          />
          {showMatchTimer && (
            <TouchableOpacity
              style={themeStyles.timeButton}
              onPress={() => setShowTimePicker(true)}
            >
              <Text style={themeStyles.timeButtonText}>
                Show a reminder after
                {matchTime.hours > 0 ? ` ${matchTime.hours} hours,` : ""}
                {matchTime.minutes > 0 ? ` ${matchTime.minutes} minutes,` : ""}
                {matchTime.seconds > 0
                  ? ` ${matchTime.seconds} seconds`
                  : ""}{" "}
                of inactivity.
              </Text>
            </TouchableOpacity>
          )}
          <SettingItem
            title="Auto Update"
            icon="refresh"
            value={autoUpdate}
            onValueChange={setAutoUpdate}
            settingKey="autoUpdate"
          />
          <SettingItem
            title="Celebrations"
            icon="sparkles-outline"
            value={celebrations}
            onValueChange={setCelebrations}
            settingKey="celebrations"
          />
          <SettingItem
            title="Clear Cache"
            icon="trash"
            value={false}
            onValueChange={handleClearCache}
            type="button"
            settingKey="clearCache"
          />
          {/* <SettingItem
            title="Clear Database"
            icon="trash"
            value={false}
            onValueChange={handleClearDatabase}
            type="button"
            settingKey="clearDatabase"
          />  */}
          <SettingItem
            title="Delete this club"
            icon="trash"
            value={false}
            onValueChange={handleClearClub}
            type="button"
            settingKey="clearClub"
            buttonStyle={{ backgroundColor: "#FF5B3B" }}
          />
        </LinearGradient>
      </ScrollView>
      {showTimePicker && (
        <View style={themeStyles.timePickerOverlay}>
          <TimePicker
            initialHour={matchTime.hours}
            initialMinute={matchTime.minutes}
            initialSecond={matchTime.seconds}
            onTimeChange={(hours, minutes, seconds) => {
              handleSettingChange("matchTime", { hours, minutes, seconds });
              setMatchTime({ hours, minutes, seconds });
              setShowTimePicker(false);
            }}
            onCancel={() => setShowTimePicker(false)}
          />
        </View>
      )}
      {showLoader && <Loader />}
    </View>
  );
};

const darkStyles = StyleSheet.create({
  container: {
    padding: 16,
    backgroundColor: "#121212",
    flex: 1,
  },
  header: {
    fontSize: 28,
    fontWeight: "bold",
    color: "#FFFFFF",
    marginBottom: 20,
    marginTop: 40,
    textAlign: "center",
  },
  card: {
    borderRadius: 12,
    padding: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  settingItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255, 255, 255, 0.1)",
  },
  settingLeft: {
    flexDirection: "row",
    alignItems: "center",
    // Takes the leftover width so a long title shrinks instead of shoving the
    // control off the right edge of the card.
    flex: 1,
    marginRight: 12,
  },
  settingTextGroup: {
    flex: 1,
    marginLeft: 12,
  },
  settingTitle: {
    fontSize: 16,
    color: "#FFFFFF",
    marginLeft: 12,
    flexShrink: 1,
  },
  settingTitleTight: {
    // The text group already carries the gap after the icon.
    marginLeft: 0,
  },
  settingStatus: {
    fontSize: 13,
    color: "#B0B0B0",
    marginTop: 2,
  },
  button: {
    backgroundColor: "#3498db",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
  },
  actionButton: {
    flexShrink: 0,
    minWidth: 96,
    alignItems: "center",
  },
  buttonText: {
    color: "#FFFFFF",
    fontWeight: "bold",
  },
  timeButton: {
    backgroundColor: "#3498db",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    marginTop: 8,
  },
  timeButtonText: {
    color: "#FFFFFF",
    fontWeight: "bold",
    textAlign: "center",
  },
  timePickerOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
});

const lightStyles = StyleSheet.create({
  container: {
    padding: 16,
    backgroundColor: "#f8f9fa",
    flex: 1,
  },
  header: {
    fontSize: 28,
    fontWeight: "bold",
    color: "#2c3e50",
    marginBottom: 20,
    marginTop: 40,
    textAlign: "center",
  },
  card: {
    borderRadius: 12,
    padding: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "rgba(0, 0, 0, 0.05)",
  },
  settingItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(0, 0, 0, 0.1)",
  },
  settingLeft: {
    flexDirection: "row",
    alignItems: "center",
    // Takes the leftover width so a long title shrinks instead of shoving the
    // control off the right edge of the card.
    flex: 1,
    marginRight: 12,
  },
  settingTextGroup: {
    flex: 1,
    marginLeft: 12,
  },
  settingTitle: {
    fontSize: 16,
    color: "#333333",
    marginLeft: 12,
    flexShrink: 1,
  },
  settingTitleTight: {
    // The text group already carries the gap after the icon.
    marginLeft: 0,
  },
  settingStatus: {
    fontSize: 13,
    color: "#6b7280",
    marginTop: 2,
  },
  button: {
    backgroundColor: "#3498db",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
  },
  actionButton: {
    flexShrink: 0,
    minWidth: 96,
    alignItems: "center",
  },
  buttonText: {
    color: "#FFFFFF",
    fontWeight: "bold",
  },
  timeButton: {
    backgroundColor: "#3498db",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    marginTop: 8,
  },
  timeButtonText: {
    color: "#FFFFFF",
    fontWeight: "bold",
    textAlign: "center",
  },
  timePickerOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
});

export default Settings;
