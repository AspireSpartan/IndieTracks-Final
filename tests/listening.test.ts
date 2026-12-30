import { afterEach, describe, expect, it, vi } from "vitest";
import { hear, skip, startListening } from "@/components/player/listening";
import { reportPlay } from "@/components/player/report-play";

const TODAY = "2026-12-30";

/** Feeds a series of playback positions to `hear`; returns the call that counted, or null. */
function play(positions: number[], duration: number, day = TODAY) {
  const listening = startListening("track-1");
  const results: boolean[] = [];
  for (const currentTime of positions) {
    results.push(hear(listening, { currentTime, duration, seeking: false }, day));
  }
  return { listening, results };
}

describe("hear", () => {
  it("adds small steps and returns true once, at 30 seconds", () => {
    // Positions every 0.25 seconds from 0 to 31.
    const positions = Array.from({ length: 125 }, (_, i) => i * 0.25);
    const { listening, results } = play(positions, 300);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(results[results.indexOf(true)]).toBe(true);
    expect(positions[results.indexOf(true)]).toBe(30);
    expect(listening.counted).toBe(true);
  });

  it("makes a 12-second track due at 10.8 seconds", () => {
    const positions = [0, 10.5, 10.8];
    const { results } = play(positions, 12);
    expect(results).toEqual([false, false, true]);
  });

  it("adds nothing for a jump after skip", () => {
    const listening = startListening("track-1");
    hear(listening, { currentTime: 1, duration: 300, seeking: false }, TODAY);
    skip(listening);
    hear(listening, { currentTime: 200, duration: 300, seeking: false }, TODAY);
    expect(listening.heard).toBeCloseTo(0, 5);
    expect(listening.counted).toBe(false);
  });

  it("adds nothing while seeking", () => {
    const listening = startListening("track-1");
    hear(listening, { currentTime: 1, duration: 300, seeking: false }, TODAY);
    hear(listening, { currentTime: 150, duration: 300, seeking: true }, TODAY);
    expect(listening.heard).toBeCloseTo(0, 5);
  });

  it("adds nothing when time goes backwards, but keeps what was heard", () => {
    const listening = startListening("track-1");
    hear(listening, { currentTime: 0, duration: 300, seeking: false }, TODAY);
    hear(listening, { currentTime: 10, duration: 300, seeking: false }, TODAY);
    hear(listening, { currentTime: 0, duration: 300, seeking: false }, TODAY);
    expect(listening.heard).toBeCloseTo(10, 5);
    hear(listening, { currentTime: 5, duration: 300, seeking: false }, TODAY);
    expect(listening.heard).toBeCloseTo(15, 5);
  });

  it("returns false on more loops the same day after it was due", () => {
    const listening = startListening("track-1");
    const positions = [0, 12, 12, 0, 12];
    const results = positions.map((currentTime) => hear(listening, { currentTime, duration: 12, seeking: false }, TODAY));
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("starts again from 0 on a new day and can be due again", () => {
    const listening = startListening("track-1");
    for (const currentTime of [0, 12]) hear(listening, { currentTime, duration: 12, seeking: false }, TODAY);
    expect(listening.counted).toBe(true);

    const next = "2026-12-31";
    expect(hear(listening, { currentTime: 0, duration: 12, seeking: false }, next)).toBe(false);
    expect(listening.heard).toBeCloseTo(0, 5);
    expect(listening.counted).toBe(false);
    expect(hear(listening, { currentTime: 12, duration: 12, seeking: false }, next)).toBe(true);
  });

  it("is never due when the duration is NaN", () => {
    const positions = [0, 5, 60, 600];
    const { results } = play(positions, Number.NaN);
    expect(results.every((r) => r === false)).toBe(true);
  });

  it("is never due before the duration is known", () => {
    const positions = [0, 5, 60];
    const { results } = play(positions, 0);
    expect(results.every((r) => r === false)).toBe(true);
  });
});

describe("reportPlay", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubFetch(...statuses: number[]) {
    const fetchMock = vi.fn();
    for (const status of statuses) fetchMock.mockResolvedValueOnce(new Response(null, { status }));
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("sends one POST on 204", async () => {
    const fetchMock = stubFetch(204);
    await reportPlay("track-1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/tracks/track-1/play");
    expect(init).toMatchObject({ method: "POST", keepalive: true });
  });

  it("encodes the track id the way the stream address does", async () => {
    const fetchMock = stubFetch(204);
    await reportPlay("a b/c");
    expect(fetchMock.mock.calls[0][0]).toBe("/api/tracks/a%20b%2Fc/play");
  });

  it("sends exactly one more request on 202, even when that also answers 202", async () => {
    const fetchMock = stubFetch(202, 202);
    await reportPlay("track-1");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("swallows a 404", async () => {
    stubFetch(404);
    await expect(reportPlay("track-1")).resolves.toBeUndefined();
  });

  it("swallows a network error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    await expect(reportPlay("track-1")).resolves.toBeUndefined();
  });
});
