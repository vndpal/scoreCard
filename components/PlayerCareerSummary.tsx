import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { MaterialCommunityIcons as Icon } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { playerCareerStats } from "@/types/playerCareerStats";
import { player } from "@/types/player";
import { useAppContext } from "@/context/AppContext";
import { makeAppTheme, Theme } from "@/components/scorecard/ScorecardTables";
import BottomSheet from "@/components/stats/BottomSheet";
import ShareStatsSheet from "@/components/stats/ShareStatsSheet";
import { Player } from "@/firebase/models/Player";
import { PlayerCareerStats } from "@/firebase/models/PlayerCareerStats";
import { Tournament } from "@/firebase/models/Tournament";
import { PlayerTournamentStats } from "@/firebase/models/PlayerTournamentStats";
import { TeamPlayerMapping } from "@/firebase/models/TeamPlayerMapping";
import {
  barLength,
  bestAt,
  Discipline,
  displayStat,
  medalsFor,
  RankedPlayer,
  rankPlayers,
  StatDef,
  STATS,
} from "@/utils/playerRanking";
import { PictureType, playerStatsPictureHtml } from "@/utils/playerStatsPicture";

const DISCIPLINES: { key: Discipline; label: string }[] = [
  { key: "batting", label: "Batting" },
  { key: "bowling", label: "Bowling" },
  { key: "fielding", label: "Fielding" },
];

const ALL_TOURNAMENTS = { id: "all", name: "All tournaments" };
type Period = { id: string; name: string };

/** `reversed` = worst first, after a second tap on the same heading. */
const BY_NAME = "player";
type Sort = { key: string; reversed: boolean };

