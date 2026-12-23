import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useNavigation } from "@react-navigation/native";
import { useAppContext } from "@/context/AppContext";
import { Match } from "@/firebase/models/Match";
import { PlayerMatchStats } from "@/firebase/models/PlayerMatchStats";
import { makeAppTheme, Theme } from "@/components/scorecard/ScorecardTables";
import WicketModal, { WicketResult } from "@/components/WicketModal";
import { player } from "@/types/player";
import { playerStats } from "@/types/playerStats";
import { scorePerBall } from "@/types/scorePerBall";
import {
  applyWicketDetails,
  assignBatsman,
  BatEnd,
  BothInnings,
  describeEdit,
  diffBall,
  findImpossibilities,
  suggestOutBatterId,
} from "@/utils/editBalls.core";
import {
  ballKeyOf,
  EditableOver,
  EditedBall,
  isFinishedAndEditable,
  loadEditableOvers,
  saveBallEdits,
} from "@/utils/editBalls";
import { BallDoc } from "@/utils/swapMatchPlayers.core";
import Loader from "./Loader";

type Inning = 0 | 1;

/** Longest list of changes shown in the save confirmation. */
const MAX_LISTED_CHANGES = 8;

const ballLabel = (b: scorePerBall): string => {
  const parts: string[] = [];
  if (b.isNoBall) parts.push("NB");
  if (b.isWideBall) parts.push("WD");
  if (b.isWicket) parts.push("W");
  if (b.run > 0 || parts.length === 0) parts.push(String(b.run));
  return parts.join(" ");
};

const byName = (a: playerStats, b: playerStats) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

/**
 * Corrects who batted on individual balls, and the details of a wicket. Tap any
 * balls, assign the right batsman, then save everything in one go. Runs, extras
 * and wickets can't be changed here, so the score always stays the same.
 */
