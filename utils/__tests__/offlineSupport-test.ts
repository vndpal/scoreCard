import {
  __resetSyncState,
  clearFailedWrites,
  getSyncState,
  PENDING_WARNING_THRESHOLD,
  ReadTimeoutError,
  readWithCacheFallback,
  subscribeToSyncState,
  trackWrite,
  withTimeout,
} from "@/utils/offlineSupport";

// The fallback and failure paths log by design; keep the test output readable.
beforeEach(() => {
  __resetSyncState();
  jest.spyOn(console, "warn").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

const never = <T,>(): Promise<T> => new Promise<T>(() => {});

/** Lets the microtask queue drain so a settled promise's handlers have run. */
const flush = () => new Promise((resolve) => setImmediate(resolve));

describe("withTimeout", () => {
  it("passes through a value that arrives in time", async () => {
    await expect(withTimeout(Promise.resolve("ok"), 50)).resolves.toBe("ok");
  });

  it("rejects with ReadTimeoutError when the operation stalls", async () => {
    await expect(withTimeout(never<string>(), 10)).rejects.toBeInstanceOf(
      ReadTimeoutError
    );
  });

  it("passes the original error through rather than masking it", async () => {
    const boom = new Error("permission-denied");
    await expect(withTimeout(Promise.reject(boom), 50)).rejects.toBe(boom);
  });
});

describe("readWithCacheFallback", () => {
  it("uses the server result and never touches the cache when it responds", async () => {
    const fromCache = jest.fn();
    await expect(
      readWithCacheFallback(async () => "server", fromCache, 50)
    ).resolves.toBe("server");
    expect(fromCache).not.toHaveBeenCalled();
  });

  // The whole point of the change: a stalled read must not hang the screen.
  it("falls back to the cache when the server does not answer in time", async () => {
    await expect(
      readWithCacheFallback(never<string>, async () => "cached", 10)
    ).resolves.toBe("cached");
  });

  it("falls back to the cache when the server read fails outright", async () => {
    await expect(
      readWithCacheFallback(
        async () => {
          throw new Error("unavailable");
        },
        async () => "cached",
        50
      )
    ).resolves.toBe("cached");
  });

  it("surfaces the cache error when neither source can answer", async () => {
    const cacheError = new Error("not cached");
    await expect(
      readWithCacheFallback(
        never<string>,
        async () => {
          throw cacheError;
        },
        10
      )
    ).rejects.toBe(cacheError);
  });
});

describe("trackWrite", () => {
  it("counts a write as pending until the server acknowledges it", async () => {
    let ack: () => void = () => {};
    trackWrite(new Promise<void>((resolve) => (ack = resolve)), "create x");

    expect(getSyncState()).toMatchObject({ pending: 1, failed: 0 });

    ack();
    await flush();

    expect(getSyncState()).toMatchObject({ pending: 0, failed: 0 });
  });

  it("moves a rejected write from pending to failed", async () => {
    trackWrite(Promise.reject(new Error("denied")), "update x");
    expect(getSyncState()).toMatchObject({ pending: 1, failed: 0 });

    await flush();

    expect(getSyncState()).toMatchObject({ pending: 0, failed: 1 });
  });

  it("tracks concurrent writes independently", async () => {
    let ackA: () => void = () => {};
    let ackB: () => void = () => {};
    trackWrite(new Promise<void>((resolve) => (ackA = resolve)), "a");
    trackWrite(new Promise<void>((resolve) => (ackB = resolve)), "b");
    trackWrite(Promise.reject(new Error("denied")), "c");

    expect(getSyncState().pending).toBe(3);

    ackA();
    await flush();
    expect(getSyncState()).toMatchObject({ pending: 1, failed: 1 });

    ackB();
    await flush();
    expect(getSyncState()).toMatchObject({ pending: 0, failed: 1 });
  });

  it("clears the failed count on request", async () => {
    trackWrite(Promise.reject(new Error("denied")), "x");
    await flush();
    expect(getSyncState().failed).toBe(1);

    clearFailedWrites();
    expect(getSyncState()).toMatchObject({ pending: 0, failed: 0 });
  });

  it("does not flag a warning below the threshold", () => {
    for (let i = 0; i < 10; i++) {
      trackWrite(never<void>(), "x");
    }
    expect(getSyncState().warned).toBe(false);
  });

  it("flags a warning once the backlog passes the threshold", () => {
    for (let i = 0; i <= PENDING_WARNING_THRESHOLD; i++) {
      trackWrite(never<void>(), "x");
    }
    expect(getSyncState().warned).toBe(true);
  });
});

describe("subscribeToSyncState", () => {
  it("fires immediately with the current state", () => {
    const listener = jest.fn();
    subscribeToSyncState(listener);
    expect(listener).toHaveBeenCalledWith({
      pending: 0,
      failed: 0,
      warned: false,
    });
  });

  it("notifies on every transition", async () => {
    const listener = jest.fn();
    subscribeToSyncState(listener);
    listener.mockClear();

    let ack: () => void = () => {};
    trackWrite(new Promise<void>((resolve) => (ack = resolve)), "x");
    expect(listener).toHaveBeenLastCalledWith(
      expect.objectContaining({ pending: 1 })
    );

    ack();
    await flush();
    expect(listener).toHaveBeenLastCalledWith(
      expect.objectContaining({ pending: 0 })
    );
  });

  it("stops notifying once unsubscribed", async () => {
    const listener = jest.fn();
    const unsubscribe = subscribeToSyncState(listener);
    unsubscribe();
    listener.mockClear();

    trackWrite(Promise.resolve(), "x");
    await flush();

    expect(listener).not.toHaveBeenCalled();
  });
});
