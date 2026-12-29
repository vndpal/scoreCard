jest.mock("@react-native-async-storage/async-storage", () => ({ __esModule: true, default: {} }));
jest.mock("expo/fetch", () => ({ fetch: jest.fn() }));

import { readAiStream } from "../statsApi";

/** A reply cut into pieces of `size` bytes, as a slow network would. */
function reader(events: object[], size: number) {
  const bytes = new TextEncoder().encode(events.map((e) => JSON.stringify(e) + "\n").join(""));
  let at = 0;
  return {
    async read() {
      if (at >= bytes.length) return { done: true };
      const value = bytes.slice(at, (at += size));
      return { done: false, value };
    },
  };
}

describe("readAiStream", () => {
  it("shows the answer as it grows, starts over on reset, and returns the finished one", async () => {
    const seen: string[] = [];
    // 5 bytes at a time also splits the Hindi letters.
    const res = await readAiStream(
      reader([{ type: "text", text: "गलत" }, { type: "reset" }, { type: "text", text: "मुस्सा " }, { type: "text", text: "836" }, { type: "done", answer: "मुस्सा 836", queries: ["q"], charts: [] }], 5),
      (t) => seen.push(t),
    );
    expect(seen).toEqual(["गलत", "", "मुस्सा ", "मुस्सा 836"]);
    expect(res).toEqual({ answer: "मुस्सा 836", queries: ["q"], charts: [] });
  });

  it("fails with the website's message", async () => {
    await expect(readAiStream(reader([{ type: "error", error: "Busy" }], 100), () => {})).rejects.toThrow("Busy");
  });

  it("fails when the answer is cut off", async () => {
    await expect(readAiStream(reader([{ type: "text", text: "Half" }], 100), () => {})).rejects.toThrow("cut off");
  });
});
