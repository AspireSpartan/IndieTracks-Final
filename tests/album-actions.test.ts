import { beforeEach, describe, expect, it, vi } from "vitest";
import { changeAlbum, changeAlbumTrack, createAlbum, renameAlbum } from "@/actions/albums";
import { Prisma } from "@/generated/prisma/client";
import { MAX_ALBUM_TITLE, MAX_ALBUM_TRACKS, MAX_ALBUMS } from "@/lib/album-rules";

type Row = Record<string, unknown>;
type Where = { where: Row };

const { db, log, requireProducer, revalidatePath, redirect, deleteFile, prisma, tx } = vi.hoisted(() => {
  const album = { count: vi.fn(), create: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() };
  const albumItem = { count: vi.fn(), findFirst: vi.fn(), createMany: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() };
  // The write methods are here only so a test can see that none of them is ever called.
  const track = {
    findFirst: vi.fn(),
    create: vi.fn(),
    createMany: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    upsert: vi.fn(),
    delete: vi.fn(),
    deleteMany: vi.fn(),
  };
  const tx = { album, albumItem, track, $queryRaw: vi.fn() };
  return {
    db: {
      tracks: [] as Record<string, unknown>[],
      albums: [] as Record<string, unknown>[],
      items: [] as Record<string, unknown>[],
    },
    log: [] as string[],
    requireProducer: vi.fn(),
    revalidatePath: vi.fn(),
    redirect: vi.fn(),
    deleteFile: vi.fn(),
    prisma: { album, albumItem, track, $transaction: vi.fn() },
    tx,
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma }));
vi.mock("@/lib/session", () => ({ requireProducer }));
vi.mock("@/lib/storage", () => ({ deleteFile }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next/navigation", () => ({ redirect }));

/** A `where` read the way Prisma reads it. Anything this fake can't read throws, so no filter is skipped. */
function fits(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, want]) => {
    if (!(key in row) || want === undefined) throw new Error(`The fake table can't filter ${key} like that`);
    const value = row[key];
    if (typeof want !== "object" || want === null) return value === want;
    const operator = Object.keys(want).join();
    const limit = Object.values(want)[0];
    if (operator === "not") return value !== limit;
    if (operator === "lt") return (value as number) < (limit as number);
    if (operator === "gt") return (value as number) > (limit as number);
    if (typeof value !== "object" || value === null) throw new Error(`The fake table can't filter ${key} like that`);
    return fits(value as Row, want as Row);
  });
}

/** An item with its track, so a filter on the track is read like the database reads it. */
const withTrack = (item: Row) => ({ ...item, track: db.tracks.find((track) => track.id === item.trackId) });
const itemFits = (item: Row, where: Row) => fits(withTrack(item), where);

const items = (albumId: string, ...rows: [string, number][]) =>
  rows.map(([trackId, position]) => ({ albumId, trackId, position }));

/** The album's track ids in the order they are read. */
const order = (albumId = "mine") =>
  db.items
    .filter((item) => item.albumId === albumId)
    .sort((a, b) => (a.position as number) - (b.position as number))
    .map((item) => item.trackId);

const album = (id: string) => db.albums.find((row) => row.id === id);
// The lock writes the album's own updatedAt, which is no change to anything a person sees.
const snapshot = () =>
  structuredClone({
    albums: db.albums.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => key !== "updatedAt"))),
    items: db.items,
    tracks: db.tracks,
  });
const failed = (code: string) => new Prisma.PrismaClientKnownRequestError("SOF-TEST", { code, clientVersion: "7" });

// An approved producer with a verified email, the viewer most of these tests sign in as.
const PRODUCER = {
  id: "me",
  role: "PRODUCER",
  status: "ACTIVE",
  emailVerified: true,
  producerProfile: { status: "APPROVED", artistName: "DJ Me" },
};