const PlayerCareerSummary = () => {
  const { club, currentTournament, currentTheme } = useAppContext();
  const isDark = currentTheme === "dark";
  const c = useMemo(() => makeAppTheme(isDark), [isDark]);
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const router = useRouter();

  const [periods, setPeriods] = useState<Period[]>([]);
  const [period, setPeriod] = useState<Period | null>(null);
  const [playersMap, setPlayersMap] = useState<Map<string, string>>(new Map());
  const [playerTeamMap, setPlayerTeamMap] = useState<Map<string, string>>(
    new Map(),
  );
  const [careerStats, setCareerStats] = useState<playerCareerStats[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasFailed, setHasFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const [discipline, setDiscipline] = useState<Discipline>("batting");
  // Each tab remembers how it was sorted.
  const [sorts, setSorts] = useState<Record<Discipline, Sort>>({
    batting: { key: "runs", reversed: false },
    bowling: { key: "wickets", reversed: false },
    fielding: { key: "fielding", reversed: false },
  });
  const [sheet, setSheet] = useState<"period" | "share" | null>(null);

  // Names, teams and the tournament list: once per club.
  useEffect(() => {
    let stale = false;
    (async () => {
      try {
        const [tournaments, players, teamMappings] = await Promise.all([
          Tournament.getAllByClubId(club.id),
          Player.getAllFromClub(club.id),
          TeamPlayerMapping.getAllFromClub(club.id),
        ]);
        if (stale) return;

        setPlayersMap(
          new Map((players ?? []).map((p: player) => [p.id.toString(), p.name])),
        );
        const teams = new Map<string, string>();
        teamMappings.forEach((mapping) =>
          mapping.players.forEach((p: player) =>
            teams.set(p.id.toString(), mapping.team),
          ),
        );
        setPlayerTeamMap(teams);

        tournaments.sort(
          (a, b) => b.date.toDate().getTime() - a.date.toDate().getTime(),
        );
        setPeriods([ALL_TOURNAMENTS, ...tournaments]);
        setPeriod(
          tournaments.find((t) => t.id === currentTournament) ??
            tournaments[0] ??
            ALL_TOURNAMENTS,
        );
      } catch (error) {
        console.error("Error loading players for stats:", error);
        if (!stale) {
          setHasFailed(true);
          setIsLoading(false);
        }
      }
    })();
    return () => {
      stale = true;
    };
  }, [club.id, currentTournament, attempt]);

  // The headings stay put while the players scroll up, so they live outside
  // that scroll view and follow the table sideways from here.
  const scrollX = useRef(new Animated.Value(0)).current;
  const followSideways = useRef(
    Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], {
      useNativeDriver: true,
    }),
  ).current;

  // The figures: again for every tournament picked.
  const periodId = period?.id;
  useEffect(() => {
    if (!periodId) return;
    // A slow answer for the previous pick must not replace the newer one.
    let stale = false;
    (async () => {
      setHasFailed(false);
      setIsLoading(true);
      // The table is taken down while loading and comes back unscrolled.
      scrollX.setValue(0);
      try {
        const stats: playerCareerStats[] =
          periodId === ALL_TOURNAMENTS.id
            ? await PlayerCareerStats.getAllFromClub(club.id)
            : await PlayerTournamentStats.getAllFromTournamentAndClub(
                periodId,
                club.id,
              );
        if (!stale) setCareerStats(stats ?? []);
      } catch (error) {
        console.error("Error loading player stats:", error);
        if (!stale) {
          setCareerStats([]);
          setHasFailed(true);
        }
      } finally {
        if (!stale) setIsLoading(false);
      }
    })();
    return () => {
      stale = true;
    };
  }, [periodId, club.id, attempt, scrollX]);

  const sort = sorts[discipline];
  const columns = STATS[discipline];
  const inOrder = (d: Discipline): RankedPlayer[] => {
    const { key, reversed } = sorts[d];
    if (key === BY_NAME) {
      const byName = [...careerStats]
        .sort((a, b) => nameOf(a.playerId).localeCompare(nameOf(b.playerId)))
        .map((row, i) => ({ row, rank: i + 1 }));
      return reversed ? byName.reverse() : byName;
    }
    const ranked = rankPlayers(
      careerStats,
      d,
      STATS[d].find((s) => s.key === key) ?? STATS[d][0],
    );
    if (!reversed) return ranked;
    // Players with nothing to show stay at the end either way.
    return [
      ...ranked.filter((p) => p.rank !== null).reverse(),
      ...ranked.filter((p) => p.rank === null),
    ];
  };

  // The table's sparkle: worked out on every player, whatever the sorting.
  const best = useMemo(
    () =>
      new Map(
        STATS[discipline].map((s) => [s.key, bestAt(careerStats, discipline, s)]),
      ),
    [careerStats, discipline],
  );
  const caps = useMemo(() => {
    const topOf = (d: Discipline) => {
      const [first] = rankPlayers(careerStats, d, STATS[d][0]);
      return first && STATS[d][0].value(first.row) > 0
        ? first.row.playerId
        : undefined;
    };
    return { orange: topOf("batting"), purple: topOf("bowling") };
  }, [careerStats]);

  // The sorted column's bars grow in after every sort.
  const grow = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    grow.setValue(0);
    const growing = Animated.timing(grow, {
      toValue: 1,
      duration: 450,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    growing.start();
    return () => growing.stop();
  }, [grow, careerStats, discipline, sort.key, isLoading]);

  const nameOf = (id: string) => playersMap.get(id) || id;

  const listRef = useRef<ScrollView>(null);
  const sortBy = (key: string) => {
    Haptics.selectionAsync().catch(() => {});
    listRef.current?.scrollTo({ y: 0, animated: false });
    setSorts((all) => ({
      ...all,
      [discipline]: {
        key,
        reversed: all[discipline].key === key && !all[discipline].reversed,
      },
    }));
  };
  const pickDiscipline = (next: Discipline) => {
    scrollX.setValue(0);
    setDiscipline(next);
  };

  const retry = () => {
    setHasFailed(false);
    setIsLoading(true);
    setAttempt((n) => n + 1);
  };
  const openProfile = (id: string) =>
    router.push({
      pathname: "/player/[id]",
      params: { id, playerName: nameOf(id) },
    });

  const cannotShare = isLoading || careerStats.length === 0;
  const pictureHtml = (type: PictureType) => {
    const sortedBy = (d: Discipline) =>
      STATS[d].find((s) => s.key === sorts[d].key);
    return playerStatsPictureHtml({
      type,
      players: {
        batting: inOrder("batting"),
        bowling: inOrder("bowling"),
        fielding: inOrder("fielding"),
      },
      sortedBy: {
        batting: sortedBy("batting"),
        bowling: sortedBy("bowling"),
        fielding: sortedBy("fielding"),
      },
      playersMap,
      playerTeamMap,
      tournamentName: period?.name ?? ALL_TOURNAMENTS.name,
      isDark,
    });
  };

  const sharePicture = async (base64Data: string) => {
    const fileName = `player_career_summary_${Date.now()}.png`;
    let directory =
      (FileSystem as any).cacheDirectory ||
      (FileSystem as any).documentDirectory;

    if (!directory && Platform.OS === "android") {
      directory = "file:///data/user/0/com.vndpal.ScoreCard/cache/";
      try {
        await FileSystem.makeDirectoryAsync(directory, {
          intermediates: true,
        });
      } catch (e) {
        console.warn("Failed to create fallback directory", e);
      }
    }

    if (!directory) {
      console.error("Cache and document directories are null");
      Alert.alert(
        "Error",
        "Unable to save file. File system is not accessible.",
      );
      return;
    }
    const filePath = `${directory}${fileName}`;

    try {
      await FileSystem.writeAsStringAsync(filePath, base64Data, {
        encoding: "base64",
      });

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(filePath);
      } else {
        console.log("Sharing is not available on this device");
      }
    } catch (error) {
      console.error("Error saving or sharing image:", error);
    }
    setSheet(null);
  };

  const renderHeading = (
    key: string,
    label: string,
    name: string,
    style: object,
  ) => {
    const active = key === sort.key;
    return (
      <Pressable
        key={key}
        onPress={() => sortBy(key)}
        style={[styles.heading, style, active && { backgroundColor: c.accentSoft }]}
        accessibilityRole="button"
        accessibilityLabel={`Sort by ${name}`}
        accessibilityState={{ selected: active }}
      >
        <Text
          style={[styles.headingText, { color: active ? c.accent : c.inkSoft }]}
          numberOfLines={1}
          maxFontSizeMultiplier={1.2}
        >
          {label}
        </Text>
        {active && (
          <Icon
            name={sort.reversed ? "menu-up" : "menu-down"}
            size={16}
            color={c.accent}
            style={styles.headingArrow}
          />
        )}
      </Pressable>
    );
  };

  const renderTable = () => {
    const players = inOrder(discipline);
    const hiddenWidth =
      columns.reduce((sum, s) => sum + s.width, 0) - (windowWidth - PLAYER_WIDTH);
    const sortStat = columns.find((s) => s.key === sort.key);
    const medals = medalsFor(players, sortStat);
    const values = sortStat
      ? players.map((p) => sortStat.value(p.row)).filter((v) => v > 0)
      : [];
    const bestValue = sortStat?.lowerIsBetter
      ? Math.min(...values)
      : Math.max(...values);
    return (
      <View style={styles.body}>
        <View
          style={[
            styles.headings,
            { backgroundColor: c.btn, borderBottomColor: c.rule },
          ]}
        >
          {renderHeading(BY_NAME, "Player", "player name", styles.playerHeading)}
          <View style={styles.headingsClip}>
            <Animated.View
              style={[
                styles.headingsMoving,
                { transform: [{ translateX: Animated.multiply(scrollX, -1) }] },
              ]}
            >
              {columns.map((s: StatDef) =>
                renderHeading(s.key, s.label, s.name, { width: s.width }),
              )}
            </Animated.View>
          </View>
        </View>

        <ScrollView
          ref={listRef}
          // Another tab starts from the top left.
          key={discipline}
          contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
        >
          <View style={styles.table}>
            <View style={[styles.playerColumn, { borderRightColor: c.rule }]}>
              {players.map(({ row, rank }) => (
                <Pressable
                  key={row.playerId}
                  onPress={() => openProfile(row.playerId)}
                  android_ripple={{ color: c.accentSoft }}
                  style={[styles.playerCell, { borderBottomColor: c.rule }]}
                  accessibilityRole="button"
                >
                  <Rank rank={rank} medal={medals.get(row.playerId)} c={c} />
                  <View style={styles.who}>
                    <Text
                      style={[styles.name, { color: c.ink }]}
                      numberOfLines={2}
                      maxFontSizeMultiplier={1.2}
                    >
                      {nameOf(row.playerId)}
                    </Text>
                    <View style={styles.teamLine}>
                      <Text
                        style={[styles.team, { color: c.inkSoft }]}
                        numberOfLines={1}
                        maxFontSizeMultiplier={1.2}
                      >
                        {playerTeamMap.get(row.playerId) ?? "-"}
                      </Text>
                      {caps.orange === row.playerId && (
                        <Cap color="#f58220" label="Orange cap, most runs" />
                      )}
                      {caps.purple === row.playerId && (
                        <Cap color="#8b45c9" label="Purple cap, most wickets" />
                      )}
                    </View>
                  </View>
                </Pressable>
              ))}
            </View>

            <Animated.ScrollView
              horizontal
              bounces={false}
              overScrollMode="never"
              showsHorizontalScrollIndicator={false}
              onScroll={followSideways}
              scrollEventThrottle={16}
            >
              <View>
                {players.map(({ row }) => (
                  <View
                    key={row.playerId}
                    style={[styles.figures, { borderBottomColor: c.rule }]}
                  >
                    {columns.map((s) => {
                      const active = s.key === sort.key;
                      const isBest = !!best.get(s.key)?.has(row.playerId);
                      return (
                        <View
                          key={s.key}
                          style={[
                            styles.figureCell,
                            { width: s.width },
                            active && { backgroundColor: c.accentSoft },
                          ]}
                        >
                          {active && (
                            <Animated.View
                              style={[
                                styles.bar,
                                {
                                  width: s.width * barLength(s, row, bestValue),
                                  backgroundColor: c.accentSoft,
                                  transform: [{ scaleX: grow }],
                                },
                              ]}
                            />
                          )}
                          <Text
                            style={[
                              styles.figure,
                              { color: c.ink },
                              active && styles.figureActive,
                              isBest && styles.figureBest,
                            ]}
                            numberOfLines={1}
                            maxFontSizeMultiplier={1.2}
                            accessibilityLabel={`${s.name} ${displayStat(s, row)}`}
                          >
                            {displayStat(s, row)}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                ))}
              </View>
            </Animated.ScrollView>
          </View>
        </ScrollView>

        {/* A shadow on the right for as long as there are more columns. */}
        {hiddenWidth > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.moreShadow,
              {
                opacity: scrollX.interpolate({
                  inputRange: [hiddenWidth - 20, hiddenWidth],
                  outputRange: [1, 0],
                  extrapolate: "clamp",
                }),
              },
            ]}
          >
            <LinearGradient
              colors={["transparent", isDark ? "rgba(0,0,0,0.6)" : "rgba(0,0,0,0.14)"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.body}
            />
          </Animated.View>
        )}
      </View>
    );
  };

  const renderBody = () => {
    if (isLoading) {
      return <ActivityIndicator size="large" color={c.accent} style={styles.wait} />;
    }
    if (hasFailed) {
      return (
        <View style={styles.message}>
          <Text style={[styles.messageText, { color: c.inkSoft }]}>
            Couldn&apos;t load the stats.
          </Text>
          <Pressable
            onPress={retry}
            style={[styles.retry, { backgroundColor: c.accentFill }]}
          >
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      );
    }
    if (careerStats.length === 0) {
      return (
        <View style={styles.message}>
          <Text style={[styles.messageText, { color: c.inkSoft }]}>
            No stats here yet.
          </Text>
        </View>
      );
    }
    return renderTable();
  };

  return (
    <View style={[styles.container, { backgroundColor: c.surface }]}>
      <View style={styles.topBar}>
        <Pressable
          onPress={() => setSheet("period")}
          disabled={!period}
          style={styles.periodButton}
          accessibilityRole="button"
          accessibilityLabel={`Tournament: ${period?.name ?? ""}. Change`}
        >
          <Text style={[styles.periodName, { color: c.ink }]} numberOfLines={1}>
            {period?.name ?? " "}
          </Text>
          <Icon name="chevron-down" size={22} color={c.ink} />
        </Pressable>
        <Pressable
          onPress={() => setSheet("share")}
          disabled={cannotShare}
          hitSlop={8}
          style={[
            styles.shareButton,
            { backgroundColor: c.btn, opacity: cannotShare ? 0.4 : 1 },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Share stats as a picture"
        >
          <Icon name="share-variant" size={20} color={c.ink} />
        </Pressable>
      </View>

      <View style={[styles.tabTrack, { backgroundColor: c.btn }]}>
        {DISCIPLINES.map(({ key, label }) => {
          const active = key === discipline;
          return (
            <Pressable
              key={key}
              onPress={() => pickDiscipline(key)}
              style={[styles.tab, active && { backgroundColor: c.accentFill }]}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
            >
              <Text
                style={[styles.tabText, { color: active ? "#ffffff" : c.inkSoft }]}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.body}>{renderBody()}</View>

      <BottomSheet
        visible={sheet === "period"}
        title="Tournament"
        onClose={() => setSheet(null)}
        c={c}
      >
        <ScrollView>
          {periods.map((p) => {
            const selected = p.id === periodId;
            return (
              <Pressable
                key={p.id}
                onPress={() => {
                  setPeriod(p);
                  setSheet(null);
                }}
                android_ripple={{ color: c.accentSoft }}
                style={styles.period}
                accessibilityRole="button"
                accessibilityState={{ selected }}
              >
                <Text
                  style={[styles.periodText, { color: selected ? c.accent : c.ink }]}
                  numberOfLines={1}
                >
                  {p.name}
                </Text>
                {selected && <Icon name="check" size={20} color={c.accent} />}
              </Pressable>
            );
          })}
        </ScrollView>
      </BottomSheet>
      <ShareStatsSheet
        visible={sheet === "share"}
        initial={discipline}
        htmlFor={pictureHtml}
        onPicture={sharePicture}
        onClose={() => setSheet(null)}
        c={c}
      />
    </View>
  );
};

const MEDALS = { 1: "#f6c445", 2: "#c9d0d6", 3: "#dd9a62" };
const ON_MEDAL = "#3b2a00";

const Rank = ({
  rank,
  medal,
  c,
}: {
  rank: number | null;
  medal?: 1 | 2 | 3;
  c: Theme;
}) => (
  <View style={styles.rank}>
    <View style={medal && [styles.medal, { backgroundColor: MEDALS[medal] }]}>
      <Text
        style={[styles.rankText, { color: medal ? ON_MEDAL : c.inkSoft }]}
        maxFontSizeMultiplier={1.1}
      >
        {rank ?? "-"}
      </Text>
    </View>
  </View>
);

/** The top scorer's and top wicket taker's cap, drawn small. */
const Cap = ({ color, label }: { color: string; label: string }) => (
  <View style={styles.cap} accessible accessibilityLabel={label}>
    <View style={[styles.capTop, { backgroundColor: color }]} />
    <View style={[styles.capPeak, { backgroundColor: color }]} />
  </View>
);

// Both halves of the table are drawn separately, so their rows line up only
// because every row has the same height.
const ROW_HEIGHT = 64;
const PLAYER_WIDTH = 164;

const styles = StyleSheet.create({
  container: { flex: 1 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
  },
  periodButton: {
    flexDirection: "row",
    alignItems: "center",
    flexShrink: 1,
    minHeight: 40,
    gap: 2,
  },
  periodName: { fontSize: 20, fontWeight: "700", flexShrink: 1 },
  shareButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  tabTrack: {
    flexDirection: "row",
    borderRadius: 10,
    padding: 4,
    marginHorizontal: 16,
  },
  tab: {
    flex: 1,
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 7,
  },
  tabText: { fontSize: 14, fontWeight: "600" },
  body: { flex: 1 },
  wait: { marginTop: 64 },

  headings: {
    flexDirection: "row",
    marginTop: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headingsClip: { flex: 1, overflow: "hidden" },
  headingsMoving: { flexDirection: "row" },
  heading: { height: 44, alignItems: "center", justifyContent: "center" },
  playerHeading: {
    width: PLAYER_WIDTH,
    alignItems: "flex-start",
    paddingLeft: 16,
  },
  headingText: { fontSize: 13, fontWeight: "700" },
  headingArrow: { position: "absolute", bottom: 0 },

  moreShadow: {
    position: "absolute",
    top: 12,
    bottom: 0,
    right: 0,
    width: 18,
  },

  table: { flexDirection: "row" },
  playerColumn: {
    width: PLAYER_WIDTH,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  playerCell: {
    height: ROW_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 16,
    paddingRight: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rank: { width: 32 },
  rankText: {
    fontSize: 13,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  medal: {
    width: 24,
    height: 24,
    borderRadius: 12,
    marginLeft: -4,
    alignItems: "center",
    justifyContent: "center",
  },
  who: { flex: 1 },
  name: { fontSize: 15, lineHeight: 18, fontWeight: "700" },
  teamLine: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 1 },
  team: { fontSize: 12, flexShrink: 1 },
  cap: { width: 20, height: 11 },
  capTop: {
    width: 14,
    height: 9,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 7,
  },
  capPeak: {
    width: 20,
    height: 3,
    marginTop: -1,
    borderTopRightRadius: 3,
    borderBottomRightRadius: 2,
  },
  figures: {
    height: ROW_HEIGHT,
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  figureCell: { alignItems: "center", justifyContent: "center" },
  figure: { fontSize: 16, fontVariant: ["tabular-nums"] },
  figureActive: { fontWeight: "800" },
  figureBest: {
    fontWeight: "800",
    color: ON_MEDAL,
    backgroundColor: MEDALS[1],
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 11,
    overflow: "hidden",
  },
  bar: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    transformOrigin: "left",
  },

  message: { alignItems: "center", paddingVertical: 64, gap: 16 },
  messageText: { fontSize: 15 },
  retry: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 20,
    borderRadius: 10,
  },
  retryText: { color: "#ffffff", fontSize: 15, fontWeight: "600" },

  period: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    minHeight: 52,
    paddingHorizontal: 20,
  },
  periodText: { fontSize: 16, fontWeight: "600", flexShrink: 1 },
});

export default PlayerCareerSummary;