const EditBalls = () => {
  const { matchId } = useLocalSearchParams<{ matchId: string }>();
  const router = useRouter();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { currentTheme } = useAppContext();
  const isDark = currentTheme === "dark";
  const c = useMemo(() => makeAppTheme(isDark), [isDark]);

  const [match, setMatch] = useState<Match | null>(null);
  const [stats, setStats] = useState<playerStats[]>([]);
  const [overs, setOvers] = useState<[EditableOver[], EditableOver[]]>([
    [],
    [],
  ]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const [inning, setInning] = useState<Inning>(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Unsaved corrections, by ball key.
  const [edits, setEdits] = useState<Map<string, EditedBall>>(new Map());

  const [sheetOpen, setSheetOpen] = useState(false);
  const [end, setEnd] = useState<BatEnd>("striker");
  // Wicket balls waiting for a "who was out?" answer, asked one at a time. The
  // batsman change is only kept once every question has been answered.
  const [wicketQueue, setWicketQueue] = useState<
    { key: string; ball: BallDoc; suggestedOut?: string }[]
  >([]);
  const [staged, setStaged] = useState<Map<string, BallDoc>>(new Map());

  useEffect(() => {
    (async () => {
      try {
        const [matchDoc, statsDoc, bothInnings] = await Promise.all([
          Match.getById(matchId),
          PlayerMatchStats.getByMatchId(matchId),
          loadEditableOvers(matchId),
        ]);
        if (!matchDoc || !statsDoc || matchDoc.quickMatch) {
          setProblem("This match has no player details to edit.");
          return;
        }
        if (
          matchDoc.status !== "live" &&
          !isFinishedAndEditable(matchDoc.status)
        ) {
          setProblem("Only live, completed and tied matches can be edited.");
          return;
        }
        setMatch(matchDoc);
        setStats(statsDoc.playerMatchStats);
        setOvers(bothInnings);
        // On a live match start with the side that is batting.
        if (matchDoc.status === "live" && bothInnings[1].length > 0) {
          setInning(1);
        }
      } catch (e) {
        console.error("Could not load balls to edit", e);
        setProblem("Could not load this match. Please try again.");
      } finally {
        setLoading(false);
      }
    })();
  }, [matchId]);

  // ---- Leaving -------------------------------------------------------------
  // Deliberately not usePreventRemove: lifting it updates the native header, and
  // react-native-screens crashes ("ScreenStackFragment added into a non-stack
  // container") if that happens while this screen is being closed. A plain
  // listener reading a ref never touches the header.
  const dirtyRef = useRef(false);
  dirtyRef.current = edits.size > 0 && !saved;
  useEffect(
    () =>
      navigation.addListener("beforeRemove", (e) => {
        if (!dirtyRef.current) return;
        e.preventDefault();
        Alert.alert(
          "Discard changes?",
          "Your ball corrections are not saved.",
          [
            { text: "Keep editing", style: "cancel" },
            {
              text: "Discard",
              style: "destructive",
              onPress: () => {
                dirtyRef.current = false;
                navigation.dispatch(e.data.action);
              },
            },
          ]
        );
      }),
    [navigation]
  );

  // Runs after the render that marks everything as saved.
  useEffect(() => {
    if (!saved || !match) return;
    if (match.status === "live") {
      // Editor -> Match settings -> scoring screen, which picks the edit up.
      router.dismiss(2);
    } else {
      router.replace({
        pathname: "/matchSummary",
        params: { matchId, team1: match.team1, team2: match.team2 },
      });
    }
  }, [saved, match, matchId, router]);

  // ---- Lookups -------------------------------------------------------------
  const originals = useMemo(() => {
    const map = new Map<string, BallDoc>();
    overs.forEach((list) =>
      list.forEach((o) => o.balls.forEach((b) => map.set(ballKeyOf(o, b), b)))
    );
    return map;
  }, [overs]);

  const currentBall = useCallback(
    (key: string) => edits.get(key)?.after ?? originals.get(key),
    [edits, originals]
  );

  const battingTeam = inning === 0 ? match?.team1 : match?.team2;
  const batsmen = useMemo(
    () => stats.filter((s) => s.team === battingTeam).sort(byName),
    [stats, battingTeam]
  );
  const fielders = useMemo(
    () => stats.filter((s) => s.team !== battingTeam),
    [stats, battingTeam]
  );

  const selectedKeys = Array.from(selected);
  /** Who is recorded at the chosen end of the selected balls right now. */
  const currentNames = Array.from(
    new Set(
      selectedKeys.map((key) => {
        const ball = currentBall(key);
        const at =
          end === "striker" ? ball?.strikerBatter : ball?.nonStrikerBatter;
        return at?.name ?? "nobody";
      })
    )
  ).join(", ");
  const loneBall =
    selectedKeys.length === 1 ? currentBall(selectedKeys[0]) : undefined;

  // ---- Editing -------------------------------------------------------------
  const toggle = (key: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const commit = (changes: Map<string, BallDoc>) => {
    setEdits((prev) => {
      const next = new Map(prev);
      changes.forEach((after, key) => {
        const before = originals.get(key);
        if (!before) return;
        // Changing a ball back to what it was is not an edit.
        if (diffBall(before, after)) next.set(key, { before, after });
        else next.delete(key);
      });
      return next;
    });
    setStaged(new Map());
    setWicketQueue([]);
    setSelected(new Set());
  };

  const assign = (p: playerStats) => {
    setSheetOpen(false);
    const changes = new Map<string, BallDoc>();
    const questions: typeof wicketQueue = [];
    selectedKeys.forEach((key) => {
      const ball = currentBall(key);
      if (!ball) return;
      const after = assignBatsman(ball, end, { id: p.playerId, name: p.name });
      if (after === ball) return;
      changes.set(key, after);
      if (ball.isWicket) {
        questions.push({
          key,
          ball: after,
          suggestedOut: suggestOutBatterId(ball, after),
        });
      }
    });
    if (questions.length === 0) {
      commit(changes);
      return;
    }
    setStaged(changes);
    setWicketQueue(questions);
  };

  const editWicket = () => {
    if (!loneBall) return;
    setWicketQueue([
      {
        key: selectedKeys[0],
        ball: loneBall,
        suggestedOut: suggestOutBatterId(loneBall, loneBall),
      },
    ]);
  };

  const question = wicketQueue[0];

  const answerWicket = (result: WicketResult) => {
    const changes = new Map(staged);
    changes.set(question.key, applyWicketDetails(question.ball, result));
    if (wicketQueue.length === 1) {
      commit(changes);
    } else {
      setStaged(changes);
      setWicketQueue(wicketQueue.slice(1));
    }
  };

  const cancelWicket = () => {
    setStaged(new Map());
    setWicketQueue([]);
  };

  // ---- Saving --------------------------------------------------------------
  const save = async () => {
    try {
      setSaving(true);
      await saveBallEdits(matchId, edits);
      setSaved(true);
    } catch (e: any) {
      Alert.alert(
        "Could not save",
        e?.message ?? "Something went wrong. Please try again."
      );
    } finally {
      setSaving(false);
    }
  };

  const confirmSave = () => {
    const inningsWith = (pick: (key: string) => BallDoc | undefined) =>
      overs.map((list) =>
        list.map((o) => o.balls.map((b) => pick(ballKeyOf(o, b)) ?? b))
      ) as BothInnings;
    const already = findImpossibilities(inningsWith((k) => originals.get(k)));
    const warnings = findImpossibilities(inningsWith(currentBall)).filter(
      (w) => !already.includes(w)
    );
    const changes: string[] = [];
    overs.forEach((list) =>
      [...list].reverse().forEach((o) =>
        [...o.balls].reverse().forEach((b, i) => {
          const edit = edits.get(ballKeyOf(o, b));
          if (!edit) return;
          changes.push(
            `Over ${o.overNumber}, ball ${i + 1}: ${describeEdit(
              edit.before,
              edit.after
            ).join(", ")}`
          );
        })
      )
    );
    const listed = changes.slice(0, MAX_LISTED_CHANGES);
    if (changes.length > listed.length) {
      listed.push(`and ${changes.length - listed.length} more`);
    }
    const count = `${edits.size} ball${edits.size === 1 ? "" : "s"}`;
    Alert.alert(
      warnings.length > 0 ? "Check before saving" : "Save changes",
      `${
        warnings.length > 0 ? `${warnings.join("\n")}\n\n` : ""
      }${listed.join("\n")}\n\nUpdate ${count} and the affected players' stats? The score and result stay the same.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: warnings.length > 0 ? "Save anyway" : "Save", onPress: save },
      ]
    );
  };

  // ---- Render --------------------------------------------------------------
  if (loading || problem || !match) {
    return (
      <View style={[styles.center, { backgroundColor: c.screen }]}>
        {loading ? (
          <ActivityIndicator color={c.accent} />
        ) : (
          <Text style={[styles.message, { color: c.inkSoft }]}>{problem}</Text>
        )}
      </View>
    );
  }

  const teamLabel = (i: Inning) =>
    i === 0
      ? (match.team1ShortName ?? match.team1)
      : (match.team2ShortName ?? match.team2);

  return (
    <View
      style={[
        styles.screen,
        { backgroundColor: c.screen, paddingTop: insets.top },
      ]}
    >
      <View style={styles.top}>
        <Text style={[styles.help, { color: c.inkSoft }]}>
          Tap the balls that went to the wrong batsman, then pick the right one.
          The score does not change.
        </Text>
        <View style={[styles.tabs, { backgroundColor: c.btn }]}>
          {([0, 1] as Inning[]).map((i) => (
            <TouchableOpacity
              key={i}
              style={[
                styles.tab,
                inning === i && { backgroundColor: c.accentFill },
              ]}
              onPress={() => {
                setInning(i);
                setSelected(new Set());
              }}
              activeOpacity={0.85}
            >
              <Text
                style={[
                  styles.tabText,
                  { color: inning === i ? "#ffffff" : c.inkSoft },
                ]}
                numberOfLines={1}
              >
                {teamLabel(i)} batting
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.list}>
        {overs[inning].length === 0 && (
          <Text style={[styles.message, { color: c.inkSoft }]}>
            No balls bowled in this innings yet.
          </Text>
        )}
        {overs[inning].map((over) => (
          <OverCard
            key={over.overNumber}
            over={over}
            currentBall={currentBall}
            isEdited={(key) => edits.has(key)}
            selected={selected}
            onToggle={toggle}
            c={c}
          />
        ))}
      </ScrollView>

      <View
        style={[
          styles.footer,
          {
            backgroundColor: c.surface,
            borderTopColor: c.rule,
            paddingBottom: Math.max(insets.bottom, 12),
          },
        ]}
      >
        {selected.size > 0 ? (
          <>
            <View style={styles.footerRow}>
              <Text style={[styles.count, { color: c.ink }]}>
                {selected.size} selected
              </Text>
              <TouchableOpacity onPress={() => setSelected(new Set())}>
                <Text style={[styles.link, { color: c.accent }]}>Clear</Text>
              </TouchableOpacity>
            </View>
            <View style={styles.footerRow}>
              {loneBall?.isWicket && (
                <ActionButton
                  label="Edit wicket"
                  onPress={editWicket}
                  c={c}
                  outline
                />
              )}
              <ActionButton
                label="Change batsman"
                onPress={() => {
                  setEnd("striker");
                  setSheetOpen(true);
                }}
                c={c}
              />
            </View>
          </>
        ) : (
          <ActionButton
            label={
              edits.size > 0
                ? `Save ${edits.size} change${edits.size === 1 ? "" : "s"}`
                : "Save changes"
            }
            disabled={edits.size === 0 || saving}
            onPress={confirmSave}
            c={c}
          />
        )}
      </View>

      {/* ---- Pick the right batsman ---- */}
      <Modal
        visible={sheetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setSheetOpen(false)}
      >
        <TouchableOpacity
          style={styles.overlay}
          activeOpacity={1}
          onPress={() => setSheetOpen(false)}
        />
        <View
          style={[
            styles.sheet,
            { backgroundColor: c.surface, paddingBottom: insets.bottom + 16 },
          ]}
        >
          <Text style={[styles.sheetTitle, { color: c.ink }]}>
            {end === "striker" ? "Who faced" : "Who was the non-striker on"}{" "}
            {selected.size === 1 ? "this ball" : `these ${selected.size} balls`}
            ?
          </Text>
          <Text style={[styles.current, { color: c.inkSoft }]}>
            Recorded now: {currentNames}
          </Text>
          <View style={[styles.tabs, { backgroundColor: c.btn }]}>
            {(["striker", "nonStriker"] as BatEnd[]).map((e) => (
              <TouchableOpacity
                key={e}
                style={[
                  styles.tab,
                  end === e && { backgroundColor: c.accentFill },
                ]}
                onPress={() => setEnd(e)}
                activeOpacity={0.85}
              >
                <Text
                  style={[
                    styles.tabText,
                    { color: end === e ? "#ffffff" : c.inkSoft },
                  ]}
                >
                  {e === "striker" ? "On strike" : "Non-striker"}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <ScrollView
            style={styles.sheetBody}
            contentContainerStyle={styles.pills}
          >
            {batsmen.map((p) => (
              <TouchableOpacity
                key={p.playerId}
                style={[styles.pill, { borderColor: c.rule }]}
                onPress={() => assign(p)}
              >
                <Text style={[styles.pillText, { color: c.ink }]}>
                  {p.name}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
          <Text style={[styles.hint, { color: c.inkFaint }]}>
            If that player was at the other end, the two batsmen swap ends.
          </Text>
        </View>
      </Modal>

      {/* ---- Who was out, how, and the fielder ---- */}
      {question && (
        <WicketModal
          // Remount per ball so each question starts from that ball's details.
          key={question.key}
          visible
          title={
            wicketQueue.length > 1
              ? `Check wicket (${wicketQueue.length} left)`
              : "Check wicket"
          }
          confirmLabel="Done"
          initial={{
            outType: question.ball.outType ?? undefined,
            outBatterId: question.suggestedOut ?? "",
            fielder: question.ball.fielder ?? undefined,
          }}
          striker={question.ball.strikerBatter as player | undefined}
          nonStriker={question.ball.nonStrikerBatter as player | undefined}
          fielders={fielders}
          onConfirm={answerWicket}
          onCancel={cancelWicket}
        />
      )}

      {saving && (
        <View style={styles.loaderOverlay}>
          <Loader />
        </View>
      )}
    </View>
  );
};

const OverCard = ({
  over,
  currentBall,
  isEdited,
  selected,
  onToggle,
  c,
}: {
  over: EditableOver;
  currentBall: (key: string) => BallDoc | undefined;
  isEdited: (key: string) => boolean;
  selected: Set<string>;
  onToggle: (key: string) => void;
  c: Theme;
}) => {
  const bowler = over.balls.find((b) => b.bowler)?.bowler?.name;
  // Stored newest first; read left to right in the order they were bowled.
  const inOrder = [...over.balls].reverse();
  return (
    <View
      style={[
        styles.over,
        { backgroundColor: c.surface, borderColor: c.rule },
      ]}
    >
      <Text style={[styles.overTitle, { color: c.inkSoft }]} numberOfLines={1}>
        Over {over.overNumber}
        {bowler ? ` · ${bowler}` : ""}
      </Text>
      <View style={styles.balls}>
        {inOrder.map((original) => {
          const key = ballKeyOf(over, original);
          const ball = currentBall(key) ?? original;
          const isSelected = selected.has(key);
          const edited = isEdited(key);
          const batsmanChanged =
            original.strikerBatter?.id !== ball.strikerBatter?.id;
          const originalName = original.strikerBatter?.name ?? "-";
          return (
            <TouchableOpacity
              key={key}
              style={[
                styles.ball,
                { borderColor: isSelected ? c.accentFill : c.rule },
                isSelected && { backgroundColor: c.accentSoft },
              ]}
              onPress={() => onToggle(key)}
              activeOpacity={0.7}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: isSelected }}
              accessibilityLabel={`${ballLabel(ball)}, ${
                ball.strikerBatter?.name ?? "no batsman"
              }${
                batsmanChanged
                  ? `, changed from ${originalName}`
                  : edited
                    ? ", details changed"
                    : ""
              }`}
            >
              <Text
                style={[
                  styles.ballRun,
                  { color: ball.isWicket ? c.live : c.ink },
                ]}
              >
                {ballLabel(ball)}
              </Text>
              {batsmanChanged && (
                <Text
                  style={[
                    styles.ballName,
                    styles.ballNameOld,
                    { color: c.inkFaint },
                  ]}
                  numberOfLines={1}
                >
                  {originalName}
                </Text>
              )}
              <Text
                style={[
                  styles.ballName,
                  { color: edited ? c.accent : c.inkSoft },
                  edited && styles.ballNameEdited,
                ]}
                numberOfLines={1}
              >
                {ball.strikerBatter?.name ?? "-"}
              </Text>
              {edited && (
                <View
                  style={[styles.editedDot, { backgroundColor: c.accentFill }]}
                />
              )}
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
};

const ActionButton = ({
  label,
  onPress,
  c,
  outline = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  c: Theme;
  outline?: boolean;
  disabled?: boolean;
}) => (
  <TouchableOpacity
    style={[
      styles.action,
      outline
        ? { borderWidth: 1, borderColor: c.accent }
        : { backgroundColor: c.accentFill },
      disabled && styles.disabled,
    ]}
    onPress={onPress}
    disabled={disabled}
    activeOpacity={0.85}
  >
    <Text style={[styles.actionText, { color: outline ? c.accent : "#fff" }]}>
      {label}
    </Text>
  </TouchableOpacity>
);

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  message: { fontSize: 14, textAlign: "center", marginTop: 12 },
  top: { paddingHorizontal: 14, paddingTop: 12 },
  help: { fontSize: 13, lineHeight: 19, marginBottom: 12 },
  tabs: { flexDirection: "row", borderRadius: 11, padding: 3, gap: 3 },
  tab: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: 9,
  },
  tabText: { fontSize: 13, fontWeight: "700" },

  list: { padding: 14, gap: 12 },
  over: { borderWidth: 1, borderRadius: 10, padding: 10 },
  overTitle: { fontSize: 12, fontWeight: "700", marginBottom: 8 },
  balls: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  ball: {
    width: 72,
    minHeight: 52,
    borderWidth: 1.5,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
    paddingVertical: 6,
  },
  ballRun: { fontSize: 16, fontWeight: "800" },
  ballName: { fontSize: 11, marginTop: 2 },
  ballNameOld: { textDecorationLine: "line-through" },
  ballNameEdited: { fontWeight: "800" },
  editedDot: {
    position: "absolute",
    top: 5,
    right: 5,
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },

  footer: {
    borderTopWidth: 1,
    paddingHorizontal: 14,
    paddingTop: 12,
    gap: 10,
  },
  footerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  count: { fontSize: 14, fontWeight: "700" },
  link: { fontSize: 14, fontWeight: "700", padding: 4 },
  action: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  actionText: { fontSize: 14.5, fontWeight: "800" },
  disabled: { opacity: 0.45 },

  overlay: { flex: 1, backgroundColor: "rgba(20, 24, 30, 0.52)" },
  sheet: {
    maxHeight: "70%",
    paddingHorizontal: 18,
    paddingTop: 18,
    gap: 14,
  },
  sheetTitle: { fontSize: 18, fontWeight: "800" },
  current: { fontSize: 13, marginTop: -8 },
  sheetBody: { flexGrow: 0, flexShrink: 1 },
  pills: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  pill: {
    borderWidth: 1.5,
    borderRadius: 999,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  pillText: { fontSize: 14, fontWeight: "700" },
  hint: { fontSize: 12, lineHeight: 17 },
  loaderOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0, 0, 0, 0.5)",
  },
});

export default EditBalls;