beforeEach(() => {
  vi.resetAllMocks();
  log.length = 0;
  requireProducer.mockResolvedValue(PRODUCER);
  redirect.mockImplementation((path: string) => {
    log.push(`redirect ${path}`);
    throw new Error("NEXT_REDIRECT");
  });
  revalidatePath.mockImplementation(() => log.push("revalidate"));

  db.tracks = [
    ...["a", "b", "c", "d", "e"].map((id) => ({ id, status: "PUBLISHED", producerId: "me" })),
    { id: "draft", status: "DRAFT", producerId: "me" },
    { id: "gone", status: "REMOVED", producerId: "me" },
    { id: "foreign", status: "PUBLISHED", producerId: "other" },
  ];
  db.albums = [
    { id: "mine", title: "Mine", status: "DRAFT", producerId: "me" },
    { id: "live", title: "Live", status: "PUBLISHED", producerId: "me" },
    { id: "removed", title: "Removed", status: "REMOVED", producerId: "me" },
    { id: "theirs", title: "Theirs", status: "DRAFT", producerId: "other" },
    { id: "theirs-live", title: "Theirs live", status: "PUBLISHED", producerId: "other" },
  ];
  db.items = [
    ...items("mine", ["a", 1], ["b", 2]),
    ...items("live", ["c", 1]),
    ...items("removed", ["d", 1]),
    ...items("theirs", ["foreign", 1]),
  ];

  // Like a real transaction, a callback that throws leaves no change behind.
  prisma.$transaction.mockImplementation(async (run: (client: typeof tx) => unknown) => {
    const before = snapshot();
    log.push("begin");
    try {
      const result = await run(tx);
      log.push("commit");
      return result;
    } catch (error) {
      Object.assign(db, before);
      log.push("rollback");
      throw error;
    }
  });
  tx.$queryRaw.mockImplementation(async (sql: TemplateStringsArray, ...values: unknown[]) => {
    log.push(`${sql.join("?")} ${values.join()}`);
    return [];
  });
  tx.album.count.mockImplementation(async ({ where }: Where) => {
    log.push("album.count");
    return db.albums.filter((row) => fits(row, where)).length;
  });
  tx.album.create.mockImplementation(async ({ data }: { data: Row }) => {
    log.push("album.create");
    // Like Prisma, a column that is not given keeps its default.
    const row = { id: `new-${db.albums.length}`, status: "DRAFT", ...data };
    db.albums.push(row);
    return { id: row.id };
  });
  tx.album.findFirst.mockImplementation(async ({ where }: Where) => {
    log.push("album.findFirst");
    // Which files are deleted is tested with real files in album-covers.test.ts.
    return db.albums.some((each) => fits(each, where)) ? { coverPath: null } : null;
  });
  tx.album.updateMany.mockImplementation(async ({ where, data }: Where & { data: Row }) => {
    log.push("album.updateMany");
    const found = db.albums.filter((row) => fits(row, where));
    found.forEach((row) => Object.assign(row, data));
    return { count: found.length };
  });
  tx.album.deleteMany.mockImplementation(async ({ where }: Where) => {
    log.push("album.deleteMany");
    const gone = db.albums.filter((row) => fits(row, where));
    db.albums = db.albums.filter((row) => !gone.includes(row));
    // The table's cascade takes the items. The tracks stay.
    db.items = db.items.filter((item) => !gone.some((row) => row.id === item.albumId));
    return { count: gone.length };
  });
  tx.track.findFirst.mockImplementation(async ({ where }: Where) => {
    log.push("track.findFirst");
    return db.tracks.find((row) => fits(row, where)) ?? null;
  });
  tx.albumItem.count.mockImplementation(async ({ where }: Where) => {
    log.push("item.count");
    return db.items.filter((item) => itemFits(item, where)).length;
  });
  tx.albumItem.findFirst.mockImplementation(async ({ where, orderBy }: Where & { orderBy?: { position: "asc" | "desc" } }) => {
    log.push("item.findFirst");
    const found = db.items.filter((item) => itemFits(item, where));
    if (orderBy) {
      const side = orderBy.position === "asc" ? 1 : -1;
      found.sort((a, b) => side * ((a.position as number) - (b.position as number)));
    }
    return found[0] ? { ...found[0] } : null;
  });
  tx.albumItem.createMany.mockImplementation(async ({ data, skipDuplicates }: { data: Row[]; skipDuplicates?: boolean }) => {
    log.push("item.createMany");
    let count = 0;
    for (const row of data) {
      // The table's key is the track alone.
      if (db.items.some((item) => item.trackId === row.trackId)) {
        if (skipDuplicates) continue;
        throw failed("P2002");
      }
      db.items.push({ ...row });
      count += 1;
    }
    return { count };
  });
  tx.albumItem.updateMany.mockImplementation(async ({ where, data }: Where & { data: Row }) => {
    log.push("item.updateMany");
    const found = db.items.filter((item) => itemFits(item, where));
    found.forEach((item) => Object.assign(item, data));
    return { count: found.length };
  });
  tx.albumItem.deleteMany.mockImplementation(async ({ where }: Where) => {
    log.push("item.deleteMany");
    const gone = db.items.filter((item) => itemFits(item, where));
    db.items = db.items.filter((item) => !gone.includes(item));
    return { count: gone.length };
  });
});

