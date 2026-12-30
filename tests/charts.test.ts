import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAllTimeChart, getRecentChart } from "@/lib/charts";
import { windowStart } from "@/lib/play-rules";
import { matches } from "./fake-where";

type Row = Record<string, unknown>;
type Direction = "asc" | "desc";

// A small track table and play table that honour where, orderBy and take, so a missing filter shows.
const { db, prisma } = vi.hoisted(() => {
  const db = { tracks: [] as Record<string, unknown>[], plays: [] as { trackId: string; day: Date }[] };
  const prisma = { track: { findMany: vi.fn() }, play: { groupBy: vi.fn() } };
  return { db, prisma };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma }));

const directed = (x: number | string, y: number | string, direction: Direction) =>
  x === y ? 0 : (x < y ? -1 : 1) * (direction === "asc" ? 1 : -1);

function trackFindMany({ where, select, orderBy = [], take }: Row) {
  // `id: { in }` is read here: the shared fake only knows the filters the public rules need.
  const { id, ...rest } = where as { id?: { in: string[] } } & Row;
  const found = db.tracks
    .filter((row) => (!id || id.in.includes(row.id as string)) && matches(row, rest))
    .sort((a, b) => {
      for (const order of [orderBy].flat() as Record<string, Direction>[]) {
        const [[key, direction]] = Object.entries(order);
        // valueOf, so two dates with the same time are equal.
        const result = directed((a[key] as Date).valueOf() as number, (b[key] as Date).valueOf() as number, direction);
        if (result !== 0) return result;
      }
      return 0;
    })
    .slice(0, take as number | undefined);
  return found.map((row) => Object.fromEntries(Object.keys(select as Row).map((key) => [key, row[key]])));
}

type Group = { trackId: string; _count: { trackId: number } };
type GroupOrder = { trackId?: Direction; _count?: { trackId: Direction } };

// Counts play rows per track, the one grouping the code asks for.
function playGroupBy({ by, where, _count, orderBy = [], take }: Row) {
  expect({ by, _count }).toEqual({ by: ["trackId"], _count: { trackId: true } });
  const counts = new Map<string, number>();
  for (const play of db.plays) {
    const track = db.tracks.find((each) => each.id === play.trackId)!;
    if (matches({ ...play, track }, where as object)) counts.set(play.trackId, (counts.get(play.trackId) ?? 0) + 1);
  }
  const rows: Group[] = [...counts].map(([trackId, count]) => ({ trackId, _count: { trackId: count } }));
  rows.sort((a, b) => {
    for (const order of [orderBy].flat() as GroupOrder[]) {
      const result = order._count
        ? directed(a._count.trackId, b._count.trackId, order._count.trackId)
        : directed(a.trackId, b.trackId, order.trackId!);
      if (result !== 0) return result;
    }
    return 0;
  });
  return rows.slice(0, take as number | undefined);
}

const active = { status: "ACTIVE", producerProfile: { id: "profile-1", status: "APPROVED" } };
const NOT_PUBLIC: [string, Row][] = [
  ["a draft", { status: "DRAFT" }],
  ["a removed track", { status: "REMOVED" }],
  ["a suspended producer's track", { producer: { ...active, status: "SUSPENDED" } }],
  ["an unapproved producer's track", { producer: { ...active, producerProfile: { status: "PENDING" } } }],
  ["a track of a producer with no profile", { producer: { ...active, producerProfile: null } }],
];

function add(id: string, fields: Row = {}) {
  db.tracks.push({
    id,
    title: `Track ${id}`,
    artist: "Artist",
    label: null,
    bpm: 120,
    musicalKey: null,
    isExclusive: false,
    coverPath: `covers/${id}.jpg`,
    playCount: 1,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    status: "PUBLISHED",
    producer: active,
    ...fields,
  });
}

/** `count` play rows for one track, all on the Manila date `day`. */
function played(trackId: string, count: number, day = "2026-12-30") {
  for (let i = 0; i < count; i++) db.plays.push({ trackId, day: new Date(day) });
}

const ids = (tracks: { id: string }[]) => tracks.map((track) => track.id);
/** 01, 02, ... so that ids sort the same way as the numbers. */
const numbered = (count: number) => Array.from({ length: count }, (_, i) => String(i + 1).padStart(2, "0"));

// 20:00 on 30 December in Manila.
const NOW = new Date("2026-12-30T12:00:00Z");

beforeEach(() => {
  db.tracks = [];
  db.plays = [];
  prisma.track.findMany.mockImplementation(async (query: Row) => trackFindMany(query));
  prisma.play.groupBy.mockImplementation(async (query: Row) => playGroupBy(query));
});

describe("windowStart", () => {
  it.each([
    // 23:59:59 on 30 December in Manila.
    ["2026-12-30T15:59:59Z", 7, "2026-12-24"],
    // Midnight, 31 December in Manila, while UTC is still on the 30th.
    ["2026-12-30T16:00:00Z", 7, "2026-12-25"],
    ["2026-12-30T15:59:59Z", 30, "2026-12-01"],
    ["2026-12-30T15:59:59Z", 1, "2026-12-30"],
    ["2026-12-30T16:00:00Z", 1, "2026-12-31"],
  ])("at %s, %i days start on %s", (now, days, first) => {
    expect(windowStart(new Date(now), days)).toEqual(new Date(`${first}T00:00:00.000Z`));
  });
});

