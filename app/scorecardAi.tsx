// ScoreCard AI: ask questions about the club's data in English, Hindi or
// Marathi. The answers come from the ScoreCard Stats website's AI (Gemini
// reading the club's BigQuery data), so improvements there reach the app
// without an update.
//
// Layout: the text box is always pinned to the bottom, above the keyboard or
// the Android navigation bar (the app draws edge to edge on Expo 54, so we
// make that room ourselves). Route param q = a question from a story, shown
// as a tap-to-ask suggestion, never typed into the box.
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { Menu, useTheme } from "react-native-paper";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAppContext } from "@/context/AppContext";
import AiMarkdown from "@/components/ai/AiMarkdown";
import AiChartView from "@/components/ai/AiChartView";
import { askScorecardAi, StatsApiError, type AiChart, type AiLang, type AiMessage } from "@/utils/statsApi";

const MAX = 600;
const LANG_KEY = "scorecardAiLang";
const CHAT_KEY = "scorecardAiChat:";
const KEEP_MESSAGES = 40; // saved on the phone
const SEND_HISTORY = 12; // earlier turns sent with each question

// Voice input uses the phone's own speech engine (Google on Android). The
// module is part of the native build: an older build without it simply shows
// no mic button instead of crashing.
type SpeechModule = typeof import("expo-speech-recognition").ExpoSpeechRecognitionModule;
let Speech: SpeechModule | null = null;
try {
  Speech = require("expo-speech-recognition").ExpoSpeechRecognitionModule;
} catch {
  Speech = null;
}
const SPEECH_LOCALE: Record<AiLang, string> = { auto: "en-IN", en: "en-IN", hi: "hi-IN", mr: "mr-IN" };

const LANGS: { id: AiLang; label: string; short: string }[] = [
  { id: "auto", label: "Auto (any language)", short: "Auto" },
  { id: "en", label: "English", short: "EN" },
  { id: "hi", label: "हिंदी", short: "हिं" },
  { id: "mr", label: "मराठी", short: "मरा" },
];

interface Strings {
  greeting: string;
  intro: string;
  suggestions: string[];
  fromStory: string;
  placeholder: string;
  thinking: string;
  disclaimer: string;
  showSql: string;
  hideSql: string;
  retry: string;
  stop: string;
  stopped: string;
  errLimit: string;
  errSetup: string;
  errGeneric: string;
  listening: string;
  micStart: string;
  micStop: string;
  micDenied: string;
  micUnavailable: string;
  micLang: string;
}

