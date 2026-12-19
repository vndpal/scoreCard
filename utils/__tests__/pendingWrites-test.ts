import { STORAGE_ITEMS } from "@/constants/StorageItems";
import { getItem, setItem } from "@/utils/asyncStorage";
import {
  __observer,
  __resetPendingWrites,
  buildSnapshot,
  clearCarriedOverWrites,
  forgetPendingWrites,
  loadCarriedOverWrites,
  matchIdFromLabel,
  PendingSnapshot,
  PERSIST_DEBOUNCE_MS,
  setWriteContext,
  UNATTRIBUTED,
} from "@/utils/pendingWrites";

jest.mock("@/utils/asyncStorage", () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

const mockGetItem = getItem as jest.Mock;
const mockSetItem = setItem as jest.Mock;

beforeEach(() => {
  jest.useFakeTimers();
  __resetPendingWrites();
  mockGetItem.mockReset().mockResolvedValue(null);
  mockSetItem.mockReset().mockResolvedValue(undefined);
  jest.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** Lets the microtask queue drain so an async persist has reached setItem. */
const flush = () => Promise.resolve();

/** The snapshot most recently written to storage. */
const lastPersisted = (): PendingSnapshot =>
  mockSetItem.mock.calls[mockSetItem.mock.calls.length - 1][1];

describe("matchIdFromLabel", () => {
  it("reads the match id straight off a match document", () => {
    expect(matchIdFromLabel("update matches/abc123XYZ")).toBe("abc123XYZ");
  });

  it("reads it off an over document, which prefixes the id", () => {
    expect(matchIdFromLabel("create matchScores/abc123XYZ_team7_1_4")).toBe(
      "abc123XYZ"
    );
  });

  it("reads it off a ball, which is nested under the over", () => {
    expect(
      matchIdFromLabel("create matchScores/abc123XYZ_team7_1_4/balls/ball_3")
    ).toBe("abc123XYZ");
  });

  it("returns null for collections whose path does not name a match", () => {
    expect(matchIdFromLabel("update playerMatchStats/someDocId")).toBeNull();
    expect(matchIdFromLabel("update playerCareerStats/someDocId")).toBeNull();
    expect(matchIdFromLabel("create players/someDocId")).toBeNull();
  });
});

describe("attributing writes", () => {
  it("groups writes by the match named in the document path", async () => {
    __observer.onDispatch(1, "create matchScores/matchA_t1_1_1/balls/ball_1");
    __observer.onDispatch(2, "create matchScores/matchA_t1_1_1/balls/ball_2");
    __observer.onDispatch(3, "update matches/matchB");
    await flush();

    const snapshot = buildSnapshot();
    expect(snapshot.total).toBe(3);
    expect(
      snapshot.groups.find((g) => g.matchId === "matchA")?.entries
    ).toBe(2);
    expect(
      snapshot.groups.find((g) => g.matchId === "matchB")?.entries
    ).toBe(1);
  });

  it("falls back to the active match for paths that do not name one", () => {
    setWriteContext("matchA", "Strikers vs Titans");
    __observer.onDispatch(1, "update playerMatchStats/someDocId");

    const snapshot = buildSnapshot();
    expect(snapshot.groups).toHaveLength(1);
    expect(snapshot.groups[0]).toMatchObject({
      matchId: "matchA",
      title: "Strikers vs Titans",
      entries: 1,
    });
  });

  it("names a match whose first write was queued before the title was known", () => {
    // What creating a match offline looks like: the match document is written,
    // and only then does the screen that knows the team names load.
    __observer.onDispatch(1, "create matches/matchA");
    expect(buildSnapshot().groups[0].title).toBe("Match in progress");

    setWriteContext("matchA", "Strikers vs Titans");

    expect(buildSnapshot().groups[0].title).toBe("Strikers vs Titans");
  });

  it("buckets writes made with no match in play separately", () => {
    __observer.onDispatch(1, "create players/somePlayer");

    expect(buildSnapshot().groups[0].matchId).toBe(UNATTRIBUTED);
  });

  it("decrements the right group when a write is acknowledged", async () => {
    __observer.onDispatch(1, "create matchScores/matchA_t1_1_1/balls/ball_1");
    __observer.onDispatch(2, "update matches/matchB");
    __observer.onSettle(1);
    await flush();

    const snapshot = buildSnapshot();
    expect(snapshot.total).toBe(1);
    expect(snapshot.groups.map((g) => g.matchId)).toEqual(["matchB"]);
  });

  it("ignores an acknowledgement for a write it never saw dispatched", () => {
    __observer.onDispatch(1, "update matches/matchA");
    __observer.onSettle(99);

    expect(buildSnapshot().total).toBe(1);
  });
});

describe("persistence", () => {
  it("records the first write of a backlog immediately", async () => {
    __observer.onDispatch(1, "update matches/matchA");
    await flush();

    expect(mockSetItem).toHaveBeenCalledTimes(1);
    expect(mockSetItem.mock.calls[0][0]).toBe(STORAGE_ITEMS.PENDING_WRITES);
    expect(lastPersisted().total).toBe(1);
  });

  it("batches the writes that follow rather than storing each one", async () => {
    __observer.onDispatch(1, "update matches/matchA");
    await flush();
    mockSetItem.mockClear();

    __observer.onDispatch(2, "update matches/matchA");
    __observer.onDispatch(3, "update matches/matchA");
    __observer.onDispatch(4, "update matches/matchA");
    await flush();
    expect(mockSetItem).not.toHaveBeenCalled();

    jest.advanceTimersByTime(PERSIST_DEBOUNCE_MS);
    await flush();
    expect(mockSetItem).toHaveBeenCalledTimes(1);
    expect(lastPersisted().total).toBe(4);
  });

  it("records an empty backlog immediately once everything is acknowledged", async () => {
    __observer.onDispatch(1, "update matches/matchA");
    __observer.onDispatch(2, "update matches/matchA");
    await flush();
    mockSetItem.mockClear();

    __observer.onSettle(1);
    __observer.onSettle(2);
    await flush();

    // The last acknowledgement must not wait on the debounce: a launch a second
    // later would otherwise ask about entries that are already on the server.
    expect(mockSetItem).toHaveBeenCalled();
    expect(lastPersisted().total).toBe(0);
  });
});

describe("carried-over writes from a previous session", () => {
  const stored: PendingSnapshot = {
    version: 1,
    total: 812,
    groups: [
      {
        matchId: "matchA",
        title: "Strikers vs Titans",
        entries: 812,
        since: 1_000,
      },
    ],
    savedAt: 2_000,
  };

  it("returns what the previous session left behind", async () => {
    mockGetItem.mockResolvedValue(stored);

    await expect(loadCarriedOverWrites()).resolves.toEqual(stored);
  });

  it("treats an empty record as nothing to ask about", async () => {
    mockGetItem.mockResolvedValue({ ...stored, total: 0, groups: [] });

    await expect(loadCarriedOverWrites()).resolves.toBeNull();
  });

  it("treats an unreadable record as nothing to ask about", async () => {
    mockGetItem.mockRejectedValue(new Error("storage unavailable"));

    await expect(loadCarriedOverWrites()).resolves.toBeNull();
  });

  it("counts carried-over entries alongside new ones for the same match", async () => {
    mockGetItem.mockResolvedValue(stored);
    await loadCarriedOverWrites();

    __observer.onDispatch(1, "update matches/matchA");

    const snapshot = buildSnapshot();
    expect(snapshot.total).toBe(813);
    expect(snapshot.groups).toHaveLength(1);
    expect(snapshot.groups[0].title).toBe("Strikers vs Titans");
    // The oldest entry in the group dates it, not the newest.
    expect(snapshot.groups[0].since).toBe(1_000);
  });

  it("keeps the carried-over count while this session's writes drain", async () => {
    mockGetItem.mockResolvedValue(stored);
    await loadCarriedOverWrites();

    __observer.onDispatch(1, "update matches/matchA");
    __observer.onSettle(1);

    // Replayed writes never pass back through trackWrite, so acknowledging a new
    // one says nothing about the 812 still queued from before.
    expect(buildSnapshot().total).toBe(812);
  });

  it("clears them only when told the queue has drained", async () => {
    mockGetItem.mockResolvedValue(stored);
    await loadCarriedOverWrites();

    await clearCarriedOverWrites();

    expect(buildSnapshot().total).toBe(0);
    expect(lastPersisted().total).toBe(0);
  });

  it("forgets everything when the queue itself is discarded", async () => {
    mockGetItem.mockResolvedValue(stored);
    await loadCarriedOverWrites();
    __observer.onDispatch(1, "update matches/matchB");

    await forgetPendingWrites();

    expect(buildSnapshot().total).toBe(0);
    expect(lastPersisted().total).toBe(0);
  });
});

describe("snapshot ordering", () => {
  it("lists the longest-waiting match first", async () => {
    const now = jest.spyOn(Date, "now");
    now.mockReturnValue(5_000);
    __observer.onDispatch(1, "update matches/newer");
    now.mockReturnValue(1_000);
    __observer.onDispatch(2, "update matches/older");
    await flush();

    expect(buildSnapshot().groups.map((g) => g.matchId)).toEqual([
      "older",
      "newer",
    ]);
  });
});
