// Side menu (opens from the right). Grouped, icon-led rows in the app's
// Material 3 colours, with ScoreCard AI marked by a highlighted sparkles icon.
import React, { useEffect, useRef } from "react";
import {
  Alert,
  Animated,
  Dimensions,
  Pressable,
  ScrollView,
  StyleSheet,
  TouchableWithoutFeedback,
  View,
} from "react-native";
import { Text, useTheme } from "react-native-paper";
import { MaterialCommunityIcons as Icon } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAppContext } from "@/context/AppContext";

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const DRAWER_WIDTH = Math.min(SCREEN_WIDTH * 0.84, 340);

interface MenuProps {
  visible: boolean;
  hideMenu: () => void;
}

type IconName = React.ComponentProps<typeof Icon>["name"];
interface Item {
  title: string;
  icon: IconName;
  route: string;
  ai?: boolean;
}

const MATCH: Item[] = [
  { title: "New match", icon: "cricket", route: "/createMatch" },
  { title: "Toss", icon: "hand-coin-outline", route: "/toss" },
  { title: "Team setup", icon: "clipboard-account-outline", route: "/teamLineup" },
  { title: "Tournaments", icon: "trophy-outline", route: "/tournaments" },
];
const CLUB: Item[] = [
  { title: "Teams", icon: "tshirt-crew-outline", route: "/teams" },
  { title: "Players", icon: "account-group-outline", route: "/players" },
  { title: "Stats", icon: "scoreboard-outline", route: "/playerRecords" },
];
const MORE: Item[] = [
  { title: "ScoreCard AI", icon: "creation", route: "/scorecardAi", ai: true },
  { title: "Year in Review", icon: "movie-open-star-outline", route: "/yearInReview" },
  { title: "Settings", icon: "cog-outline", route: "/settings" },
];

const initials = (name: string | null | undefined) =>
  (name ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "C";

const Menu: React.FC<MenuProps> = ({ visible, hideMenu }) => {
  const slide = useRef(new Animated.Value(DRAWER_WIDTH)).current;
  const fade = useRef(new Animated.Value(0)).current;
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { club } = useAppContext();
  const c = theme.colors;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(slide, { toValue: visible ? 0 : DRAWER_WIDTH, duration: 260, useNativeDriver: true }),
      Animated.timing(fade, { toValue: visible ? 1 : 0, duration: 260, useNativeDriver: true }),
    ]).start();
  }, [visible, slide, fade]);

  const go = (route: string) => {
    hideMenu();
    router.push(route as any);
  };

  const leaveClub = () => {
    Alert.alert("Leave group", "Are you sure you want to leave this group?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Leave",
        style: "destructive",
        onPress: async () => {
          await AsyncStorage.removeItem("userClub");
          hideMenu();
          router.replace("/club");
        },
      },
    ]);
  };

  if (!visible) return null;

  const Row = ({ item }: { item: Item }) => (
    <Pressable
      onPress={() => go(item.route)}
      android_ripple={{ color: c.surfaceVariant }}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: c.surfaceVariant }]}
      accessibilityRole="button"
      accessibilityLabel={item.title}
    >
      <View style={[styles.iconBox, { backgroundColor: item.ai ? c.primary : c.surfaceVariant }]}>
        <Icon name={item.icon} size={20} color={item.ai ? c.onPrimary : c.onSurfaceVariant} />
      </View>
      <Text style={[styles.rowText, { color: item.ai ? c.primary : c.onSurface }, item.ai && styles.aiText]}>
        {item.title}
      </Text>
      <Icon name="chevron-right" size={16} color={c.outline} />
    </Pressable>
  );

  const Section = ({ title, items }: { title: string; items: Item[] }) => (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: c.onSurfaceVariant }]}>{title}</Text>
      {items.map((it) => (
        <Row key={it.route} item={it} />
      ))}
    </View>
  );

  return (
    <View style={StyleSheet.absoluteFill}>
      <TouchableWithoutFeedback onPress={hideMenu} accessibilityLabel="Close menu">
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.45)", opacity: fade }]} />
      </TouchableWithoutFeedback>

      <Animated.View
        style={[
          styles.drawer,
          { backgroundColor: c.surface, paddingTop: insets.top + 8, transform: [{ translateX: slide }] },
        ]}
      >
        {/* Header: club and close */}
        <View style={[styles.header, { borderBottomColor: c.outlineVariant }]}>
          <View style={[styles.avatar, { backgroundColor: c.primaryContainer }]}>
            <Text style={[styles.avatarText, { color: c.onPrimaryContainer }]}>{initials(club?.name)}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.clubLabel, { color: c.onSurfaceVariant }]}>Club</Text>
            <Text style={[styles.clubName, { color: c.onSurface }]} numberOfLines={1}>
              {club?.name ?? "Your club"}
            </Text>
          </View>
          <Pressable onPress={hideMenu} hitSlop={10} style={styles.close} accessibilityLabel="Close menu">
            <Icon name="close" size={22} color={c.onSurfaceVariant} />
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 16 }} showsVerticalScrollIndicator={false}>
          <Section title="Match" items={MATCH} />

          <Section title="Club" items={CLUB} />
          <Section title="More" items={MORE} />

          <View style={[styles.divider, { backgroundColor: c.outlineVariant }]} />
          <Pressable
            onPress={leaveClub}
            android_ripple={{ color: c.errorContainer }}
            style={({ pressed }) => [styles.row, pressed && { backgroundColor: c.errorContainer }]}
            accessibilityRole="button"
          >
            <View style={[styles.iconBox, { backgroundColor: c.errorContainer }]}>
              <Icon name="logout-variant" size={20} color={c.error} />
            </View>
            <Text style={[styles.rowText, { color: c.error }]}>Leave group</Text>
          </Pressable>
        </ScrollView>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  drawer: {
    position: "absolute",
    right: 0,
    top: 0,
    bottom: 0,
    width: DRAWER_WIDTH,
    borderTopLeftRadius: 24,
    borderBottomLeftRadius: 24,
    paddingHorizontal: 14,
    shadowColor: "#000",
    shadowOffset: { width: -4, height: 0 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 12,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 6,
    paddingBottom: 16,
    marginBottom: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 16, fontWeight: "700" },
  clubLabel: { fontSize: 11, letterSpacing: 0.6, textTransform: "uppercase" },
  clubName: { fontSize: 17, fontWeight: "700", marginTop: 1 },
  close: { padding: 6 },
  section: { marginTop: 14 },
  sectionTitle: {
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.8,
    textTransform: "uppercase",
    marginLeft: 8,
    marginBottom: 4,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 8,
    borderRadius: 12,
    overflow: "hidden",
  },
  iconBox: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  rowText: { flex: 1, fontSize: 15.5, fontWeight: "500" },
  aiText: { fontWeight: "700" },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 14, marginHorizontal: 8 },
});

export default Menu;