const refreshed = () => {
  expect(revalidatePath).toHaveBeenCalledWith("/studio", "layout");
  expect(revalidatePath).toHaveBeenCalledWith("/(listener)", "layout");
};
const form = (values: Record<string, string>) => {
  const data = new FormData();
  Object.entries(values).forEach(([key, value]) => data.set(key, value));
  return data;
};

const cantEdit = { error: "This album can't be edited." };
const badTitle = { error: "Enter a title of 1 to 120 characters." };

const change = (what: "publish" | "unpublish" | "delete", albumId = "mine") =>
  changeAlbum(form({ albumId, change: what }));
const onTrack = (what: "add" | "up" | "down" | "remove", trackId: string, albumId = "mine") =>
  changeAlbumTrack(form({ albumId, trackId, change: what }));

/** `delete` ends in a redirect, which the fake throws. */
const deleted = async (albumId = "mine") => {
  await expect(change("delete", albumId)).rejects.toThrow("NEXT_REDIRECT");
};

it("keeps the limits the pages show", () => {
  expect([MAX_ALBUMS, MAX_ALBUM_TRACKS, MAX_ALBUM_TITLE]).toEqual([100, 50, 120]);
});

describe("not an approved producer", () => {
  it.each([
    ["createAlbum", () => createAlbum({ title: "New" })],
    ["renameAlbum", () => renameAlbum({ albumId: "mine", title: "New" })],
    ["changeAlbum publish", () => change("publish")],
    ["changeAlbum unpublish", () => change("unpublish", "live")],
    ["changeAlbum delete", () => change("delete")],
    ["changeAlbumTrack add", () => onTrack("add", "e")],
    ["changeAlbumTrack up", () => onTrack("up", "b")],
    ["changeAlbumTrack down", () => onTrack("down", "a")],
    ["changeAlbumTrack remove", () => onTrack("remove", "a")],
  ])("%s reads and writes nothing", async (_name, act) => {
    requireProducer.mockRejectedValue(new Error("NEXT_REDIRECT"));
    const before = snapshot();

    await expect(act()).rejects.toThrow("NEXT_REDIRECT");

    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(log).toEqual([]);
    expect(snapshot()).toEqual(before);
  });
});

describe("a producer whose email is not verified", () => {
  beforeEach(() => void requireProducer.mockResolvedValue({ ...PRODUCER, emailVerified: false }));

  it("can't publish an album, which only refreshes", async () => {
    const before = snapshot();
    await change("publish");
    expect(snapshot()).toEqual(before);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    refreshed();
  });

  it("can still move an album to draft", async () => {
    await change("unpublish", "live");
    expect(album("live")?.status).toBe("DRAFT");
  });

  it("can still delete a draft", async () => {
    await deleted();
    expect(album("mine")).toBeUndefined();
  });

  it("can still make, rename and fill a draft", async () => {
    const made = await createAlbum({ title: "New" });
    expect(album(made.id!)).toMatchObject({ title: "New", status: "DRAFT" });
    expect(await renameAlbum({ albumId: "mine", title: "Renamed" })).toEqual({});
    await onTrack("add", "e");
    await onTrack("up", "e");

    expect(album("mine")?.title).toBe("Renamed");
    expect(order()).toEqual(["a", "e", "b"]);
  });
});

