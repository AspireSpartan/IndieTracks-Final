import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { removeAlbumCover, setAlbumCover } from "@/actions/album-covers";
import { changeAlbum } from "@/actions/albums";
import { startUpload } from "@/actions/tracks";
import { GET as coverRoute } from "@/app/api/albums/[id]/cover/route";
import { findAlbumCover } from "@/lib/album-access";
import { RULES } from "@/lib/upload-rules";
import { matches } from "./fake-where";

type Row = Record<string, unknown>;
type Where = { where: Row };
type Read = Where & { select: Row };

// A small album table that honours every filter and `select`, so a filter missing from the code shows in the answers.
const { env, db, log, hooks, prisma, getViewer, requireProducer, revalidatePath, redirect, bucket } = vi.hoisted(() => {
  const db = { albums: [] as Record<string, unknown>[] };
  const hooks = {
    /** Another request that gets in just before the transaction. */
    before: async () => {},
    /** Runs when the transaction commits. A throw here is a commit that failed. */
    commit: async () => {},
  };
  return {
    env: { STORAGE_DRIVER: "local", STORAGE_LOCAL_DIR: "", SUPABASE_URL: "http://supabase.invalid", SUPABASE_SECRET_KEY: "SOF-TEST" },
    db,
    log: [] as string[],
    hooks,
    prisma: {
      album: { findFirst: vi.fn(), updateMany: vi.fn(), update: vi.fn(), deleteMany: vi.fn() },
      $transaction: vi.fn(),
    },
    getViewer: vi.fn(),
    requireProducer: vi.fn(),
    revalidatePath: vi.fn(),
    redirect: vi.fn(),
    bucket: { createSignedUrl: vi.fn(), remove: vi.fn() },
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ env }));
vi.mock("@/lib/db", () => ({ prisma }));
vi.mock("@/lib/session", () => ({ getViewer, requireProducer }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ storage: { from: () => bucket } }),
}));

/** `not` here, everything else as the shared fake reads it. */
const fits = (row: Row, where: Row) =>
  Object.entries(where).every(([key, want]) =>
    typeof want === "object" && want !== null && "not" in want ? row[key] !== want.not : matches(row, { [key]: want }),
  );
const rowsFor = (where: Row) => db.albums.filter((row) => fits(row, where));

const HEADS = {
  png: Buffer.from("\x89PNG\r\n\x1a\nSOF-TEST", "latin1"),
  html: Buffer.from("<!doctype html>"),
};
const CANT_EDIT = { error: "This album can't be edited." };
const UPLOAD_AGAIN = { error: "Upload the file again." };
const BAD_COVER = { error: "Choose a JPG, PNG or WebP image of up to 5 MB." };

// An approved producer with a verified email, the viewer most of these tests sign in as.
const PRODUCER = {
  id: "me",
  role: "PRODUCER",
  status: "ACTIVE",
  emailVerified: true,
  producerProfile: { status: "APPROVED", artistName: "SOF-TEST Artist" },
};

let base: string;

const exists = (path: string) => readFile(join(base, path)).then(() => true, () => false);

/** Stores a file under a new upload path and returns the path. A size pads or cuts the file. */
async function store({ owner = "me", id = "mine", kind = "cover", head = HEADS.png, size = -1 } = {}) {
  const path = `uploads/${owner}/${id}/${kind}-${randomUUID()}.${kind === "audio" ? "mp3" : "png"}`;
  await mkdir(dirname(join(base, path)), { recursive: true });
  await writeFile(join(base, path), head);
  if (size >= 0) await truncate(join(base, path), size);
  return path;
}

const row = (id: string) => db.albums.find((each) => each.id === id)!;
const coverOf = (id: string) => row(id).coverPath as string;

const producer = { status: "ACTIVE", producerProfile: { status: "APPROVED" } };
const trackOf = (status: string) => ({ track: { status, producer } });

