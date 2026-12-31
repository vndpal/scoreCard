import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { MaterialCommunityIcons as Icon } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView, WebViewMessageEvent } from "react-native-webview";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { playerCareerStats } from "@/types/playerCareerStats";
import { player } from "@/types/player";
import { useAppContext } from "@/context/AppContext";
import Loader from "./Loader";
import { makeAppTheme, Theme } from "@/components/scorecard/ScorecardTables";
import { Player } from "@/firebase/models/Player";
import { PlayerCareerStats } from "@/firebase/models/PlayerCareerStats";
import { Tournament } from "@/firebase/models/Tournament";
import { PlayerTournamentStats } from "@/firebase/models/PlayerTournamentStats";
import { TeamPlayerMapping } from "@/firebase/models/TeamPlayerMapping";
import {
  Discipline,
  displayStat,
  fieldingTotal,
  formatOvers,
  formatRate,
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

const count = (n: number, one: string, many = `${one}s`) =>
  `${n || 0} ${n === 1 ? one : many}`;

/** The two figures that give the big number its context. */
const contextLine = (
  row: playerCareerStats,
  discipline: Discipline,
  statKey: string,
) => {
  if (discipline === "batting") {
    return statKey === "runs"
      ? `${count(row.innings, "inning", "innings")} · SR ${formatRate(row.strikeRate, 1)}`
      : `${count(row.runs, "run")} · ${count(row.ballsFaced, "ball")}`;
  }
  if (discipline === "bowling") {
    return statKey === "wickets"
      ? `${formatOvers(row)} overs · Econ ${formatRate(row.bowlingEconomy, 2)}`
      : `${count(row.wickets, "wicket")} · ${formatOvers(row)} overs`;
  }
  return count(row.matches, "match", "matches");
};

const allFigures = (row: playerCareerStats, discipline: Discipline) => {
  const shared: [string, string | number][] = [
    ["Wins", `${row.matchesWon || 0} of ${row.matches || 0}`],
  ];
  if (discipline === "batting") {
    return [
      ["Runs", row.runs],
      ["Balls", row.ballsFaced],
      ["Strike rate", formatRate(row.strikeRate, 1)],
      ["Average", formatRate(row.average, 1)],
      ["Sixes", row.sixes],
      ["Fours", row.fours],
      ["Not outs", row.notOuts],
      ["Innings", row.innings],
      ...shared,
    ] as [string, string | number][];
  }
  if (discipline === "bowling") {
    return [
      ["Wickets", row.wickets],
      ["Overs", formatOvers(row)],
      ["Economy", formatRate(row.bowlingEconomy, 2)],
      ["Runs given", row.runsConceded],
      ["Extras", row.extras],
      ["Sixes given", row.sixesConceded],
      ["Fours given", row.foursConceded],
      ...shared,
    ] as [string, string | number][];
  }
  return [
    ["Catches", row.catches || 0],
    ["Run outs", row.runOuts || 0],
    ["Stumpings", row.stumpings || 0],
    ["Total", fieldingTotal(row)],
    ...shared,
  ] as [string, string | number][];
};

const PlayerCareerSummary = () => {
  const { club, currentTournament, currentTheme } = useAppContext();
  const isDark = currentTheme === "dark";
  const c = useMemo(() => makeAppTheme(isDark), [isDark]);
  const insets = useSafeAreaInsets();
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
  // Each tab remembers the stat picked on it.
  const [statKeys, setStatKeys] = useState<Record<Discipline, string>>({
    batting: "runs",
    bowling: "wickets",
    fielding: "fielding",
  });
  const [openPlayerId, setOpenPlayerId] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"period" | "share" | null>(null);

  const [webViewContent, setWebViewContent] = useState<string | null>(null);
  const [isLoader, setIsLoader] = useState(false);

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

  // The figures: again for every tournament picked.
  const periodId = period?.id;
  useEffect(() => {
    if (!periodId) return;
    // A slow answer for the previous pick must not replace the newer one.
    let stale = false;
    (async () => {
      setHasFailed(false);
      setIsLoading(true);
      setOpenPlayerId(null);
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
  }, [periodId, club.id, attempt]);

  const statFor = (d: Discipline) =>
    STATS[d].find((s) => s.key === statKeys[d]) ?? STATS[d][0];
  const stat = statFor(discipline);
  const ranking = useMemo(
    () => rankPlayers(careerStats, discipline, stat),
    [careerStats, discipline, stat],
  );
  const [leader, ...others] = ranking.players;

  const nameOf = (id: string) => playersMap.get(id) || id;

  const pickDiscipline = (next: Discipline) => {
    setDiscipline(next);
    setOpenPlayerId(null);
  };
  const pickStat = (key: string) => {
    setStatKeys((keys) => ({ ...keys, [discipline]: key }));
    setOpenPlayerId(null);
  };
  const toggleOpen = useCallback((id: string) => {
    setOpenPlayerId((open) => (open === id ? null : id));
  }, []);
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
  const sharePicture = (type: PictureType) => {
    setSheet(null);
    setIsLoader(true);
    // In the order shown on screen, with everyone else after.
    const inOrder = (d: Discipline) => {
      const { players, absent } = rankPlayers(careerStats, d, statFor(d));
      return [...players.map((p) => p.row), ...absent];
    };
    setWebViewContent(
      playerStatsPictureHtml({
        type,
        batting: inOrder("batting"),
        bowling: inOrder("bowling"),
        playersMap,
        playerTeamMap,
        tournamentName: period?.name ?? ALL_TOURNAMENTS.name,
        isDark,
      }),
    );
  };

  const handleMessage = async (event: WebViewMessageEvent) => {
    const base64Data = event.nativeEvent.data.split(",")[1];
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
      setIsLoader(false);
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
    setIsLoader(false);
    setWebViewContent(null);
  };

  const teamAndContext = (row: playerCareerStats) =>
    [playerTeamMap.get(row.playerId), contextLine(row, discipline, stat.key)]
      .filter(Boolean)
      .join(" · ");

  const renderPlayer = ({ item }: { item: RankedPlayer }) => {
    const { row, rank } = item;
    const isOpen = openPlayerId === row.playerId;
    return (
      <View style={[styles.row, { borderBottomColor: c.rule }]}>
        <Pressable
          onPress={() => toggleOpen(row.playerId)}
          android_ripple={{ color: c.accentSoft }}
          style={styles.rowMain}
          accessibilityRole="button"
          accessibilityState={{ expanded: isOpen }}
        >
          <Text style={[styles.rank, { color: c.inkSoft }]}>{rank ?? "-"}</Text>
          <View style={styles.rowText}>
            <Text style={[styles.name, { color: c.ink }]} numberOfLines={1}>
              {nameOf(row.playerId)}
            </Text>
            <Text style={[styles.context, { color: c.inkSoft }]} numberOfLines={1}>
              {teamAndContext(row)}
            </Text>
          </View>
          <Text
            style={[styles.value, { color: rank === null ? c.inkSoft : c.ink }]}
          >
            {displayStat(stat, row)}
          </Text>
          <Icon
            name={isOpen ? "chevron-up" : "chevron-down"}
            size={18}
            color={c.inkFaint}
          />
        </Pressable>
        {isOpen && (
          <View style={styles.rowDetail}>
            <Figures row={row} discipline={discipline} ink={c.ink} soft={c.inkSoft} />
            <ProfileLink color={c.accent} onPress={() => openProfile(row.playerId)} />
          </View>
        )}
      </View>
    );
  };

  const renderLeader = ({ row }: RankedPlayer) => {
    const isOpen = openPlayerId === row.playerId;
    return (
      <Pressable
        onPress={() => toggleOpen(row.playerId)}
        style={[styles.leader, { backgroundColor: LEADER_FILL }]}
        accessibilityRole="button"
        accessibilityState={{ expanded: isOpen }}
      >
        <View style={styles.leaderTop}>
          <View style={styles.rowText}>
            <Text style={styles.leaderLabel}>{stat.leader}</Text>
            <Text style={styles.leaderName} numberOfLines={2}>
              {nameOf(row.playerId)}
            </Text>
            <Text style={styles.leaderContext} numberOfLines={1}>
              {teamAndContext(row)}
            </Text>
          </View>
          <Text style={styles.leaderValue}>{displayStat(stat, row)}</Text>
          <Icon
            name={isOpen ? "chevron-up" : "chevron-down"}
            size={18}
            color={LEADER_SOFT}
          />
        </View>
        {isOpen && (
          <View style={styles.leaderDetail}>
            <Figures row={row} discipline={discipline} ink="#ffffff" soft={LEADER_SOFT} />
            <ProfileLink color="#ffffff" onPress={() => openProfile(row.playerId)} />
          </View>
        )}
      </Pressable>
    );
  };

  const footnotes = [
    ranking.minBalls > 0 &&
      ranking.players.some((p) => p.rank === null) &&
      `Ranked after ${ranking.minBalls} balls`,
    ranking.absent.length > 0 &&
      ranking.players.length > 0 &&
      `${count(ranking.absent.length, "player")} ${
        {
          batting: "yet to bat",
          bowling: "yet to bowl",
          fielding: "without a dismissal",
        }[discipline]
      }`,
  ].filter(Boolean);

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
    return (
      <FlatList
        // A new list starts at the top, whatever the last one was scrolled to.
        key={`${periodId}-${discipline}-${stat.key}`}
        data={others}
        keyExtractor={(item) => item.row.playerId}
        renderItem={renderPlayer}
        extraData={openPlayerId}
        contentContainerStyle={[
          styles.list,
          { paddingBottom: insets.bottom + 24 },
        ]}
        ListHeaderComponent={leader ? renderLeader(leader) : null}
        ListEmptyComponent={
          leader ? null : (
            <View style={styles.message}>
              <Text style={[styles.messageText, { color: c.inkSoft }]}>
                No {discipline} figures here yet.
              </Text>
            </View>
          )
        }
        ListFooterComponent={
          footnotes.length > 0 ? (
            <Text style={[styles.footnote, { color: c.inkSoft }]}>
              {footnotes.join(" · ")}
            </Text>
          ) : null
        }
      />
    );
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

      <View>
        <ScrollView
          key={discipline}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
        >
          {STATS[discipline].map((s: StatDef) => {
            const active = s.key === stat.key;
            return (
              <Pressable
                key={s.key}
                onPress={() => pickStat(s.key)}
                style={[
                  styles.chip,
                  {
                    borderColor: active ? c.accent : c.rule,
                    backgroundColor: active ? c.accentSoft : "transparent",
                  },
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <Text
                  style={[styles.chipText, { color: active ? c.accent : c.inkSoft }]}
                >
                  {s.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <View style={styles.body}>{renderBody()}</View>

      <Sheet
        visible={sheet === "period"}
        title="Tournament"
        onClose={() => setSheet(null)}
        c={c}
        options={periods.map((p) => ({
          key: p.id,
          label: p.name,
          selected: p.id === periodId,
          onPress: () => {
            setPeriod(p);
            setSheet(null);
          },
        }))}
      />
      <Sheet
        visible={sheet === "share"}
        title="Share as a picture"
        onClose={() => setSheet(null)}
        c={c}
        options={[
          { key: "batting", label: "Batting", onPress: () => sharePicture("batting") },
          { key: "bowling", label: "Bowling", onPress: () => sharePicture("bowling") },
          { key: "all", label: "Both", onPress: () => sharePicture("all") },
        ]}
      />

      {webViewContent && (
        <WebView
          source={{ html: webViewContent }}
          style={{ height: 1, width: 1 }}
          onMessage={handleMessage}
          javaScriptEnabled={true}
          originWhitelist={["*"]}
        />
      )}
      {isLoader && <Loader />}
    </View>
  );
};

const Figures = ({
  row,
  discipline,
  ink,
  soft,
}: {
  row: playerCareerStats;
  discipline: Discipline;
  ink: string;
  soft: string;
}) => (
  <View style={styles.figures}>
    {allFigures(row, discipline).map(([label, value]) => (
      <View key={label} style={styles.figure}>
        <Text style={[styles.figureValue, { color: ink }]}>{value ?? 0}</Text>
        <Text style={[styles.figureLabel, { color: soft }]} numberOfLines={1}>
          {label}
        </Text>
      </View>
    ))}
  </View>
);

const ProfileLink = ({
  color,
  onPress,
}: {
  color: string;
  onPress: () => void;
}) => (
  <Pressable
    onPress={onPress}
    style={styles.profileLink}
    accessibilityRole="link"
  >
    <Text style={[styles.profileLinkText, { color }]}>Player profile</Text>
    <Icon name="chevron-right" size={18} color={color} />
  </Pressable>
);

type SheetOption = {
  key: string;
  label: string;
  selected?: boolean;
  onPress: () => void;
};

const Sheet = ({
  visible,
  title,
  options,
  onClose,
  c,
}: {
  visible: boolean;
  title: string;
  options: SheetOption[];
  onClose: () => void;
  c: Theme;
}) => {
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.sheetRoot}>
        <Pressable
          style={[StyleSheet.absoluteFill, styles.sheetBackdrop]}
          onPress={onClose}
          accessibilityLabel="Close"
        />
        <View
          style={[
            styles.sheet,
            { backgroundColor: c.surface, paddingBottom: insets.bottom + 12 },
          ]}
        >
          <Text style={[styles.sheetTitle, { color: c.inkSoft }]}>{title}</Text>
          <ScrollView>
            {options.map((o) => (
              <Pressable
                key={o.key}
                onPress={o.onPress}
                android_ripple={{ color: c.accentSoft }}
                style={styles.sheetOption}
                accessibilityRole="button"
                accessibilityState={{ selected: !!o.selected }}
              >
                <Text
                  style={[
                    styles.sheetOptionText,
                    { color: o.selected ? c.accent : c.ink },
                  ]}
                  numberOfLines={1}
                >
                  {o.label}
                </Text>
                {o.selected && <Icon name="check" size={20} color={c.accent} />}
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

// The app's tint, a step deeper so small white text on it stays readable.
const LEADER_FILL = "#086a8b";
const LEADER_SOFT = "#cfe8f1";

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
  chips: { gap: 8, paddingHorizontal: 16, paddingVertical: 12 },
  chip: {
    minHeight: 36,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
  },
  chipText: { fontSize: 13, fontWeight: "600" },
  body: { flex: 1 },
  wait: { marginTop: 64 },
  list: { paddingHorizontal: 16 },

  leader: { borderRadius: 14, padding: 18, marginBottom: 6 },
  leaderTop: { flexDirection: "row", alignItems: "center", gap: 8 },
  leaderLabel: { fontSize: 13, fontWeight: "600", color: LEADER_SOFT },
  leaderName: {
    fontSize: 22,
    fontWeight: "800",
    color: "#ffffff",
    marginTop: 4,
  },
  leaderContext: { fontSize: 13, color: LEADER_SOFT, marginTop: 4 },
  leaderValue: {
    fontSize: 52,
    fontWeight: "800",
    letterSpacing: -1.5,
    color: "#ffffff",
    fontVariant: ["tabular-nums"],
  },
  leaderDetail: {
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255,255,255,0.4)",
  },

  row: { borderBottomWidth: StyleSheet.hairlineWidth },
  rowMain: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 64,
    paddingVertical: 10,
    gap: 6,
  },
  rank: {
    width: 28,
    fontSize: 14,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  rowText: { flex: 1, minWidth: 0 },
  name: { fontSize: 16, fontWeight: "600" },
  context: { fontSize: 13, marginTop: 2 },
  value: {
    fontSize: 20,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
    textAlign: "right",
  },
  rowDetail: { paddingLeft: 34, paddingTop: 8, paddingBottom: 8 },

  figures: { flexDirection: "row", flexWrap: "wrap", rowGap: 14 },
  figure: { width: "33.33%", paddingRight: 6 },
  figureValue: {
    fontSize: 17,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  figureLabel: { fontSize: 12, marginTop: 1 },
  profileLink: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    minHeight: 44,
    marginTop: 4,
  },
  profileLinkText: { fontSize: 14, fontWeight: "600" },

  footnote: { fontSize: 13, textAlign: "center", marginTop: 18 },
  message: { alignItems: "center", paddingVertical: 64, gap: 16 },
  messageText: { fontSize: 15 },
  retry: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 20,
    borderRadius: 10,
  },
  retryText: { color: "#ffffff", fontSize: 15, fontWeight: "600" },

  sheetRoot: { flex: 1, justifyContent: "flex-end" },
  sheetBackdrop: { backgroundColor: "rgba(0,0,0,0.5)" },
  sheet: {
    maxHeight: "70%",
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    paddingTop: 18,
  },
  sheetTitle: {
    fontSize: 13,
    fontWeight: "600",
    paddingHorizontal: 20,
    paddingBottom: 6,
  },
  sheetOption: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    minHeight: 52,
    paddingHorizontal: 20,
  },
  sheetOptionText: { fontSize: 16, fontWeight: "600", flexShrink: 1 },
});

export default PlayerCareerSummary;
