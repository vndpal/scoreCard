// Talks to the ScoreCard Stats website (score-scard-stats.vercel.app), which
// computes Year in Review and runs ScoreCard AI. Changes made on the website
// show up in the app without an app update.
//
// Auth: the website logs a club in by its name. With `app: true` it returns a
// signed token (valid 7 days), which we send as `Authorization: Bearer`.
// On a 401 we log in again once and retry.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { fetch as streamingFetch } from "expo/fetch";

export const STATS_SITE = "https://score-scard-stats.vercel.app";

// AsyncStorage for now so no new native module (and no new build) is needed.
// Move to expo-secure-store with the next native build.
const TOKEN_KEY = "statsSiteToken";

export class StatsApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function readError(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json();
    return typeof data?.error === "string" ? data.error : fallback;
  } catch {
    return fallback;
  }
}

/** Logs the club in on the website and keeps the token. */
export async function loginToStats(clubName: string): Promise<string> {
  const res = await fetch(`${STATS_SITE}/api/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ clubName, app: true }),
  });
  if (!res.ok) throw new StatsApiError(await readError(res, "Could not sign in to ScoreCard Stats."), res.status);
  const data = await res.json();
  if (!data?.token) throw new StatsApiError("Could not sign in to ScoreCard Stats.", 500);
  await AsyncStorage.setItem(TOKEN_KEY, data.token);
  return data.token as string;
}

export async function clearStatsToken(): Promise<void> {
  await AsyncStorage.removeItem(TOKEN_KEY);
}

/** fetch with the club token; logs in again once if the token has expired. */
async function authedFetch(clubName: string, path: string, init: RequestInit = {}, timeoutMs = 30000): Promise<Response> {
  const call = async (token: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(`${STATS_SITE}${path}`, {
        ...init,
        signal: controller.signal,
        headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` },
      });
    } finally {
      clearTimeout(timer);
    }
  };
  let token = (await AsyncStorage.getItem(TOKEN_KEY)) ?? (await loginToStats(clubName));
  let res = await call(token);
  if (res.status === 401) {
    token = await loginToStats(clubName);
    res = await call(token);
  }
  return res;
}

export interface YearInReviewLink {
  url: string;
  shareUrl: string;
  year: number;
  expiresAt: string;
}

/**
 * The address of the club's Year in Review, to open in a WebView.
 * `p`: a player id for that player's story, "club" for the club's season,
 * or nothing for the name list.
 */
export async function getYearInReviewLink(clubName: string, p?: string): Promise<YearInReviewLink> {
  const res = await authedFetch(clubName, `/api/year-in-review/link${p ? `?p=${encodeURIComponent(p)}` : ""}`);
  if (!res.ok) throw new StatsApiError(await readError(res, "Could not open the Year in Review."), res.status);
  return res.json();
}

export type AiLang = "auto" | "en" | "hi" | "mr";
export interface AiMessage {
  role: "user" | "assistant";
  text: string;
}
/** A chart the AI drew. `path` is a website page that draws it (shown in a WebView). */
export interface AiChart {
  type: "line" | "bar";
  title: string;
  labels: string[];
  series: { name: string; values: (number | null)[] }[];
  unit?: string;
  path: string;
}
export interface AiAnswer {
  answer: string;
  queries: string[];
  charts: AiChart[];
}

/** Turns the website's finished answer into what the screen needs. */
function toAnswer(data: any): AiAnswer {
  const charts: AiChart[] = Array.isArray(data?.charts)
    ? data.charts.filter((c: AiChart) => c && typeof c.path === "string" && c.path.startsWith("/ai/chart?"))
    : [];
  return { answer: String(data?.answer ?? ""), queries: Array.isArray(data?.queries) ? data.queries : [], charts };
}

/**
 * Reads an answer that arrives as it is written: one JSON event per line.
 * "text" adds a piece, "reset" drops the pieces so far (a new version
 * follows), "done" is the finished answer and "error" means it failed.
 */
export async function readAiStream(
  chunks: { read(): Promise<{ done: boolean; value?: Uint8Array }> },
  onText: (text: string) => void,
): Promise<AiAnswer> {
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  for (;;) {
    const { done, value } = await chunks.read();
    if (done) throw new StatsApiError("The answer was cut off. Please try again.", 0);
    buffer += decoder.decode(value as any, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line) continue;
      const event = JSON.parse(line);
      if (event.type === "text") onText((text += event.text));
      else if (event.type === "reset") onText((text = ""));
      else if (event.type === "done") return toAnswer(event);
      else if (event.type === "error") throw new StatsApiError(event.error || "Something went wrong. Please try again.", 502);
    }
  }
}

/**
 * Asks ScoreCard AI. Answers can take close to a minute when the AI is busy.
 * `onText` gets the answer so far while it is being written ("" when it
 * starts over). Aborting `signal` ends the request, and the website stops
 * working on it.
 */
export async function askScorecardAi(
  clubName: string,
  messages: AiMessage[],
  lang: AiLang,
  signal?: AbortSignal,
  onText: (text: string) => void = () => {},
): Promise<AiAnswer> {
  // The time limit and the stop button cover the whole answer, not only its start.
  const controller = new AbortController();
  const stop = () => controller.abort();
  const timer = setTimeout(stop, 65000);
  if (signal?.aborted) stop();
  signal?.addEventListener("abort", stop);
  try {
    // React Native's own fetch only gives the whole reply at the end; Expo's streams it.
    const call = (token: string) =>
      streamingFetch(`${STATS_SITE}/api/ai/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ messages, lang, stream: true }),
        signal: controller.signal,
      });
    let res = await call((await AsyncStorage.getItem(TOKEN_KEY)) ?? (await loginToStats(clubName)));
    if (res.status === 401) res = await call(await loginToStats(clubName));
    if (!res.ok) throw new StatsApiError(await readError(res as unknown as Response, "Something went wrong. Please try again."), res.status);
    if (!(res.headers.get("content-type") ?? "").includes("ndjson") || !res.body) return toAnswer(await res.json());
    return await readAiStream(res.body.getReader(), onText);
  } catch (e) {
    if (e instanceof StatsApiError) throw e;
    throw new StatsApiError("No answer came back. Check your internet and try again.", 0);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}
