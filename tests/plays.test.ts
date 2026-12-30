import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { playDay, secondsNeeded } from "@/lib/play-rules";
import { countPlay, type Listener } from "@/lib/plays";
import { matches } from "./fake-where";

type Row = Record<string, unknown>;

// A small track table and play table. Writes exist only on the transaction client, and a transaction
// that throws puts both tables back, so a write outside it or a half-counted play shows.
const { db, env, prisma, tx } = vi.hoisted(() => {
  const db = { tracks: [] as Record<string, unknown>[], plays: [] as Record<string, unknown>[] };
  const tx = { play: { createMany: vi.fn() }, $executeRaw: vi.fn() };
  const prisma = { track: { findFirst: vi.fn() }, $transaction: vi.fn() };
  return { db, env: { BETTER_AUTH_SECRET: "SOF-TEST secret, at least 32 characters long" }, prisma, tx };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ env }));
vi.mock("@/lib/db", () => ({ prisma }));

const refused = (code: string) => new Prisma.PrismaClientKnownRequestError("SOF-TEST", { code, clientVersion: "7" });

const UPDATED = new Date("2026-01-01T00:00:00Z");
const active = { status: "ACTIVE", producerProfile: { status: "APPROVED" } };
const track = (id: string, status = "PUBLISHED", producer: object = active) => ({
  id,
  status,
  producer,
  producerId: "producer-1",
  playCount: 5,
  updatedAt: UPDATED,
});

const NOT_PUBLIC = ["draft", "removed", "suspended", "unapproved", "no-profile", "unknown"];

const found = (id: string) => db.tracks.find((each) => each.id === id)!;
const count = (id = "song") => found(id).playCount;

beforeEach(() => {
  vi.resetAllMocks();
  db.plays = [];
  db.tracks = [
    track("song"),
    track("other"),
    track("draft", "DRAFT"),
    track("removed", "REMOVED"),
    track("suspended", "PUBLISHED", { ...active, status: "SUSPENDED" }),
    track("unapproved", "PUBLISHED", { ...active, producerProfile: { status: "PENDING" } }),
    track("no-profile", "PUBLISHED", { ...active, producerProfile: null }),
  ];

  prisma.track.findFirst.mockImplementation(async ({ where, select }: { where: object; select: Row }) => {
    const row: Row | undefined = db.tracks.find((each) => matches(each, where));
    return row ? Object.fromEntries(Object.keys(select).map((key) => [key, row[key]])) : null;
  });
  prisma.$transaction.mockImplementation(async (run: (client: typeof tx) => unknown) => {
    const before = structuredClone(db);
    try {
      return await run(tx);
    } catch (error) {
      Object.assign(db, before);
      throw error;
    }
  });
  tx.play.createMany.mockImplementation(async ({ data, skipDuplicates }: { data: Row[]; skipDuplicates?: boolean }) => {
    let added = 0;
    for (const row of data) {
      if (db.plays.some((each) => each.id === row.id)) {
        if (!skipDuplicates) throw refused("P2002");
        continue;
      }
      db.plays.push({ ...row });
      added += 1;
    }
    return { count: added };
  });
  // Only this statement is understood: it changes the count and nothing else, so `updatedAt` stays.
  tx.$executeRaw.mockImplementation(async (sql: TemplateStringsArray, ...values: unknown[]) => {
    if (sql.join("?") !== 'UPDATE "Track" SET "playCount" = "playCount" + 1 WHERE "id" = ?') {
      throw new Error(`The fake database can't run ${sql.join("?")}`);
    }
    const row = found(values[0] as string);
    row.playCount = (row.playCount as number) + 1;
    return 1;
  });
});

describe("playDay", () => {
  it("starts a new day at midnight in the Philippines", () => {
    expect(playDay(new Date("2026-12-30T15:59:59Z"))).toBe("2026-12-30");
    expect(playDay(new Date("2026-12-30T16:00:00Z"))).toBe("2026-12-31");
  });
});

describe("secondsNeeded", () => {
  it.each([
    [300, 30],
    [12, 10.8],
    [Infinity, 30],
    [NaN, NaN],
  ])("a track of %s seconds needs %s", (duration, needed) => {
    expect(secondsNeeded(duration)).toBe(needed);
  });
});

