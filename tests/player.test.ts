import { describe, expect, it } from "vitest";
import { formatTime, move } from "@/components/player/queue";
import { parseRange } from "@/lib/range";

describe("parseRange", () => {
  it("reads the forms browsers send", () => {
    expect(parseRange("bytes=0-", 100)).toEqual({ start: 0, end: 99 });
    expect(parseRange("bytes=10-19", 100)).toEqual({ start: 10, end: 19 });
    expect(parseRange("bytes=90-500", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 });
  });
  it("ignores missing or unknown ranges and rejects impossible ones", () => {
    expect(parseRange(null, 100)).toBeNull();
    expect(parseRange("items=1-2", 100)).toBeNull();
    expect(parseRange("bytes=100-", 100)).toBe("invalid");
    expect(parseRange("bytes=20-10", 100)).toBe("invalid");
  });
});

describe("queue", () => {
  it("wraps at both ends", () => {
    expect(move(2, 1, 3)).toBe(0);
    expect(move(0, -1, 3)).toBe(2);
    expect(move(0, 1, 0)).toBe(0);
  });
  it("formats time", () => {
    expect(formatTime(0)).toBe("00:00");
    expect(formatTime(75.9)).toBe("01:15");
    expect(formatTime(NaN)).toBe("00:00");
  });
});