async function album(id: string, fields: Row = {}) {
  const producerId = (fields.producerId as string | undefined) ?? "me";
  db.albums.push({
    id,
    producerId,
    producer,
    status: "DRAFT",
    coverPath: await store({ owner: producerId, id }),
    items: [trackOf("PUBLISHED")],
    ...fields,
  });
}

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "sof-album-covers-"));
  env.STORAGE_DRIVER = "local";
  env.STORAGE_LOCAL_DIR = base;
  db.albums = [];
  await album("mine");
  await album("live", { status: "PUBLISHED" });
  await album("removed", { status: "REMOVED" });
  await album("theirs", { producerId: "other" });

  log.length = 0;
  hooks.before = async () => {};
  hooks.commit = async () => {};
  requireProducer.mockResolvedValue(PRODUCER);
  getViewer.mockResolvedValue(null);
  redirect.mockImplementation(() => {
    throw new Error("NEXT_REDIRECT");
  });
  vi.spyOn(console, "error").mockImplementation(() => {});

  prisma.album.findFirst.mockImplementation(async ({ where, select }: Read) => {
    log.push("album.findFirst");
    const found = rowsFor(where)[0];
    return found ? Object.fromEntries(Object.keys(select).map((key) => [key, found[key]])) : null;
  });
  prisma.album.updateMany.mockImplementation(async ({ where, data }: Where & { data: Row }) => {
    log.push("album.updateMany");
    const found = rowsFor(where);
    found.forEach((each) => Object.assign(each, data));
    return { count: found.length };
  });
  prisma.album.update.mockImplementation(async ({ where, data }: Where & { data: Row }) => {
    log.push("album.update");
    const found = rowsFor(where)[0];
    if (!found) throw new Error("The fake table has no such row to update");
    Object.assign(found, data);
    return { id: found.id };
  });
  prisma.album.deleteMany.mockImplementation(async ({ where }: Where) => {
    log.push("album.deleteMany");
    const gone = rowsFor(where);
    db.albums = db.albums.filter((each) => !gone.includes(each));
    return { count: gone.length };
  });
  // Like a real transaction, a callback or a commit that throws leaves no change behind.
  prisma.$transaction.mockImplementation(async (run: (tx: typeof prisma) => unknown) => {
    await hooks.before();
    const before = structuredClone(db.albums);
    log.push("begin");
    try {
      const result = await run(prisma);
      await hooks.commit();
      log.push("commit");
      return result;
    } catch (error) {
      db.albums = before;
      throw error;
    }
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  await rm(base, { recursive: true, force: true });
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
const remove = (albumId: string) => removeAlbumCover(form({ albumId }));
const deleteAlbum = (albumId = "mine") => changeAlbum(form({ albumId, change: "delete" }));

/** The paths of every album cover, and whether each file is still there. */
const coverFiles = () => Promise.all(db.albums.map((each) => exists(each.coverPath as string)));

describe("not an approved producer", () => {
  it.each([
    ["setAlbumCover", async () => setAlbumCover({ albumId: "mine", coverPath: await store() })],
    ["removeAlbumCover", () => remove("mine")],
    ["changeAlbum delete", () => deleteAlbum()],
  ])("%s reads, writes and deletes nothing", async (_name, act) => {
    requireProducer.mockRejectedValue(new Error("NEXT_REDIRECT"));

    await expect(act()).rejects.toThrow("NEXT_REDIRECT");

    expect(log).toEqual([]);
    expect(await coverFiles()).toEqual([true, true, true, true]);
  });
});

describe("setAlbumCover", () => {
  it.each(["mine", "live"])("saves the new cover and deletes the old one (%s)", async (id) => {
    const old = coverOf(id);
    const next = await store({ id });

    expect(await setAlbumCover({ albumId: id, coverPath: next })).toEqual({});

    expect(coverOf(id)).toBe(next);
    expect(await exists(next)).toBe(true);
    expect(await exists(old)).toBe(false);
    refreshed();
  });

  it("adds a cover to an album without one", async () => {
    row("mine").coverPath = null;
    const next = await store();

    expect(await setAlbumCover({ albumId: "mine", coverPath: next })).toEqual({});

    expect(coverOf("mine")).toBe(next);
  });

  it("takes the path startUpload gives for the album's id", async () => {
    const upload = await startUpload({ kind: "cover", extension: "png", size: 100, trackId: "mine" });
    if ("error" in upload) throw new Error(upload.error);
    await writeFile(join(base, upload.path), HEADS.png);

    expect(await setAlbumCover({ albumId: "mine", coverPath: upload.path })).toEqual({});
    expect(coverOf("mine")).toBe(upload.path);
  });

  it.each(["removed", "theirs", "nothing"])("changes and deletes nothing for the album %s", async (id) => {
    const before = structuredClone(db.albums);
    const next = await store({ id });

    expect(await setAlbumCover({ albumId: id, coverPath: next })).toEqual(CANT_EDIT);

    expect(db.albums).toEqual(before);
    expect(await coverFiles()).toEqual([true, true, true, true]);
    expect(await exists(next)).toBe(true);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("refuses an album id that is not one", async () => {
    expect(await setAlbumCover({ albumId: "no such id!", coverPath: await store() })).toEqual(CANT_EDIT);
    expect(log).toEqual([]);
  });

  it("takes the saved path sent back as no change, and never checks or deletes it", async () => {
    const path = coverOf("mine");
    await writeFile(join(base, path), HEADS.html);

    expect(await setAlbumCover({ albumId: "mine", coverPath: path })).toEqual({});

    expect(await exists(path)).toBe(true);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    ["another album's upload", () => store({ id: "live" })],
    ["another album's cover in use", async () => coverOf("live")],
    ["a track's cover", () => store({ id: "track-1" })],
    ["another producer's upload", () => store({ owner: "other" })],
    ["another producer's cover in use", async () => coverOf("theirs")],
    ["an audio file", () => store({ kind: "audio" })],
    ["the album id in another case", () => store({ id: "MINE" })],
  ])("refuses %s and deletes nothing", async (_name, make) => {
    const path = await make();
    const old = coverOf("mine");

    expect(await setAlbumCover({ albumId: "mine", coverPath: path })).toEqual(UPLOAD_AGAIN);

    expect(coverOf("mine")).toBe(old);
    expect(await exists(path)).toBe(true);
    expect(await coverFiles()).toEqual([true, true, true, true]);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("refuses a path that is no upload", async () => {
    expect(await setAlbumCover({ albumId: "mine", coverPath: "../cover.png" })).toEqual(UPLOAD_AGAIN);
    expect(await setAlbumCover({ albumId: "mine", coverPath: 7 as unknown as string })).toEqual(UPLOAD_AGAIN);
  });

  it.each([
    ["is not an image", { head: HEADS.html }],
    ["is over 5 MB", { size: RULES.cover.maxBytes + 1 }],
    ["is empty", { size: 0 }],
  ])("refuses a file that %s, deletes it and keeps the old cover", async (_name, file) => {
    const old = coverOf("mine");
    const next = await store(file);

    expect(await setAlbumCover({ albumId: "mine", coverPath: next })).toEqual(BAD_COVER);

    expect(await exists(next)).toBe(false);
    expect(coverOf("mine")).toBe(old);
    expect(await exists(old)).toBe(true);
  });

  it("refuses a file that never arrived", async () => {
    const old = coverOf("mine");

    expect(await setAlbumCover({ albumId: "mine", coverPath: `uploads/me/mine/cover-${randomUUID()}.png` })).toEqual(BAD_COVER);

    expect(await exists(old)).toBe(true);
  });

  it("keeps both files when storage can't be read just now", async () => {
    env.STORAGE_DRIVER = "supabase";
    bucket.createSignedUrl.mockResolvedValue({ data: null, error: { message: "SOF-TEST down", statusCode: "500" } });
    const old = coverOf("mine");

    const answer = await setAlbumCover({ albumId: "mine", coverPath: await store() });

    expect(answer).toEqual({ error: "The upload could not be checked. Try again." });
    expect(bucket.remove).not.toHaveBeenCalled();
    expect(coverOf("mine")).toBe(old);
  });

  it("locks the album before it reads the cover it replaces", async () => {
    const next = await store();
    log.length = 0;

    await setAlbumCover({ albumId: "mine", coverPath: next });

    expect(log.slice(log.indexOf("begin"))).toEqual(["begin", "album.updateMany", "album.findFirst", "album.update", "commit"]);
  });

  it("still has the old file when the change is committed", async () => {
    const old = coverOf("mine");
    let atCommit: boolean | undefined;
    hooks.commit = async () => {
      atCommit = await exists(old);
    };

    await setAlbumCover({ albumId: "mine", coverPath: await store() });

    expect(atCommit).toBe(true);
    expect(await exists(old)).toBe(false);
  });

  it("keeps the old cover when the change can't be committed", async () => {
    const old = coverOf("mine");
    hooks.commit = async () => {
      throw new Error("SOF-TEST commit failed");
    };

    await expect(setAlbumCover({ albumId: "mine", coverPath: await store() })).rejects.toThrow("SOF-TEST");

    expect(coverOf("mine")).toBe(old);
    expect(await exists(old)).toBe(true);
  });

  it("deletes the cover another request saved in the meantime", async () => {
    const between = await store();
    const next = await store();
    hooks.before = async () => {
      row("mine").coverPath = between;
    };

    await setAlbumCover({ albumId: "mine", coverPath: next });

    expect(coverOf("mine")).toBe(next);
    expect(await exists(between)).toBe(false);
  });

  it("keeps the file when another request saved the same one in the meantime", async () => {
    const next = await store();
    hooks.before = async () => {
      row("mine").coverPath = next;
    };

    expect(await setAlbumCover({ albumId: "mine", coverPath: next })).toEqual({});

    expect(await exists(next)).toBe(true);
  });

  it.each([
    ["removed", () => void (row("mine").status = "REMOVED")],
    ["deleted", () => void (db.albums = db.albums.filter((each) => each.id !== "mine"))],
  ])("leaves every file when the album is %s while the upload is checked (D-009)", async (_name, happen) => {
    const old = coverOf("mine");
    const next = await store();
    hooks.before = async () => happen();

    expect(await setAlbumCover({ albumId: "mine", coverPath: next })).toEqual(CANT_EDIT);

    expect(await exists(old)).toBe(true);
    expect(await exists(next)).toBe(true);
  });
});

describe("removeAlbumCover", () => {
  it("still works for a producer whose email is not verified", async () => {
    requireProducer.mockResolvedValue({ ...PRODUCER, emailVerified: false });
    const cover = coverOf("mine");

    await remove("mine");

    expect(row("mine").coverPath).toBeNull();
    expect(await exists(cover)).toBe(false);
  });

  it.each(["mine", "live"])("removes the cover and its file (%s)", async (id) => {
    const old = coverOf(id);

    await remove(id);

    expect(row(id).coverPath).toBeNull();
    expect(await exists(old)).toBe(false);
    refreshed();
  });

  it.each(["removed", "theirs", "nothing"])("changes and deletes nothing for the album %s", async (id) => {
    const before = structuredClone(db.albums);

    await remove(id);

    expect(db.albums).toEqual(before);
    expect(await coverFiles()).toEqual([true, true, true, true]);
  });

  it("does nothing to an album without a cover", async () => {
    row("mine").coverPath = null;

    await remove("mine");

    expect(row("mine").coverPath).toBeNull();
    refreshed();
  });

  it("refuses bad input", async () => {
    await expect(remove("no such id!")).rejects.toThrow();
    expect(log).toEqual([]);
  });

  it("locks the album, and keeps the file until the change is committed", async () => {
    const old = coverOf("mine");
    let atCommit: boolean | undefined;
    hooks.commit = async () => {
      atCommit = await exists(old);
    };

    await remove("mine");

    expect(log).toEqual(["begin", "album.updateMany", "album.findFirst", "album.update", "commit"]);
    expect(atCommit).toBe(true);
  });

  it("keeps the cover when the change can't be committed", async () => {
    const old = coverOf("mine");
    hooks.commit = async () => {
      throw new Error("SOF-TEST commit failed");
    };

    await expect(remove("mine")).rejects.toThrow("SOF-TEST");

    expect(coverOf("mine")).toBe(old);
    expect(await exists(old)).toBe(true);
  });

  it("deletes the cover another request saved just before", async () => {
    const between = await store();
    hooks.before = async () => {
      row("mine").coverPath = between;
    };

    await remove("mine");

    expect(await exists(between)).toBe(false);
  });
});

describe("deleting an album", () => {
  it("deletes its own cover and no track file", async () => {
    const cover = coverOf("mine");
    const trackFiles = [await store({ id: "track-1", kind: "audio" }), await store({ id: "track-1" })];

    await expect(deleteAlbum()).rejects.toThrow("NEXT_REDIRECT");

    expect(await exists(cover)).toBe(false);
    expect(await Promise.all(trackFiles.map(exists))).toEqual([true, true]);
    expect(redirect).toHaveBeenCalledWith("/studio/albums");
  });

  it("works for an album without a cover", async () => {
    row("mine").coverPath = null;

    await expect(deleteAlbum()).rejects.toThrow("NEXT_REDIRECT");

    expect(db.albums.map((each) => each.id)).not.toContain("mine");
  });

  it.each(["live", "removed", "theirs", "nothing"])("deletes no file for the album %s", async (id) => {
    await deleteAlbum(id);

    expect(await coverFiles()).toEqual([true, true, true, true]);
    expect(redirect).not.toHaveBeenCalled();
  });

  it("deletes no file when the draft is published just before", async () => {
    hooks.before = async () => {
      row("mine").status = "PUBLISHED";
    };

    await deleteAlbum();

    expect(await coverFiles()).toEqual([true, true, true, true]);
    expect(redirect).not.toHaveBeenCalled();
  });

  it("deletes the cover another request saved just before", async () => {
    const between = await store();
    hooks.before = async () => {
      row("mine").coverPath = between;
    };

    await expect(deleteAlbum()).rejects.toThrow("NEXT_REDIRECT");

    expect(await exists(between)).toBe(false);
  });

  it("locks the album, and keeps the cover until the delete is committed", async () => {
    const cover = coverOf("mine");
    let atCommit: boolean | undefined;
    hooks.commit = async () => {
      atCommit = await exists(cover);
    };

    await expect(deleteAlbum()).rejects.toThrow("NEXT_REDIRECT");

    expect(log).toEqual(["begin", "album.updateMany", "album.findFirst", "album.deleteMany", "commit"]);
    expect(atCommit).toBe(true);
  });

  it("keeps the album and its cover when the delete can't be committed", async () => {
    const cover = coverOf("mine");
    hooks.commit = async () => {
      throw new Error("SOF-TEST commit failed");
    };

    await expect(deleteAlbum()).rejects.toThrow("SOF-TEST");

    expect(coverOf("mine")).toBe(cover);
    expect(await exists(cover)).toBe(true);
  });
});

const viewer = (id: string, role = "PRODUCER") => ({ id, role, status: "ACTIVE" });
const signedOut = null;
const owner = viewer("me");
const other = viewer("other");
const listener = viewer("a-listener", "LISTENER");
const admin = viewer("boss", "ADMIN");

describe("who can load an album's cover", () => {
  beforeEach(async () => {
    await album("drafts-only", { status: "PUBLISHED", items: [trackOf("DRAFT"), trackOf("REMOVED")] });
    await album("suspended", { status: "PUBLISHED", producer: { ...producer, status: "SUSPENDED" } });
  });

  it.each([signedOut, owner, other, listener, admin])("a public album: %o", async (who) => {
    getViewer.mockResolvedValue(who);
    expect(await findAlbumCover("live")).toBe(coverOf("live"));
  });

  describe.each([["mine"], ["removed"], ["drafts-only"], ["suspended"]])("the hidden album %s", (id) => {
    it.each([signedOut, other, listener])("is not for %o", async (who) => {
      getViewer.mockResolvedValue(who);
      expect(await findAlbumCover(id)).toBeNull();
    });

    it.each([owner, admin])("is for %o", async (who) => {
      getViewer.mockResolvedValue(who);
      expect(await findAlbumCover(id)).toBe(coverOf(id));
    });
  });

  it("gives null for no cover and for no album", async () => {
    row("live").coverPath = null;
    getViewer.mockResolvedValue(admin);

    expect(await findAlbumCover("live")).toBeNull();
    expect(await findAlbumCover("nothing")).toBeNull();
  });
});

describe("the album cover route", () => {
  const get = (id: string) =>
    coverRoute(new Request(`http://test/api/albums/${id}/cover`), { params: Promise.resolve({ id }) });

  it("sends the image of a public album", async () => {
    const response = await get("live");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toBe("private, max-age=300");
    expect(Buffer.from(await response.arrayBuffer())).toEqual(HEADS.png);
  });

  it.each(["mine", "removed", "nothing"])("gives a visitor 404 for %s", async (id) => {
    expect((await get(id)).status).toBe(404);
  });

  it("gives 404 for an album without its own cover", async () => {
    row("live").coverPath = null;
    expect((await get("live")).status).toBe(404);
  });
});