const EN: Strings = {
  greeting: "Ask about your club",
  intro: "Runs, wickets, players, matches. In English, Hindi or Marathi.",
  suggestions: ["Top 5 run scorers", "Most wickets this year", "Club runs by month"],
  fromStory: "From your story",
  placeholder: "Ask a question",
  thinking: "Checking the scorecard",
  disclaimer: "AI can make mistakes. Check important numbers.",
  showSql: "Show SQL",
  hideSql: "Hide SQL",
  retry: "Try again",
  stop: "Stop answer",
  stopped: "You stopped this answer.",
  errLimit: "Too many questions right now. Please try again in a while.",
  errSetup: "ScoreCard AI is not set up yet.",
  errGeneric: "Something went wrong. Please try again.",
  listening: "Listening... speak now",
  micStart: "Speak your question",
  micStop: "Stop listening",
  micDenied: "Microphone is blocked. Allow it for ScoreCard in your phone settings to speak.",
  micUnavailable: "Voice input isn't available on this phone. Please type instead.",
  micLang: "Your phone can't listen in this language. Please type instead.",
};
const TEXT: Record<AiLang, Strings> = {
  auto: EN,
  en: EN,
  hi: {
    greeting: "अपने क्लब के बारे में पूछें",
    intro: "रन, विकेट, खिलाड़ी, मैच। हिंदी, अंग्रेज़ी या मराठी में।",
    suggestions: ["टॉप 5 रन बनाने वाले", "इस साल सबसे ज़्यादा विकेट", "महीने के हिसाब से क्लब के रन"],
    fromStory: "आपकी स्टोरी से",
    placeholder: "सवाल पूछें",
    thinking: "स्कोरकार्ड देख रहे हैं",
    disclaimer: "AI से गलती हो सकती है। ज़रूरी आँकड़े जाँच लें।",
    showSql: "SQL देखें",
    hideSql: "SQL छिपाएँ",
    retry: "फिर से कोशिश करें",
    stop: "जवाब रोकें",
    stopped: "आपने यह जवाब रोक दिया।",
    errLimit: "अभी बहुत सारे सवाल पूछे गए हैं। थोड़ी देर बाद फिर कोशिश करें।",
    errSetup: "ScoreCard AI अभी तैयार नहीं है।",
    errGeneric: "कुछ गड़बड़ हो गई। कृपया फिर से कोशिश करें।",
    listening: "सुन रहे हैं... बोलिए",
    micStart: "बोलकर सवाल पूछें",
    micStop: "सुनना बंद करें",
    micDenied: "माइक्रोफ़ोन बंद है। बोलने के लिए फ़ोन की सेटिंग में ScoreCard को इसकी अनुमति दें।",
    micUnavailable: "इस फ़ोन पर बोलकर लिखना उपलब्ध नहीं है। कृपया टाइप करें।",
    micLang: "आपका फ़ोन इस भाषा में नहीं सुन सकता। कृपया टाइप करें।",
  },
  mr: {
    greeting: "तुमच्या क्लबबद्दल विचारा",
    intro: "धावा, विकेट, खेळाडू, सामने. मराठी, हिंदी किंवा इंग्रजीत.",
    suggestions: ["टॉप 5 धावा करणारे", "या वर्षी सर्वाधिक विकेट", "महिन्यानुसार क्लबच्या धावा"],
    fromStory: "तुमच्या स्टोरीमधून",
    placeholder: "प्रश्न विचारा",
    thinking: "स्कोअरकार्ड पाहत आहोत",
    disclaimer: "AI कडून चूक होऊ शकते. महत्त्वाचे आकडे तपासून घ्या.",
    showSql: "SQL पहा",
    hideSql: "SQL लपवा",
    retry: "पुन्हा प्रयत्न करा",
    stop: "उत्तर थांबवा",
    stopped: "तुम्ही हे उत्तर थांबवले.",
    errLimit: "सध्या खूप प्रश्न विचारले गेले आहेत. थोड्या वेळाने पुन्हा प्रयत्न करा.",
    errSetup: "ScoreCard AI अजून तयार नाही.",
    errGeneric: "काहीतरी चूक झाली. कृपया पुन्हा प्रयत्न करा.",
    listening: "ऐकत आहोत... बोला",
    micStart: "बोलून प्रश्न विचारा",
    micStop: "ऐकणे थांबवा",
    micDenied: "मायक्रोफोन बंद आहे. बोलण्यासाठी फोनच्या सेटिंगमध्ये ScoreCard ला परवानगी द्या.",
    micUnavailable: "या फोनवर बोलून लिहिण्याची सोय नाही. कृपया टाइप करा.",
    micLang: "तुमचा फोन या भाषेत ऐकू शकत नाही. कृपया टाइप करा.",
  },
};

interface ChatItem extends AiMessage {
  queries?: string[];
  charts?: AiChart[];
  error?: boolean;
  /** The person stopped this answer: a quiet note, handled like an error otherwise. */
  stopped?: boolean;
  /** For an error or a stopped answer: the question to send again. */
  retry?: string;
}

/** Height of the on-screen keyboard (0 when closed). */
function useKeyboardHeight() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    // iOS gives "will" events (smoother); Android only gives "did" events.
    const show = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hide = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const a = Keyboard.addListener(show, (e) => setHeight(e.endCoordinates.height));
    const b = Keyboard.addListener(hide, () => setHeight(0));
    return () => {
      a.remove();
      b.remove();
    };
  }, []);
  return height;
}

function SqlToggle({ queries, label, hide, color, bg }: { queries: string[]; label: string; hide: string; color: string; bg: string }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ marginTop: 8 }}>
      <TouchableOpacity onPress={() => setOpen((v) => !v)} hitSlop={10} style={{ alignSelf: "flex-start" }}>
        <Text style={{ color, fontSize: 12 }}>{open ? hide : label}</Text>
      </TouchableOpacity>
      {open &&
        queries.map((q, i) => (
          <Text key={i} selectable style={{ marginTop: 6, padding: 10, borderRadius: 10, backgroundColor: bg, color, fontFamily: "monospace", fontSize: 11 }}>
            {q}
          </Text>
        ))}
    </View>
  );
}