describe("createAlbum", () => {
  it("saves a draft with the trimmed title and the profile's artist name", async () => {
    const result = await createAlbum({ title: "  First light  " });

    expect(result).toEqual({ id: "new-5" });
    expect(album("new-5")).toEqual({ id: "new-5", title: "First light", artist: "DJ Me", producerId: "me", status: "DRAFT" });
    refreshed();
  });

  it("takes a title of 120 characters", async () => {
    expect(await createAlbum({ title: "x".repeat(120) })).toEqual({ id: "new-5" });
  });

  it.each([
    ["an empty title", ""],
    ["only spaces", "   "],
    ["121 characters", "x".repeat(121)],
    ["no string", 7 as unknown as string],
  ])("refuses %s", async (_name, title) => {
    const before = snapshot();

    expect(await createAlbum({ title })).toEqual(badTitle);

    expect(snapshot()).toEqual(before);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("locks the producer's row before it counts", async () => {
    await createAlbum({ title: "New" });

    expect(log.slice(0, 5)).toEqual([
      "begin",
      'SELECT 1 FROM "User" WHERE "id" = ? FOR NO KEY UPDATE me',
      "album.count",
      "album.create",
      "commit",
    ]);
  });

  const fill = (count: number, producerId: string) => {
    db.albums = Array.from({ length: count }, (_, i) => ({ id: `${producerId}-${i}`, status: "DRAFT", producerId }));
  };

  it("stops at 100 albums", async () => {
    fill(100, "me");

    expect(await createAlbum({ title: "One more" })).toEqual({ error: "You can have up to 100 albums." });

    expect(db.albums).toHaveLength(100);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("makes the hundredth", async () => {
    fill(99, "me");

    expect(await createAlbum({ title: "One more" })).toHaveProperty("id");
    expect(db.albums).toHaveLength(100);
  });

  it("does not count another producer's albums", async () => {
    fill(100, "other");

    expect(await createAlbum({ title: "Mine" })).toHaveProperty("id");
  });
});

describe("renameAlbum", () => {
  it.each(["mine", "live"])("renames the producer's own album (%s)", async (albumId) => {
    expect(await renameAlbum({ albumId, title: " Second light " })).toEqual({});

    expect(album(albumId)?.title).toBe("Second light");
    refreshed();
  });

  it.each(["removed", "theirs", "theirs-live", "nothing"])("changes nothing for %s", async (albumId) => {
    const before = snapshot();

    expect(await renameAlbum({ albumId, title: "Taken over" })).toEqual(cantEdit);

    expect(snapshot()).toEqual(before);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each([
    [{ albumId: "mine", title: " " }, badTitle],
    [{ albumId: "mine", title: "x".repeat(121) }, badTitle],
    [{ albumId: "no such id!", title: "New" }, cantEdit],
  ])("refuses bad input %o", async (request, answer) => {
    const before = snapshot();

    expect(await renameAlbum(request)).toEqual(answer);

    expect(tx.album.updateMany).not.toHaveBeenCalled();
    expect(snapshot()).toEqual(before);
  });
});

describe("changeAlbum", () => {
  it("publishes a draft with a published track", async () => {
    await change("publish");

    expect(album("mine")?.status).toBe("PUBLISHED");
    refreshed();
  });

  it("changes the status first, then counts, in one transaction", async () => {
    await change("publish");

    expect(log.slice(0, 4)).toEqual(["begin", "album.updateMany", "item.count", "commit"]);
  });

  it.each([
    ["no track", []],
    ["a draft track only", items("mine", ["draft", 1])],
    ["a removed track only", items("mine", ["gone", 1])],
  ])("keeps the draft a draft with %s", async (_name, rows) => {
    // The other albums keep their published tracks, which must not count for this one.
    db.items = [...db.items.filter((item) => item.albumId !== "mine"), ...rows];

    await change("publish");

    expect(album("mine")?.status).toBe("DRAFT");
    expect(log).toContain("rollback");
    refreshed();
  });

  it("does not hide a database error during publish", async () => {
    tx.albumItem.count.mockRejectedValue(failed("P1001"));

    await expect(change("publish")).rejects.toThrow("SOF-TEST");

    expect(album("mine")?.status).toBe("DRAFT");
  });

  it("unpublishes a published album", async () => {
    await change("unpublish", "live");

    expect(album("live")?.status).toBe("DRAFT");
    refreshed();
  });

  it("deletes a draft, keeps its tracks and goes to the list", async () => {
    const tracks = structuredClone(db.tracks);

    await deleted();

    expect(album("mine")).toBeUndefined();
    expect(order()).toEqual([]);
    expect(db.tracks).toEqual(tracks);
    refreshed();
    expect(redirect).toHaveBeenCalledWith("/studio/albums");
    expect(log.at(-1)).toBe("redirect /studio/albums");
  });

  it.each([
    ["publish", "live"],
    ["publish", "removed"],
    ["publish", "theirs"],
    ["unpublish", "mine"],
    ["unpublish", "removed"],
    ["unpublish", "theirs-live"],
    ["delete", "live"],
    ["delete", "removed"],
    ["delete", "theirs"],
    ["delete", "nothing"],
  ] as const)("%s changes nothing for %s", async (what, albumId) => {
    const before = snapshot();

    await change(what, albumId);

    expect(snapshot()).toEqual(before);
    expect(redirect).not.toHaveBeenCalled();
    refreshed();
  });

  it.each([
    { albumId: "mine", change: "remove" },
    { albumId: "no such id!", change: "delete" },
    { albumId: "mine" },
  ] as Record<string, string>[])("refuses bad input %o", async (values) => {
    const before = snapshot();

    await expect(changeAlbum(form(values))).rejects.toThrow();

    expect(log).toEqual([]);
    expect(snapshot()).toEqual(before);
  });
});

describe("changeAlbumTrack", () => {
  it.each(["e", "draft"])("adds the producer's own track last (%s)", async (trackId) => {
    await onTrack("add", trackId);

    expect(order()).toEqual(["a", "b", trackId]);
    expect(db.items.find((item) => item.trackId === trackId)?.position).toBe(3);
    refreshed();
  });

  it("adds the first track of an empty album", async () => {
    db.items = [];

    await onTrack("add", "e");

    expect(db.items).toEqual([{ albumId: "mine", trackId: "e", position: 1 }]);
  });

  it.each([
    ["another producer's track", "foreign"],
    ["a removed track", "gone"],
    ["a track that does not exist", "nothing"],
  ])("does not add %s", async (_name, trackId) => {
    db.items = [];

    await onTrack("add", trackId);

    expect(db.items).toEqual([]);
  });

  it.each([
    ["this album", "a"],
    ["another album of the producer", "c"],
    ["a removed album", "d"],
  ])("leaves a track that is on %s where it is", async (_name, trackId) => {
    const before = snapshot();

    await onTrack("add", trackId);

    expect(snapshot()).toEqual(before);
    refreshed();
  });

  const full = (count: number) => {
    const ids = Array.from({ length: count }, (_, i) => `t${i}`);
    db.tracks.push(...ids.map((id) => ({ id, status: "PUBLISHED", producerId: "me" })));
    db.items = ids.map((trackId, i) => ({ albumId: "mine", trackId, position: i + 1 }));
  };

  it("holds up to 50 tracks", async () => {
    full(50);

    await onTrack("add", "e");

    expect(order()).toHaveLength(50);
    expect(order()).not.toContain("e");
  });

  it("takes the fiftieth", async () => {
    full(49);

    await onTrack("add", "e");

    expect(order()).toHaveLength(50);
    expect(order().at(-1)).toBe("e");
  });

  it("is no change when the track is deleted while it is added", async () => {
    tx.albumItem.createMany.mockRejectedValue(failed("P2003"));
    const before = snapshot();

    await onTrack("add", "e");

    expect(snapshot()).toEqual(before);
    refreshed();
  });

  it("does not hide any other database error", async () => {
    tx.albumItem.createMany.mockRejectedValue(failed("P1001"));

    await expect(onTrack("add", "e")).rejects.toThrow("SOF-TEST");
  });

  it.each([
    ["up", "b", ["b", "a", "e"]],
    ["down", "b", ["a", "e", "b"]],
    ["up", "a", ["a", "b", "e"]],
    ["down", "e", ["a", "b", "e"]],
    ["remove", "b", ["a", "e"]],
    ["up", "c", ["a", "b", "e"]],
  ] as const)("%s %s", async (what, trackId, expected) => {
    db.items.push(...items("mine", ["e", 7]));

    await onTrack(what, trackId);

    expect(order()).toEqual(expected);
    expect(order("live")).toEqual(["c"]);
    refreshed();
  });

  it("moves a draft track like any other", async () => {
    db.items.push(...items("mine", ["draft", 3]));

    await onTrack("up", "draft");

    expect(order()).toEqual(["a", "draft", "b"]);
  });

  it.each(["up", "down", "remove"] as const)("%s does nothing for a removed track", async (what) => {
    db.items = items("mine", ["a", 1], ["gone", 2], ["b", 3]);
    const before = snapshot();

    await onTrack(what, "gone");

    expect(snapshot()).toEqual(before);
  });

  it("moves past a removed track, which keeps its place", async () => {
    db.items = items("mine", ["a", 1], ["gone", 2], ["b", 3]);

    await onTrack("up", "b");

    expect(order()).toEqual(["b", "gone", "a"]);
    expect(db.items.find((item) => item.trackId === "gone")?.position).toBe(2);
  });

  it.each([
    ["add", "e", "removed"],
    ["add", "e", "theirs"],
    ["add", "e", "theirs-live"],
    ["add", "e", "nothing"],
    ["remove", "d", "removed"],
    ["remove", "foreign", "theirs"],
    ["down", "foreign", "theirs"],
  ] as const)("%s %s changes nothing on album %s", async (what, trackId, albumId) => {
    const before = snapshot();

    await onTrack(what, trackId, albumId);

    expect(snapshot()).toEqual(before);
    expect(log).toEqual(["begin", "album.updateMany", "commit", "revalidate", "revalidate"]);
  });

  it.each(["add", "up", "down", "remove"] as const)("%s locks the album before anything else", async (what) => {
    await onTrack(what, what === "add" ? "e" : what === "down" ? "a" : "b");

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(log.slice(0, 2)).toEqual(["begin", "album.updateMany"]);
    expect(log.filter((entry) => entry === "commit")).toHaveLength(1);
    expect(log.indexOf("commit")).toBe(log.length - 3);
  });

  it.each([
    { albumId: "mine", trackId: "a", change: "delete" },
    { albumId: "mine", trackId: "no such id!", change: "remove" },
    { albumId: "mine", change: "remove" },
    { trackId: "a", change: "remove" },
  ] as Record<string, string>[])("refuses bad input %o", async (values) => {
    const before = snapshot();

    await expect(changeAlbumTrack(form(values))).rejects.toThrow();

    expect(log).toEqual([]);
    expect(snapshot()).toEqual(before);
  });
});

it("no action writes to the track table", async () => {
  await createAlbum({ title: "New" });
  await renameAlbum({ albumId: "mine", title: "Renamed" });
  await onTrack("add", "e");
  await onTrack("up", "e");
  await onTrack("down", "e");
  await onTrack("remove", "e");
  await change("publish");
  await change("unpublish");
  await deleted();

  const { findFirst, ...writes } = tx.track;
  expect(findFirst).toHaveBeenCalled();
  Object.values(writes).forEach((write) => expect(write).not.toHaveBeenCalled());
});
