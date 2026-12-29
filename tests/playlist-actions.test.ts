import { beforeEach, describe, expect, it, vi } from "vitest";
import { addToPlaylist, changePlaylist, changePlaylistTrack, createPlaylist, renamePlaylist } from "@/actions/playlists";
import { Prisma } from "@/generated/prisma/client";
import { matches } from "./fake-where";

type Row = Record<string, unknown>;
type Where = { where: Row };
type Position = number | { lt?: number; gt?: number };

const { db, log, requireViewer, revalidatePath, redirect, prisma, tx } = vi.hoisted(() => {
  const playlist = { count: vi.fn(), create: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() };
  const playlistItem = { count: vi.fn(), findFirst: vi.fn(), create: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() };
  const track = { findFirst: vi.fn() };
  const tx = { playlist, playlistItem, track, $queryRaw: vi.fn() };
  return {
    db: { tracks: [] as Record<string, unknown>[], playlists: [] as Record<string, unknown>[], items: [] as Record<string, unknown>[] },
    log: [] as string[],
    requireViewer: vi.fn(),
    revalidatePath: vi.fn(),
    redirect: vi.fn(),
    prisma: { playlist, playlistItem, track, $transaction: vi.fn() },
    tx,
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma }));
vi.mock("@/lib/session", () => ({ requireViewer }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next/navigation", () => ({ redirect }));

const active = { status: "ACTIVE", producerProfile: { status: "APPROVED" } };
const HIDDEN = ["draft", "removed", "suspended", "unapproved", "listener"];

/** An item with its track, so a filter on the track is read like the database reads it. */
const withTrack = (item: Row) => ({ ...item, track: db.tracks.find((track) => track.id === item.trackId) });

/** The shared fake filter, plus the two position comparisons a move needs. */
function fits(item: Row, where: Row) {
  const { position, ...rest } = where as Row & { position?: Position };
  if (typeof position === "object") {
    if (Object.keys(position).some((key) => key !== "lt" && key !== "gt")) throw new Error("The fake table can't filter position like that");
    const at = item.position as number;
    if (position.lt !== undefined && !(at < position.lt)) return false;
    if (position.gt !== undefined && !(at > position.gt)) return false;
  } else if (position !== undefined && item.position !== position) return false;
  return matches(withTrack(item), rest);
}

const items = (playlistId: string, ...rows: [string, number][]) =>
  rows.map(([trackId, position]) => ({ playlistId, trackId, position }));

/** The playlist's track ids in the order they are read. */
const order = (playlistId = "mine") =>
  db.items
    .filter((item) => item.playlistId === playlistId)
    .sort((a, b) => (a.position as number) - (b.position as number))
    .map((item) => item.trackId);

beforeEach(() => {
  vi.resetAllMocks();
  log.length = 0;
  requireViewer.mockResolvedValue({ id: "me" });
  redirect.mockImplementation((path: string) => {
    log.push(`redirect ${path}`);
    throw new Error("NEXT_REDIRECT");
  });
  revalidatePath.mockImplementation(() => log.push("revalidate"));

  db.tracks = [
    ...["a", "b", "c", "d"].map((id) => ({ id, status: "PUBLISHED", producer: active })),
    { id: "draft", status: "DRAFT", producer: active },
    { id: "removed", status: "REMOVED", producer: active },
    { id: "suspended", status: "PUBLISHED", producer: { ...active, status: "SUSPENDED" } },
    { id: "unapproved", status: "PUBLISHED", producer: { ...active, producerProfile: { status: "PENDING" } } },
    { id: "listener", status: "PUBLISHED", producer: { ...active, producerProfile: null } },
  ];
  // Another listener's playlist is public on purpose: being able to see it never allows a change.
  db.playlists = [
    { id: "mine", name: "Mine", ownerId: "me", isPublic: false },
    { id: "theirs", name: "Theirs", ownerId: "other", isPublic: true },
  ];
  db.items = items("theirs", ["a", 1], ["b", 2]);

  prisma.$transaction.mockImplementation(async (run: (client: typeof tx) => unknown) => {
    log.push("begin");
    const result = await run(tx);
    log.push("commit");
    return result;
  });
  tx.$queryRaw.mockImplementation(async (sql: TemplateStringsArray, ...values: unknown[]) => {
    log.push(`${sql.join("?")} ${values.join()}`);
    return [];
  });
  tx.playlist.count.mockImplementation(async ({ where }: Where) => {
    log.push("playlist.count");
    return db.playlists.filter((row) => matches(row, where)).length;
  });
  tx.playlist.create.mockImplementation(async ({ data }: { data: Row }) => {
    log.push("playlist.create");
    // Like Prisma, a column that is not given keeps its default.
    const row = { id: `new-${db.playlists.length}`, isPublic: false, ...data };
    db.playlists.push(row);
    return { id: row.id };
  });
  tx.playlist.updateMany.mockImplementation(async ({ where, data }: Where & { data: Row }) => {
    log.push("playlist.updateMany");
    const found = db.playlists.filter((row) => matches(row, where));
    found.forEach((row) => Object.assign(row, data));
    return { count: found.length };
  });
  tx.playlist.deleteMany.mockImplementation(async ({ where }: Where) => {
    log.push("playlist.deleteMany");
    const gone = db.playlists.filter((row) => matches(row, where));
    db.playlists = db.playlists.filter((row) => !gone.includes(row));
    db.items = db.items.filter((item) => !gone.some((row) => row.id === item.playlistId));
    return { count: gone.length };
  });
  tx.track.findFirst.mockImplementation(async ({ where }: Where) => {
    log.push("track.findFirst");
    return db.tracks.find((row) => matches(row, where)) ?? null;
  });
  tx.playlistItem.count.mockImplementation(async ({ where }: Where) => {
    log.push("item.count");
    return db.items.filter((item) => fits(item, where)).length;
  });
  tx.playlistItem.findFirst.mockImplementation(async ({ where, orderBy }: Where & { orderBy?: { position: "asc" | "desc" } }) => {
    log.push("item.findFirst");
    const found = db.items.filter((item) => fits(item, where));
    if (orderBy) {
      const side = orderBy.position === "asc" ? 1 : -1;
      found.sort((a, b) => side * ((a.position as number) - (b.position as number)));
    }
    return found[0] ? { ...found[0] } : null;
  });
  tx.playlistItem.create.mockImplementation(async ({ data }: { data: Row }) => {
    log.push("item.create");
    // The table's key is the playlist and the track together.
    if (db.items.some((item) => item.playlistId === data.playlistId && item.trackId === data.trackId)) {
      throw new Error("Unique constraint failed");
    }
    db.items.push({ ...data });
  });
  tx.playlistItem.updateMany.mockImplementation(async ({ where, data }: Where & { data: Row }) => {
    log.push("item.updateMany");
    const found = db.items.filter((item) => fits(item, where));
    found.forEach((item) => Object.assign(item, data));
    return { count: found.length };
  });
  tx.playlistItem.deleteMany.mockImplementation(async ({ where }: Where) => {
    log.push("item.deleteMany");
    const before = db.items.length;
    db.items = db.items.filter((item) => !fits(item, where));
    return { count: before - db.items.length };
  });
});

const refreshed = () => expect(revalidatePath).toHaveBeenCalledWith("/(listener)", "layout");
const form = (values: Record<string, string>) => {
  const data = new FormData();
  Object.entries(values).forEach(([key, value]) => data.set(key, value));
  return data;
};
const snapshot = () => structuredClone({ playlists: db.playlists, items: db.items });
const failed = (code: string) => new Prisma.PrismaClientKnownRequestError("SOF-TEST", { code, clientVersion: "7" });

const noPlaylist = { error: "This playlist is not available." };
const noTrack = { error: "This track is not available." };
const badName = { error: "Enter a name of 1 to 60 characters." };

const move = (change: "up" | "down" | "remove", trackId: string, playlistId = "mine") =>
  changePlaylistTrack(form({ playlistId, trackId, change }));

describe("signed out", () => {
  it.each([
    ["createPlaylist", () => createPlaylist({ name: "New" })],
    ["renamePlaylist", () => renamePlaylist({ playlistId: "mine", name: "New" })],
    ["addToPlaylist", () => addToPlaylist({ playlistId: "mine", trackId: "a" })],
    ["changePlaylist", () => changePlaylist(form({ playlistId: "mine", change: "delete" }))],
    ["changePlaylistTrack", () => move("remove", "a")],
  ])("%s stops before touching anything", async (_, act) => {
    requireViewer.mockRejectedValue(new Error("redirected"));
    const before = snapshot();

    await expect(act()).rejects.toThrow("redirected");
    expect(snapshot()).toEqual(before);
    expect(log).toEqual([]);
  });
});

describe("createPlaylist", () => {
  it("makes a private playlist for the viewer, whatever else the request says", async () => {
    const forged = { name: "  Night drive  ", ownerId: "other", isPublic: true };

    const result = await createPlaylist(forged);

    const made = db.playlists.find((row) => row.name === "Night drive");
    expect(made).toMatchObject({ ownerId: "me", isPublic: false });
    expect(result).toEqual({ id: made!.id });
    refreshed();
  });

  it("allows the same name twice", async () => {
    expect(await createPlaylist({ name: "Mine" })).toHaveProperty("id");
    expect(db.playlists.filter((row) => row.name === "Mine")).toHaveLength(2);
  });

  it("accepts 60 characters after trimming", async () => {
    expect(await createPlaylist({ name: ` ${"x".repeat(60)} ` })).toHaveProperty("id");
  });

  it.each([{ name: "" }, { name: "   " }, { name: "x".repeat(61) }, { name: 5 }, {}, null])(
    "refuses the name in %j",
    async (request) => {
      const before = snapshot();
      expect(await createPlaylist(request as never)).toEqual(badName);
      expect(snapshot()).toEqual(before);
      expect(revalidatePath).not.toHaveBeenCalled();
    },
  );

  const many = (count: number, ownerId: string) =>
    Array.from({ length: count }, (_, n) => ({ id: `${ownerId}-${n}`, name: "x", ownerId, isPublic: false }));

  it("allows the 100th playlist, not counting other accounts", async () => {
    db.playlists = [...many(99, "me"), ...many(150, "other")];
    expect(await createPlaylist({ name: "Last" })).toHaveProperty("id");
  });

  it("refuses the 101st", async () => {
    db.playlists = many(100, "me");

    expect(await createPlaylist({ name: "One more" })).toEqual({ error: "You can have up to 100 playlists." });
    expect(db.playlists).toHaveLength(100);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("locks the user's row before counting, so two requests take turns", async () => {
    await createPlaylist({ name: "New" });
    expect(log).toEqual([
      "begin",
      'SELECT 1 FROM "User" WHERE "id" = ? FOR NO KEY UPDATE me',
      "playlist.count",
      "playlist.create",
      "commit",
      "revalidate",
    ]);
  });
});

describe("renamePlaylist", () => {
  it("renames the viewer's own playlist, trimmed", async () => {
    expect(await renamePlaylist({ playlistId: "mine", name: "  Gym  " })).toEqual({});
    expect(db.playlists[0].name).toBe("Gym");
    refreshed();
  });

  it.each(["", "  ", "x".repeat(61)])("refuses the name %j", async (name) => {
    expect(await renamePlaylist({ playlistId: "mine", name })).toEqual(badName);
    expect(db.playlists[0].name).toBe("Mine");
  });

  it.each(["theirs", "missing"])("changes nothing in another's or a missing playlist (%s)", async (playlistId) => {
    const before = snapshot();
    expect(await renamePlaylist({ playlistId, name: "Taken" })).toEqual(noPlaylist);
    expect(snapshot()).toEqual(before);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each([{ name: "Taken" }, { playlistId: { not: "x" }, name: "Taken" }, null])(
    "changes nothing for a hand-made request %j",
    async (request) => {
      const before = snapshot();
      expect(await renamePlaylist(request as never)).toEqual(noPlaylist);
      expect(snapshot()).toEqual(before);
    },
  );
});

describe("changePlaylist", () => {
  const change = (value: string, playlistId = "mine") => changePlaylist(form({ playlistId, change: value }));

  it("shares and unshares the viewer's own playlist", async () => {
    await change("share");
    expect(db.playlists[0].isPublic).toBe(true);
    await change("unshare");
    expect(db.playlists[0].isPublic).toBe(false);
    expect(redirect).not.toHaveBeenCalled();
    refreshed();
  });

  it("deletes the viewer's own playlist, then goes to the list", async () => {
    db.items.push(...items("mine", ["a", 1]));

    await expect(change("delete")).rejects.toThrow("NEXT_REDIRECT");

    expect(db.playlists.map((row) => row.id)).toEqual(["theirs"]);
    expect(order()).toEqual([]);
    expect(log.slice(-2)).toEqual(["revalidate", "redirect /library/playlists"]);
  });

  it.each(["share", "unshare", "delete"])("cannot %s another's playlist", async (value) => {
    if (value === "share") db.playlists[1].isPublic = false;
    const before = snapshot();

    await change(value, "theirs").catch((error: Error) => expect(error.message).toBe("NEXT_REDIRECT"));

    expect(snapshot()).toEqual(before);
  });

  it.each([{ playlistId: "mine", change: "publish" }, { change: "delete" }, { playlistId: "a b", change: "delete" }])(
    "refuses a hand-made form %j",
    async (values) => {
      const before = snapshot();
      await expect(changePlaylist(form(values as Record<string, string>))).rejects.toThrow();
      expect(snapshot()).toEqual(before);
    },
  );
});

describe("addToPlaylist", () => {
  const add = (trackId: string, playlistId = "mine") => addToPlaylist({ playlistId, trackId });

  it("puts each new track last, after hidden ones too", async () => {
    expect(await add("b")).toEqual({});
    db.items.push(...items("mine", ["draft", 9]));
    expect(await add("a")).toEqual({});

    expect(order()).toEqual(["b", "draft", "a"]);
    expect(db.items.find((item) => item.playlistId === "mine" && item.trackId === "a")!.position).toBe(10);
    refreshed();
  });

  it.each(["theirs", "missing"])("adds nothing to another's or a missing playlist (%s)", async (playlistId) => {
    const before = snapshot();
    expect(await add("c", playlistId)).toEqual(noPlaylist);
    expect(snapshot()).toEqual(before);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each([...HIDDEN, "missing"])("refuses a track that is not public (%s)", async (trackId) => {
    expect(await add(trackId)).toEqual(noTrack);
    expect(order()).toEqual([]);
  });

  it("says when the track is already there, keeping one row", async () => {
    await add("a");
    expect(await add("a")).toEqual({ error: "This track is already in the playlist." });
    expect(order()).toEqual(["a"]);
  });

  const filled = (count: number) =>
    Array.from({ length: count }, (_, n) => ({ playlistId: "mine", trackId: n ? `gone-${n}` : "draft", position: n + 1 }));

  it("allows the 200th track", async () => {
    db.items = filled(199);
    db.tracks.push(...filled(199).slice(1).map(({ trackId }) => ({ id: trackId, status: "DRAFT", producer: active })));

    expect(await add("a")).toEqual({});
    expect(order()).toHaveLength(200);
  });

  it("refuses the 201st, hidden tracks counted", async () => {
    db.items = filled(200);
    db.tracks.push(...filled(200).slice(1).map(({ trackId }) => ({ id: trackId, status: "DRAFT", producer: active })));

    expect(await add("a")).toEqual({ error: "A playlist can hold up to 200 tracks." });
    expect(order()).toHaveLength(200);
  });

  it.each([
    { trackId: "a" },
    { playlistId: { not: "x" }, trackId: "a" },
  ])("changes nothing for a hand-made playlist in %j", async (request) => {
    const before = snapshot();
    expect(await addToPlaylist(request as never)).toEqual(noPlaylist);
    expect(snapshot()).toEqual(before);
  });

  it.each([{ playlistId: "mine" }, { playlistId: "mine", trackId: { not: "x" } }])(
    "changes nothing for a hand-made track in %j",
    async (request) => {
      const before = snapshot();
      expect(await addToPlaylist(request as never)).toEqual(noTrack);
      expect(snapshot()).toEqual(before);
    },
  );

  it("checks the owner and locks the playlist before it reads anything", async () => {
    await add("a");
    expect(log.slice(0, 2)).toEqual(["begin", "playlist.updateMany"]);
    expect(log.slice(-3)).toEqual(["item.create", "commit", "revalidate"]);
  });

  it("says so when the track was deleted meanwhile", async () => {
    tx.playlistItem.create.mockRejectedValue(failed("P2003"));
    expect(await add("a")).toEqual(noTrack);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("does not hide any other database error", async () => {
    tx.playlistItem.create.mockRejectedValue(failed("P1001"));
    await expect(add("a")).rejects.toThrow("SOF-TEST");
  });
});

describe("changePlaylistTrack", () => {
  // What the owner sees is a, b, c. The draft rows are hidden.
  beforeEach(() => {
    db.items.push(...items("mine", ["draft", 1], ["a", 2], ["removed", 3], ["b", 4], ["suspended", 5], ["c", 6], ["unapproved", 7]));
  });

  const positions = () => Object.fromEntries(db.items.filter((item) => item.playlistId === "mine").map((item) => [item.trackId, item.position]));
  const hidden = { draft: 1, removed: 3, suspended: 5, unapproved: 7 };

  it.each([
    ["up", "b", { ...hidden, b: 2, a: 4, c: 6 }],
    ["down", "b", { ...hidden, a: 2, c: 4, b: 6 }],
    ["up", "c", { ...hidden, a: 2, c: 4, b: 6 }],
    ["down", "a", { ...hidden, b: 2, a: 4, c: 6 }],
  ] as const)("moves %s swaps %s with the nearest public neighbour only", async (change, trackId, expected) => {
    await move(change, trackId);
    expect(positions()).toEqual(expected);
    refreshed();
  });

  it.each([
    ["up", "a"],
    ["down", "c"],
  ] as const)("does nothing for %s on the end track (%s), hidden rows beyond it", async (change, trackId) => {
    // The lock stamps the playlist, so only the rows of the tracks are compared.
    const before = snapshot().items;
    await move(change, trackId);
    expect(db.items).toEqual(before);
  });

  it("removes that one track, leaving the same track in other playlists", async () => {
    await move("remove", "a");
    expect(order()).toEqual(["draft", "removed", "b", "suspended", "c", "unapproved"]);
    expect(order("theirs")).toEqual(["a", "b"]);
    refreshed();
  });

  it.each(["up", "down", "remove"] as const)("leaves a hidden track where it is (%s)", async (change) => {
    // The lock stamps the playlist, so only the rows of the tracks are compared.
    const before = snapshot().items;
    await move(change, "removed");
    expect(db.items).toEqual(before);
  });

  it.each(["up", "down", "remove"] as const)("cannot %s in another's playlist", async (change) => {
    const before = snapshot();
    await move(change, change === "down" ? "a" : "b", "theirs");
    expect(snapshot()).toEqual(before);
  });

  it("checks the owner and locks the playlist before it reads anything", async () => {
    await move("up", "b");
    expect(log.slice(0, 2)).toEqual(["begin", "playlist.updateMany"]);
    expect(log.slice(-2)).toEqual(["commit", "revalidate"]);
  });

  it.each([
    { playlistId: "mine", change: "remove" },
    { playlistId: "mine", trackId: "a", change: "top" },
    { trackId: "a", change: "remove" },
  ])("refuses a hand-made form %j", async (values) => {
    const before = snapshot();
    await expect(changePlaylistTrack(form(values as Record<string, string>))).rejects.toThrow();
    expect(snapshot()).toEqual(before);
  });
});