/** Three dots that fade in turn, with a short label. */
function Thinking({ label, color }: { label: string; color: string }) {
  const dots = useRef([0, 1, 2].map(() => new Animated.Value(0.25))).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.stagger(
        180,
        dots.map((d) =>
          Animated.sequence([
            Animated.timing(d, { toValue: 1, duration: 360, useNativeDriver: true }),
            Animated.timing(d, { toValue: 0.25, duration: 360, useNativeDriver: true }),
          ]),
        ),
      ),
    );
    loop.start();
    return () => loop.stop();
  }, [dots]);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 }}>
      <View style={{ flexDirection: "row", gap: 4 }}>
        {dots.map((d, i) => (
          <Animated.View key={i} style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color, opacity: d }} />
        ))}
      </View>
      <Text style={{ color, fontSize: 14 }}>{label}</Text>
    </View>
  );
}

export default function ScorecardAiScreen() {
  const { club, currentTheme } = useAppContext();
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const keyboardOpen = keyboard > 0;
  const dark = currentTheme === "dark";
  const { q } = useLocalSearchParams<{ q?: string }>();

  const [lang, setLang] = useState<AiLang>("auto");
  const [langMenu, setLangMenu] = useState(false);
  const [input, setInput] = useState("");
  const [storyQuestion, setStoryQuestion] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [partial, setPartial] = useState(""); // the answer so far, while it is being written
  const scrollRef = useRef<ScrollView>(null);
  const inputRef = useRef<TextInput>(null);
  const [listening, setListening] = useState(false);
  const [micError, setMicError] = useState("");
  const baseRef = useRef(""); // text already in the box when listening started
  const runRef = useRef<{ controller: AbortController; question: string } | null>(null); // the question being answered now
  const t = TEXT[lang];
  const TEXT_REF = useRef(t);
  TEXT_REF.current = t;
  const chatKey = CHAT_KEY + (club?.name ?? "");

  const c = {
    bg: theme.colors.background,
    text: theme.colors.onBackground,
    muted: dark ? "rgba(255,255,255,0.55)" : "rgba(0,0,0,0.5)",
    faint: dark ? "rgba(255,255,255,0.35)" : "rgba(0,0,0,0.35)",
    line: dark ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.09)",
    card: dark ? "#1E1E1E" : "#FFFFFF",
    field: dark ? "#262626" : "#F2F2F2",
    pill: dark ? "#2A2A2A" : "#EFEFEF",
    send: dark ? "#FFFFFF" : "#111111",
    sendIcon: dark ? "#111111" : "#FFFFFF",
    error: dark ? "#FF8A80" : "#C62828",
  };

  // Saved language and chat.
  useEffect(() => {
    AsyncStorage.getItem(LANG_KEY).then((v) => {
      if (v === "auto" || v === "en" || v === "hi" || v === "mr") setLang(v);
    });
  }, []);
  useEffect(() => {
    if (!club?.name) return;
    AsyncStorage.getItem(chatKey)
      .then((v) => {
        const saved = v ? (JSON.parse(v) as ChatItem[]) : [];
        if (Array.isArray(saved)) setMessages(saved);
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, [chatKey, club?.name]);
  useEffect(() => {
    if (!loaded) return;
    const keep = messages.filter((m) => !m.error).slice(-KEEP_MESSAGES);
    AsyncStorage.setItem(chatKey, JSON.stringify(keep)).catch(() => {});
  }, [messages, loaded, chatKey]);

  // A question from a story becomes a suggestion; the param is cleared so it
  // does not come back the next time this screen opens.
  useEffect(() => {
    if (typeof q === "string" && q.trim()) {
      setStoryQuestion(q.trim().slice(0, MAX));
      router.setParams({ q: undefined });
    }
  }, [q, router]);

  // Keep the newest message in view when the keyboard opens.
  useEffect(() => {
    if (keyboardOpen) setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
  }, [keyboardOpen]);

  // Speech results fill the text box; the user reads it and taps send.
  useEffect(() => {
    if (!Speech) return;
    const subs = [
      Speech.addListener("result", (e) => {
        const heard = e.results[0]?.transcript ?? "";
        setInput((baseRef.current + heard).slice(0, MAX));
      }),
      Speech.addListener("end", () => setListening(false)),
      Speech.addListener("error", (e) => {
        setListening(false);
        if (e.error === "not-allowed") setMicError(TEXT_REF.current.micDenied);
        else if (e.error === "language-not-supported") setMicError(TEXT_REF.current.micLang);
        else if (e.error === "service-not-allowed" || e.error === "audio-capture") setMicError(TEXT_REF.current.micUnavailable);
        // "no-speech", "speech-timeout" and "aborted" just end quietly.
      }),
    ];
    return () => {
      subs.forEach((x) => x.remove());
      Speech?.abort();
    };
  }, []);

  const startListening = async () => {
    if (!Speech || busy || listening) return;
    setMicError("");
    try {
      const perm = await Speech.requestPermissionsAsync();
      if (!perm.granted) {
        setMicError(t.micDenied);
        return;
      }
      if (!Speech.isRecognitionAvailable()) {
        setMicError(t.micUnavailable);
        return;
      }
      baseRef.current = input.trim() ? `${input.trim()} ` : "";
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      setListening(true);
      Speech.start({ lang: SPEECH_LOCALE[lang], interimResults: true, continuous: false, addsPunctuation: true });
    } catch {
      setListening(false);
      setMicError(t.micUnavailable);
    }
  };
  const stopListening = () => Speech?.stop();

  const chooseLang = (l: AiLang) => {
    setLang(l);
    setLangMenu(false);
    AsyncStorage.setItem(LANG_KEY, l).catch(() => {});
  };

  /** Drops the running question: its answer never shows, and the website stops working on it. */
  const cancelRun = useCallback(() => {
    runRef.current?.controller.abort();
    runRef.current = null;
    setBusy(false);
    setPartial("");
  }, []);
  // Leaving the screen or changing club stops the answer too.
  useEffect(() => cancelRun, [cancelRun, chatKey]);

  const stopAnswer = () => {
    const run = runRef.current;
    if (!run) return;
    cancelRun();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setMessages((m) => [...m, { role: "assistant", text: "", error: true, stopped: true, retry: run.question }]);
  };

  const newChat = () => {
    cancelRun();
    setMessages([]);
    setInput("");
    AsyncStorage.removeItem(chatKey).catch(() => {});
  };

  const ask = useCallback(
    async (text: string) => {
      const question = text.trim().slice(0, MAX);
      if (!question || busy || !club?.name) return;
      if (listening) Speech?.abort();
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      Keyboard.dismiss(); // so the answer has the whole screen
      setInput("");
      setStoryQuestion(null);
      const kept = messages.filter((m) => !m.error);
      // A stopped question stays on screen; asking it again must not show it twice.
      const last = kept[kept.length - 1];
      if (last?.role === "user" && last.text === question) kept.pop();
      const earlier = kept.slice(-SEND_HISTORY);
      const history: AiMessage[] = [...earlier.map(({ role, text: tx }) => ({ role, text: tx })), { role: "user", text: question }];
      setMessages([...kept, { role: "user", text: question }]);
      const run = { controller: new AbortController(), question };
      runRef.current = run;
      setBusy(true);
      try {
        const res = await askScorecardAi(club.name, history, lang, run.controller.signal, (text) => {
          if (runRef.current === run) setPartial(text);
        });
        if (runRef.current !== run) return; // stopped, or a new chat was started
        setMessages((m) => [...m, { role: "assistant", text: res.answer, queries: res.queries, charts: res.charts }]);
      } catch (e) {
        if (runRef.current !== run) return;
        const status = e instanceof StatsApiError ? e.status : 0;
        const msg = status === 429 ? t.errLimit : status === 503 ? t.errSetup : e instanceof Error && e.message ? e.message : t.errGeneric;
        // Drop the unanswered question; the error offers to send it again.
        setMessages((m) => [...m.slice(0, -1), { role: "assistant", text: msg, error: true, retry: question }]);
      } finally {
        if (runRef.current === run) {
          runRef.current = null;
          setBusy(false);
          setPartial("");
        }
      }
    },
    [busy, club?.name, lang, listening, messages, t],
  );

  const empty = messages.length === 0 && !busy;
  const canSend = !!input.trim() && !busy;
  // Room under the text box. The app draws edge to edge, so the window does
  // not shrink for the keyboard: we leave the space ourselves.
  // Android reports the keyboard height without the navigation bar under it,
  // so add that back; iOS reports the full height from the screen's bottom.
  const bottomGap = keyboardOpen
    ? keyboard + (Platform.OS === "android" ? insets.bottom : 0) + 8
    : Math.max(insets.bottom, 8) + 4;
  const langShort = LANGS.find((l) => l.id === lang)?.short ?? "Auto";

  const suggestions = storyQuestion ? [storyQuestion, ...t.suggestions.slice(0, 2)] : t.suggestions;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen
        options={{
          headerTitle: "ScoreCard AI",
          headerRight: () => (
            <View style={styles.headerRight}>
              <Menu
                visible={langMenu}
                onDismiss={() => setLangMenu(false)}
                anchor={
                  <Pressable onPress={() => setLangMenu(true)} style={[styles.langPill, { borderColor: c.line }]} hitSlop={8} accessibilityLabel="Answer language">
                    <Ionicons name="language-outline" size={15} color={c.muted} />
                    <Text style={{ color: c.muted, fontSize: 13 }}>{langShort}</Text>
                  </Pressable>
                }
              >
                {LANGS.map((l) => (
                  <Menu.Item key={l.id} title={l.label} onPress={() => chooseLang(l.id)} leadingIcon={l.id === lang ? "check" : undefined} />
                ))}
              </Menu>
              {messages.length > 0 && (
                <TouchableOpacity onPress={newChat} hitSlop={10} accessibilityLabel="New chat" style={{ padding: 4 }}>
                  <Ionicons name="create-outline" size={22} color={c.text} />
                </TouchableOpacity>
              )}
            </View>
          ),
        }}
      />

      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={empty ? styles.emptyWrap : styles.chat}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        onContentSizeChange={() => !empty && scrollRef.current?.scrollToEnd({ animated: !partial })}
      >
        {empty ? (
          <View>
            <View style={[styles.badge, { backgroundColor: c.pill }]}>
              <Ionicons name="sparkles" size={20} color={c.text} />
            </View>
            <Text style={[styles.greeting, { color: c.text }]}>{t.greeting}</Text>
            <Text style={[styles.intro, { color: c.muted }]}>{t.intro}</Text>
            <View style={{ marginTop: 28 }}>
              {suggestions.map((s, i) => {
                const fromStory = storyQuestion !== null && i === 0;
                return (
                  <TouchableOpacity
                    key={s}
                    onPress={() => ask(s)}
                    activeOpacity={0.6}
                    style={[styles.suggestion, { borderColor: c.line, backgroundColor: fromStory ? c.pill : "transparent" }]}
                  >
                    <View style={{ flex: 1 }}>
                      {fromStory && <Text style={{ color: c.muted, fontSize: 11, marginBottom: 2 }}>{t.fromStory}</Text>}
                      <Text style={{ color: c.text, fontSize: 15 }} numberOfLines={2}>
                        {s}
                      </Text>
                    </View>
                    <Ionicons name="arrow-up-outline" size={16} color={c.faint} style={{ transform: [{ rotate: "45deg" }] }} />
                  </TouchableOpacity>
                );
              })}
            </View>
            <Text style={[styles.disclaimer, { color: c.faint }]}>{t.disclaimer}</Text>
          </View>
        ) : (
          <>
            {messages.map((m, i) =>
              m.role === "user" ? (
                <View key={i} style={{ alignItems: "flex-end" }}>
                  <View style={[styles.userPill, { backgroundColor: c.pill }]}>
                    <Text selectable style={{ color: c.text, fontSize: 16, lineHeight: 22 }}>
                      {m.text}
                    </Text>
                  </View>
                </View>
              ) : (
                <View key={i}>
                  {m.error ? (
                    <View>
                      <Text style={{ color: m.stopped ? c.muted : c.error, fontSize: 15, lineHeight: 22 }}>{m.stopped ? t.stopped : m.text}</Text>
                      {m.retry && (
                        <TouchableOpacity onPress={() => ask(m.retry!)} disabled={busy} style={[styles.retry, { borderColor: c.line }]}>
                          <Ionicons name="refresh" size={14} color={c.text} />
                          <Text style={{ color: c.text, fontSize: 13 }}>{t.retry}</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  ) : (
                    <AiMarkdown text={m.text} colors={{ text: c.text, muted: c.muted, line: c.line, codeBg: c.pill }} />
                  )}
                  {m.charts?.map((ch, j) => (
                    <AiChartView key={j} chart={ch} dark={dark} colors={{ line: c.line, muted: c.muted, bg: c.card }} />
                  ))}
                  {m.queries && m.queries.length > 0 && (
                    <SqlToggle queries={m.queries} label={t.showSql} hide={t.hideSql} color={c.faint} bg={c.pill} />
                  )}
                </View>
              ),
            )}
            {busy && !!partial && <AiMarkdown text={partial} colors={{ text: c.text, muted: c.muted, line: c.line, codeBg: c.pill }} />}
            {busy && !partial && <Thinking label={t.thinking} color={c.muted} />}
          </>
        )}
      </ScrollView>

      {/* Text box, always at the bottom. */}
      <View style={[styles.bottom, { paddingBottom: bottomGap, borderTopColor: empty ? "transparent" : c.line, backgroundColor: c.bg }]}>
        {!!micError && <Text style={[styles.micError, { color: c.error }]}>{micError}</Text>}
        <View style={[styles.field, { backgroundColor: c.field }]}>
          <TextInput
            ref={inputRef}
            value={input}
            onChangeText={(v) => setInput(v.slice(0, MAX))}
            placeholder={listening ? t.listening : t.placeholder}
            placeholderTextColor={c.faint}
            multiline
            style={[styles.input, { color: c.text }]}
            returnKeyType="send"
            submitBehavior="submit"
            onSubmitEditing={() => canSend && ask(input)}
            textAlignVertical="center"
          />
          {Speech && (
            <TouchableOpacity
              onPress={listening ? stopListening : startListening}
              disabled={busy}
              style={[styles.mic, listening && { backgroundColor: c.error }]}
              accessibilityLabel={listening ? t.micStop : t.micStart}
              accessibilityState={{ selected: listening }}
              hitSlop={6}
            >
              <Ionicons name={listening ? "stop" : "mic-outline"} size={listening ? 16 : 21} color={listening ? "#FFFFFF" : c.muted} />
            </TouchableOpacity>
          )}
          <TouchableOpacity
            onPress={busy ? stopAnswer : () => ask(input)}
            disabled={!busy && !canSend}
            style={[styles.send, { backgroundColor: busy || canSend ? c.send : c.line }]}
            accessibilityLabel={busy ? t.stop : "Send"}
            hitSlop={6}
          >
            <Ionicons name={busy ? "stop" : "arrow-up"} size={busy ? 16 : 19} color={busy || canSend ? c.sendIcon : c.faint} />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  headerRight: { flexDirection: "row", alignItems: "center", gap: 14 },
  langPill: { flexDirection: "row", alignItems: "center", gap: 5, borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  emptyWrap: { flexGrow: 1, justifyContent: "center", paddingHorizontal: 20, paddingVertical: 24 },
  badge: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", alignSelf: "center", marginBottom: 16 },
  greeting: { fontSize: 24, fontWeight: "600", textAlign: "center" },
  intro: { fontSize: 14, lineHeight: 20, textAlign: "center", marginTop: 6 },
  suggestion: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14, marginBottom: 10 },
  disclaimer: { fontSize: 11, textAlign: "center", marginTop: 14 },
  chat: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 24, gap: 22 },
  userPill: { maxWidth: "85%", borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9 },
  retry: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", marginTop: 10, borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  bottom: { paddingHorizontal: 12, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth },
  field: { flexDirection: "row", alignItems: "flex-end", borderRadius: 24, paddingLeft: 16, paddingRight: 6, paddingVertical: 6, minHeight: 48 },
  input: { flex: 1, fontSize: 16, lineHeight: 21, maxHeight: 120, paddingTop: 8, paddingBottom: 8, paddingRight: 8 },
  send: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  mic: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", marginRight: 4 },
  micError: { fontSize: 12, marginBottom: 6, marginHorizontal: 8 },
});