const listener: Listener = { userId: "listener-account-1" };
const browser: Listener = { browserId: "browser-cookie-1" };
const morning = new Date("2026-12-30T01:00:00Z");
const sameDay = new Date("2026-12-30T15:00:00Z");
const nextDay = new Date("2026-12-30T16:00:00Z");

describe("countPlay", () => {
  it.each([
    ["a signed-in listener", listener],
    ["a signed-out browser", browser],
  ])("counts the first play of %s", async (_name, who) => {
    await expect(countPlay("song", who, morning)).resolves.toBe("ok");
    expect(count()).toBe(6);
    expect(db.plays).toEqual([{ id: expect.any(String), trackId: "song", day: new Date("2026-12-30T00:00:00Z") }]);
    expect(found("song").updatedAt).toEqual(UPDATED);
  });

  it.each([
    ["a signed-in listener", listener],
    ["a signed-out browser", browser],
  ])("counts %s once per track and day", async (_name, who) => {
    await countPlay("song", who, morning);
    await expect(countPlay("song", who, sameDay)).resolves.toBe("ok");
    expect(count()).toBe(6);
    expect(db.plays).toHaveLength(1);
  });

  it("counts again the next day", async () => {
    await countPlay("song", listener, morning);
    await countPlay("song", listener, nextDay);
    expect(count()).toBe(7);
    expect(db.plays.map((play) => play.day)).toEqual([new Date("2026-12-30"), new Date("2026-12-31")]);
  });

  it("counts another listener and another track", async () => {
    await countPlay("song", listener, morning);
    await countPlay("song", browser, morning);
    // An account and a browser with the same id are still two listeners.
    await countPlay("song", { browserId: "listener-account-1" }, morning);
    await countPlay("other", listener, morning);
    expect(count()).toBe(8);
    expect(count("other")).toBe(6);
    expect(db.plays).toHaveLength(4);
  });

  it("uses the current time when none is given", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(nextDay);
    try {
      await countPlay("song", listener);
    } finally {
      vi.useRealTimers();
    }
    expect(db.plays[0].day).toEqual(new Date("2026-12-31"));
  });

  it("does not count producers on their own track", async () => {
    await expect(countPlay("song", { userId: "producer-1" }, morning)).resolves.toBe("ok");
    expect(count()).toBe(5);
    expect(db.plays).toEqual([]);
  });

  describe.each(NOT_PUBLIC)("the track %s", (id) => {
    it.each([
      ["a signed-out browser", browser],
      ["its producer", { userId: "producer-1" }],
      ["an admin", { userId: "admin-1" }],
    ])("is not found for %s", async (_name, who) => {
      await expect(countPlay(id, who, morning)).resolves.toBe("not-found");
      expect(db.plays).toEqual([]);
      expect(db.tracks.every((each) => each.playCount === 5)).toBe(true);
    });
  });

  it("stores a keyed one-way code, never the account or browser id", async () => {
    await countPlay("song", listener, morning);
    await countPlay("song", browser, morning);
    const code = (who: string) =>
      createHmac("sha256", env.BETTER_AUTH_SECRET).update(`play:${who}:song:2026-12-30`).digest("base64url");
    expect(db.plays.map((play) => play.id)).toEqual([code("user:listener-account-1"), code("browser:browser-cookie-1")]);
    expect(db.plays.map((play) => Object.keys(play))).toEqual([["id", "trackId", "day"], ["id", "trackId", "day"]]);
    expect(JSON.stringify(db.plays)).not.toMatch(/listener-account-1|browser-cookie-1/);
  });

  it("says not found when the track is deleted while counting", async () => {
    tx.play.createMany.mockRejectedValue(refused("P2003"));
    await expect(countPlay("song", listener, morning)).resolves.toBe("not-found");
    expect(count()).toBe(5);
  });

  it("throws other errors and keeps no play that was not counted", async () => {
    tx.$executeRaw.mockRejectedValue(refused("P2028"));
    await expect(countPlay("song", listener, morning)).rejects.toMatchObject({ code: "P2028" });
    expect(db.plays).toEqual([]);
    expect(count()).toBe(5);
  });
});