describe("getAllTimeChart", () => {
  it("puts the most played first and leaves out tracks with no plays", async () => {
    add("few", { playCount: 2 });
    add("none", { playCount: 0 });
    add("most", { playCount: 9 });
    add("some", { playCount: 5 });
    expect(ids(await getAllTimeChart())).toEqual(["most", "some", "few"]);
  });

  it("orders equal plays by newest upload, then id", async () => {
    add("a-old", { createdAt: new Date("2026-02-01T00:00:00Z") });
    add("b-twin", { createdAt: new Date("2026-03-01T00:00:00Z") });
    add("c-twin", { createdAt: new Date("2026-03-01T00:00:00Z") });
    add("a-new", { createdAt: new Date("2026-04-01T00:00:00Z") });
    expect(ids(await getAllTimeChart())).toEqual(["a-new", "c-twin", "b-twin", "a-old"]);
  });

  it("lists at most 50", async () => {
    numbered(51).forEach((id, i) => add(id, { playCount: i + 1 }));
    const chart = await getAllTimeChart();
    expect(ids(chart)).toEqual(numbered(51).slice(1).reverse());
  });

  it.each(NOT_PUBLIC)("leaves out %s without losing a place", async (_, fields) => {
    numbered(50).forEach((id) => add(id));
    add("hidden", { playCount: 100, ...fields });
    const chart = await getAllTimeChart();
    expect(chart).toHaveLength(50);
    expect(ids(chart)).not.toContain("hidden");
  });

  it("sends only the card fields", async () => {
    add("a");
    const [card] = await getAllTimeChart();
    expect(Object.keys(card).sort()).toEqual(["artist", "artistId", "bpm", "coverUrl", "id", "isExclusive", "label", "musicalKey", "title"]);
  });

  it("is empty when nothing was played", async () => {
    add("a", { playCount: 0 });
    expect(await getAllTimeChart()).toEqual([]);
  });
});

describe("getRecentChart", () => {
  it("ranks by the plays in the window, not by all-time plays", async () => {
    add("old-hit", { playCount: 900 });
    add("rising", { playCount: 3 });
    add("steady", { playCount: 50 });
    played("old-hit", 1);
    played("old-hit", 10, "2026-10-01");
    played("rising", 3, "2026-12-28");
    played("steady", 2, "2026-12-29");
    expect(ids(await getRecentChart(7, NOW))).toEqual(["rising", "steady", "old-hit"]);
  });

  it("orders equal plays by all-time plays, then newest upload, then id", async () => {
    add("z-least", { playCount: 1, createdAt: new Date("2026-05-01T00:00:00Z") });
    add("a-popular", { playCount: 8 });
    add("b-old", { playCount: 4, createdAt: new Date("2026-02-01T00:00:00Z") });
    add("c-twin", { playCount: 4, createdAt: new Date("2026-03-01T00:00:00Z") });
    add("d-twin", { playCount: 4, createdAt: new Date("2026-03-01T00:00:00Z") });
    for (const id of ["z-least", "a-popular", "b-old", "c-twin", "d-twin"]) played(id, 2);
    expect(ids(await getRecentChart(7, NOW))).toEqual(["a-popular", "d-twin", "c-twin", "b-old", "z-least"]);
  });

  // 00:30 on 31 December in Manila: the window has moved on, though UTC is still on the 30th.
  it.each([
    [7, "2026-12-25", "2026-12-24"],
    [30, "2026-12-02", "2026-12-01"],
  ])("counts the first of %i days (%s) and not the day before (%s)", async (days, first, before) => {
    add("first-day");
    add("day-before");
    played("first-day", 1, first);
    played("day-before", 1, before);
    expect(ids(await getRecentChart(days, new Date("2026-12-30T16:30:00Z")))).toEqual(["first-day"]);
  });

  it("lists at most 50, the most played ones", async () => {
    numbered(51).forEach((id, i) => {
      add(id);
      played(id, i + 1);
    });
    expect(ids(await getRecentChart(7, NOW))).toEqual(numbered(51).slice(1).reverse());
  });

  it.each(NOT_PUBLIC)("leaves out %s without losing a place", async (_, fields) => {
    numbered(50).forEach((id) => {
      add(id);
      played(id, 1);
    });
    add("hidden", fields);
    played("hidden", 9);
    const chart = await getRecentChart(7, NOW);
    expect(chart).toHaveLength(50);
    expect(ids(chart)).not.toContain("hidden");
  });

  it("sends only the card fields", async () => {
    add("a");
    played("a", 1);
    const [card] = await getRecentChart(7, NOW);
    expect(Object.keys(card).sort()).toEqual(["artist", "artistId", "bpm", "coverUrl", "id", "isExclusive", "label", "musicalKey", "title"]);
  });

  it("is empty when nothing was played in the window, whatever the all-time count", async () => {
    add("demo", { playCount: 500 });
    played("demo", 3, "2026-11-01");
    expect(await getRecentChart(30, NOW)).toEqual([]);
  });
});
