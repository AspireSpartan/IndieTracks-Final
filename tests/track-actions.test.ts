import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { changeMyTrack, createTrack, startUpload, type TrackDetails, updateTrack } from "@/actions/tracks";
import { Prisma } from "@/generated/prisma/client";
import { parseUploadPath, RULES } from "@/lib/upload-rules";

type Row = Record<string, unknown>;

// A small track table that honours every filter, so a filter missing from an action shows in the rows.
// Each row keeps its genre ids in `genres`.
const { env, db, track, genre, transaction, requireProducer, revalidatePath, bucket } = vi.hoisted(() => {
  const db = { rows: [] as Record<string, unknown>[] };
  const genreIds = ["genre-house", "genre-techno", "genre-trance", "genre-pop"];
  const genresOf = (row: Record<string, unknown>) => (row.genres ?? []) as string[];
  type Links = { id: string }[];
  const matches = (row: Record<string, unknown>, where: Record<string, unknown>) =>
    Object.entries(where).every(([key, want]) => {
      if (typeof want !== "object" || want === null) return row[key] === want;
      if (key === "genres" && JSON.stringify(want) === '{"some":{}}') return genresOf(row).length > 0;
      if (Object.keys(want).join() !== "not") throw new Error(`The fake table can't filter ${key} like that`);
      return row[key] !== (want as { not: unknown }).not;
    });
  type Where = { where: Record<string, unknown> };
  const find = async ({ where }: Where) => {
    const row = db.rows.find((each) => matches(each, where));
    return row ? { ...row } : null;
  };
  const track = {
    findUnique: vi.fn(find),
    findFirst: vi.fn(find),
    count: vi.fn(async ({ where }: Where) => db.rows.filter((row) => matches(row, where)).length),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      // Like Prisma, an undefined value means the column keeps its default.
      const set = Object.entries(data).filter(([, value]) => value !== undefined);
      const connect = (data.genres as { connect: Links } | undefined)?.connect ?? [];
      db.rows.push({ isFeatured: false, coverPath: null, ...Object.fromEntries(set), genres: connect.map((g) => g.id) });
      return data;
    }),
    update: vi.fn(async ({ where, data }: Where & { data: { genres: { set: Links } } }) => {
      const row = db.rows.find((each) => matches(each, where));
      if (!row) throw new Error("The fake table has no such row to update");
      row.genres = data.genres.set.map((g) => g.id);
      return { ...row };
    }),
    updateMany: vi.fn(async ({ where, data }: Where & { data: Record<string, unknown> }) => {
      const found = db.rows.filter((row) => matches(row, where));
      found.forEach((row) => Object.assign(row, data));
      return { count: found.length };
    }),
    deleteMany: vi.fn(async ({ where }: Where) => {
      const before = db.rows.length;
      db.rows = db.rows.filter((row) => !matches(row, where));
      return { count: before - db.rows.length };
    }),
  };
  const genre = {
    count: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) =>
      genreIds.filter((each) => where.id.in.includes(each)).length,
    ),
  };
  // Like a real transaction, a callback that throws leaves no change behind.
  const transaction = vi.fn(async (run: (tx: unknown) => Promise<unknown>) => {
    const before = structuredClone(db.rows);
    try {
      return await run({ track, genre });
    } catch (error) {
      db.rows = before;
      throw error;
    }
  });
  return {
    db,
    track,
    genre,
    transaction,
    env: { STORAGE_DRIVER: "local", STORAGE_LOCAL_DIR: "", SUPABASE_URL: "http://supabase.invalid", SUPABASE_SECRET_KEY: "SOF-TEST" },
    bucket: { createSignedUploadUrl: vi.fn(), createSignedUrl: vi.fn(), remove: vi.fn() },
    requireProducer: vi.fn(),
    revalidatePath: vi.fn(),
  };
});
// All createTrack asks of the album table is whether an id is an album's.
const album = vi.hoisted(() => {
  const ids: string[] = [];
  const findUnique = vi.fn(async ({ where }: { where: { id: string } }) => {
    if (Object.keys(where).join() !== "id") throw new Error("The fake table only finds an album by its id");
    return ids.includes(where.id) ? { id: where.id } : null;
  });
  return { ids, findUnique };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ env }));
vi.mock("@/lib/db", () => ({ prisma: { track, genre, album, $transaction: transaction } }));
vi.mock("@/lib/session", () => ({ requireProducer }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ storage: { from: () => bucket } }),
}));

const HEADS = {
  mp3: Buffer.from("ID3SOF-TEST"),
  png: Buffer.from("\x89PNG\r\n\x1a\nSOF-TEST", "latin1"),
  webp: Buffer.from("RIFF0000WEBPSOF-TEST"),
  html: Buffer.from("<!doctype html>"),
};

// An approved producer with a verified email, the viewer most of these tests sign in as.
const PRODUCER = {
  id: "me",
  role: "PRODUCER",
  status: "ACTIVE",
  emailVerified: true,
  producerProfile: { id: "profile-me", status: "APPROVED", artistName: "SOF-TEST Artist" },
};

let base: string;

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "sof-tracks-"));
  env.STORAGE_DRIVER = "local";
  env.STORAGE_LOCAL_DIR = base;
  db.rows = [];
  requireProducer.mockResolvedValue(PRODUCER);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  Object.values(bucket).forEach((mock) => mock.mockReset());
  await rm(base, { recursive: true, force: true });
});

const exists = (path: string) => readFile(join(base, path)).then(() => true, () => false);

/** Stores a file under a new upload path and returns the path. A size pads or cuts the file. */
async function store(
  kind: "audio" | "cover",
  { owner = "me", trackId = "track-1", head = kind === "audio" ? HEADS.mp3 : HEADS.png, size = -1 } = {},
) {
  const path = `uploads/${owner}/${trackId}/${kind}-${randomUUID()}.${kind === "audio" ? "mp3" : "png"}`;
  await mkdir(dirname(join(base, path)), { recursive: true });
  await writeFile(join(base, path), head);
  if (size >= 0) await truncate(join(base, path), size);
  return path;
}

/** A saved track with its files in storage. */
async function saved(overrides: Row & { id?: string; producerId?: string } = {}) {
  const { id = "track-1", producerId = "me" } = overrides;
  const row = {
    id,
    producerId,
    title: "SOF-TEST Saved",
    artist: "SOF-TEST Artist",
    label: null,
    bpm: null,
    musicalKey: null,
    isExclusive: false,
    isFeatured: false,
    status: "DRAFT",
    genres: ["genre-techno"],
    audioPath: await store("audio", { owner: producerId, trackId: id }),
    coverPath: await store("cover", { owner: producerId, trackId: id }),
    ...overrides,
  };
  db.rows.push(row);
  return { ...row };
}

const details: TrackDetails = {
  title: "  SOF-TEST Night  ",
  label: " SOF-TEST Label ",
  bpm: " 128 ",
  musicalKey: " A minor ",
  isExclusive: true,
  genreIds: ["genre-techno"],
};

const form = (values: Record<string, string>) => {
  const data = new FormData();
  Object.entries(values).forEach(([key, value]) => data.set(key, value));
  return data;
};

const BAD_GENRES = { error: "Choose up to 3 genres from the list." };
const WRONG_GENRES: [string, string[] | undefined][] = [
  ["four genres", ["genre-house", "genre-techno", "genre-trance", "genre-pop"]],
  ["the same genre twice", ["genre-house", "genre-house"]],
  ["a genre that does not exist", ["genre-house", "genre-polka"]],
  ["a genre id of the wrong shape", ["../house"]],
  ["no list of genres", undefined],
];

const refreshed = () => {
  expect(revalidatePath).toHaveBeenCalledWith("/studio", "layout");
  expect(revalidatePath).toHaveBeenCalledWith("/home");
};

describe("every track action", () => {
  it.each([
    ["startUpload", () => startUpload({ kind: "audio", extension: "mp3", size: 1 })],
    ["createTrack", async () => createTrack({ ...details, audioPath: await store("audio", { trackId: "new" }) })],
    ["updateTrack", () => updateTrack({ ...details, trackId: "track-1" })],
    ["changeMyTrack", () => changeMyTrack(form({ trackId: "track-1", change: "delete" }))],
  ])("%s stops before doing anything when the viewer may not publish", async (_name, call) => {
    const before = await saved();
    requireProducer.mockRejectedValue(new Error("redirected"));
    await expect(call()).rejects.toThrow("redirected");
    expect(db.rows).toEqual([before]);
    expect(await exists(before.audioPath)).toBe(true);
    Object.values({ ...track, ...genre, transaction }).forEach((method) => expect(method).not.toHaveBeenCalled());
  });
});

describe("a producer whose email is not verified", () => {
  const VERIFY = { error: "Verify your email address first. Open Studio to get a new link." };
  const change = (name: string) => changeMyTrack(form({ trackId: "track-1", change: name }));
  const untouched = () =>
    Object.values({ ...track, ...genre, transaction, findAlbum: album.findUnique }).forEach((method) =>
      expect(method).not.toHaveBeenCalled(),
    );

  beforeEach(() => void requireProducer.mockResolvedValue({ ...PRODUCER, emailVerified: false }));

  it.each([
    ["audio", { kind: "audio", extension: "mp3", size: 1 }],
    ["a cover", { kind: "cover", extension: "png", size: 1, trackId: "track-1" }],
    ["a file that would be refused anyway", { kind: "audio", extension: "png", size: 0 }],
  ] as const)("gets no address for %s", async (_name, input) => {
    env.STORAGE_DRIVER = "supabase";
    bucket.createSignedUploadUrl.mockResolvedValue({ data: { signedUrl: "http://signed.invalid" }, error: null });
    expect(await startUpload(input)).toEqual(VERIFY);
    expect(bucket.createSignedUploadUrl).not.toHaveBeenCalled();
    untouched();
  });

  it.each([
    ["a good upload", {}],
    ["bad details", { title: "" }],
  ])("saves no track from %s, and deletes no file", async (_name, wrong) => {
    const audioPath = await store("audio");
    const coverPath = await store("cover");
    expect(await createTrack({ ...details, ...wrong, audioPath, coverPath })).toEqual(VERIFY);
    expect(db.rows).toEqual([]);
    expect([await exists(audioPath), await exists(coverPath)]).toEqual([true, true]);
    untouched();
  });

  it("can't publish a draft, which only refreshes", async () => {
    const before = await saved();
    await change("publish");
    expect(db.rows).toEqual([before]);
    refreshed();
  });

  it("can still edit a track without a new cover", async () => {
    const before = await saved({ status: "PUBLISHED" });
    expect(await updateTrack({ ...details, trackId: "track-1", coverPath: before.coverPath })).toEqual({});
    expect(db.rows[0]).toMatchObject({ title: "SOF-TEST Night", status: "PUBLISHED" });
  });

  it("can still move a published track to draft", async () => {
    const before = await saved({ status: "PUBLISHED" });
    await change("unpublish");
    expect(db.rows).toEqual([{ ...before, status: "DRAFT", isFeatured: false }]);
  });

  it("can still delete a draft with its files", async () => {
    const before = await saved();
    await change("delete");
    expect(db.rows).toEqual([]);
    expect([await exists(before.audioPath), await exists(before.coverPath)]).toEqual([false, false]);
  });
});

describe("startUpload", () => {
  const started = async (input: Parameters<typeof startUpload>[0]) => {
    const result = await startUpload(input);
    if ("error" in result) throw new Error(result.error);
    return result;
  };

  it("gives audio a new track id and a path under the producer", async () => {
    const first = await started({ kind: "audio", extension: "mp3", size: RULES.audio.maxBytes, trackId: "taken" });
    const second = await started({ kind: "audio", extension: "flac", size: 1 });
    expect(first.trackId).not.toBe("taken");
    expect(second.trackId).not.toBe(first.trackId);
    expect(parseUploadPath(first.path)).toEqual({ ownerId: "me", trackId: first.trackId, kind: "audio", extension: "mp3" });
    expect(first.url).toBe(`/api/uploads/${first.path}`);
  });

  it("puts a cover under the given track", async () => {
    const result = await started({ kind: "cover", extension: "webp", size: RULES.cover.maxBytes, trackId: "track-1" });
    expect(parseUploadPath(result.path)).toMatchObject({ ownerId: "me", trackId: "track-1", kind: "cover" });
  });

  it.each([
    ["an unknown kind", { kind: "video", extension: "mp4", size: 1 }],
    ["an image as audio", { kind: "audio", extension: "png", size: 1 }],
    ["audio as a cover", { kind: "cover", extension: "mp3", size: 1, trackId: "track-1" }],
    ["an inherited name as the type", { kind: "audio", extension: "constructor", size: 1 }],
    ["an empty file", { kind: "audio", extension: "mp3", size: 0 }],
    ["audio over the limit", { kind: "audio", extension: "mp3", size: RULES.audio.maxBytes + 1 }],
    ["a cover over the limit", { kind: "cover", extension: "png", size: RULES.cover.maxBytes + 1, trackId: "t" }],
    ["a size that is not a whole number", { kind: "audio", extension: "mp3", size: 1.5 }],
    ["a cover with no track", { kind: "cover", extension: "png", size: 1 }],
    ["a track id that leaves the folder", { kind: "cover", extension: "png", size: 1, trackId: "../them" }],
  ])("gives no address for %s", async (_name, input) => {
    const result = await startUpload(input as Parameters<typeof startUpload>[0]);
    expect(result).toEqual({ error: expect.any(String) });
  });

  it("returns an error when storage can't make an address", async () => {
    env.STORAGE_DRIVER = "supabase";
    bucket.createSignedUploadUrl.mockResolvedValue({ data: null, error: { message: "SOF-TEST down" } });
    const result = await startUpload({ kind: "audio", extension: "mp3", size: 1 });
    expect(result).toEqual({ error: "The upload could not start. Try again." });
  });
});

describe("createTrack", () => {
  const create = (input: Partial<TrackDetails> & { audioPath: string; coverPath?: string }) =>
    createTrack({ ...details, ...input });

  it("saves a draft under the producer's artist name", async () => {
    const audioPath = await store("audio");
    const coverPath = await store("cover");
    expect(await create({ audioPath, coverPath })).toEqual({});
    expect(db.rows).toEqual([
      {
        id: "track-1",
        producerId: "me",
        artist: "SOF-TEST Artist",
        status: "DRAFT",
        title: "SOF-TEST Night",
        label: "SOF-TEST Label",
        bpm: 128,
        musicalKey: "A minor",
        isExclusive: true,
        isFeatured: false,
        genres: ["genre-techno"],
        audioPath,
        coverPath,
      },
    ]);
    expect([await exists(audioPath), await exists(coverPath)]).toEqual([true, true]);
    refreshed();
  });

  it("saves empty optional fields as nothing and needs no cover", async () => {
    await create({ label: "  ", bpm: "", musicalKey: "", audioPath: await store("audio") });
    expect(db.rows[0]).toMatchObject({ label: null, bpm: null, musicalKey: null, coverPath: null });
  });

  it("ignores fields the form does not have", async () => {
    const extra = { status: "PUBLISHED", isFeatured: true, producerId: "them", artist: "SOF-TEST Other" };
    await create({ ...extra, audioPath: await store("audio") } as Parameters<typeof create>[0]);
    expect(db.rows[0]).toMatchObject({
      status: "DRAFT",
      isFeatured: false,
      producerId: "me",
      artist: "SOF-TEST Artist",
    });
  });

  it.each([
    ["another producer's audio", { owner: "them" }, {}],
    ["another producer's cover", {}, { owner: "them" }],
    ["a cover of another track", {}, { trackId: "track-2" }],
  ])("refuses %s and deletes nothing", async (_name, audio, cover) => {
    const audioPath = await store("audio", audio);
    const coverPath = await store("cover", cover);
    expect((await create({ audioPath, coverPath })).error).toBeTruthy();
    expect(db.rows).toEqual([]);
    expect([await exists(audioPath), await exists(coverPath)]).toEqual([true, true]);
  });

  it("refuses a file of the wrong kind or an unknown path and deletes nothing", async () => {
    const audioPath = await store("audio");
    const coverPath = await store("cover");
    for (const input of [
      { audioPath: coverPath },
      { audioPath, coverPath: audioPath },
      { audioPath: "demo/track-1.wav" },
      { audioPath, coverPath: "" },
    ]) {
      expect((await create(input)).error).toBeTruthy();
    }
    expect((await createTrack(null as never)).error).toBeTruthy();
    expect(db.rows).toEqual([]);
    expect([await exists(audioPath), await exists(coverPath)]).toEqual([true, true]);
  });

  it.each([
    ["an empty file", { size: 0 }],
    ["audio over the limit", { size: RULES.audio.maxBytes + 1 }],
    ["a page renamed to .mp3", { head: HEADS.html }],
  ])("refuses %s and deletes both files", async (_name, audio) => {
    const audioPath = await store("audio", audio);
    const coverPath = await store("cover");
    expect((await create({ audioPath, coverPath })).error).toBeTruthy();
    expect(db.rows).toEqual([]);
    expect([await exists(audioPath), await exists(coverPath)]).toEqual([false, false]);
  });

  it.each([
    ["a cover over the limit", { size: RULES.cover.maxBytes + 1 }],
    ["a WebP renamed to .png", { head: HEADS.webp }],
  ])("refuses %s and deletes both files", async (_name, cover) => {
    const audioPath = await store("audio");
    const coverPath = await store("cover", cover);
    expect((await create({ audioPath, coverPath })).error).toBeTruthy();
    expect(db.rows).toEqual([]);
    expect([await exists(audioPath), await exists(coverPath)]).toEqual([false, false]);
  });

  it("refuses audio that never arrived and deletes the cover that did", async () => {
    const audioPath = await store("audio");
    await rm(join(base, audioPath));
    const coverPath = await store("cover");
    expect((await create({ audioPath, coverPath })).error).toBeTruthy();
    expect(db.rows).toEqual([]);
    expect(await exists(coverPath)).toBe(false);
  });

  it.each([
    ["no title", { title: "   " }],
    ["a long title", { title: "x".repeat(121) }],
    ["a long label", { label: "x".repeat(61) }],
    ["a long key", { musicalKey: "x".repeat(21) }],
    ["a slow BPM", { bpm: "19" }],
    ["a fast BPM", { bpm: "301" }],
    ["a BPM with a fraction", { bpm: "120.5" }],
    ["a BPM in words", { bpm: "fast" }],
    ["a missing Exclusive choice", { isExclusive: undefined }],
  ])("refuses %s with a plain message and deletes the files", async (_name, wrong) => {
    const audioPath = await store("audio");
    const { error } = await create({ ...wrong, audioPath });
    expect(error).toBeTruthy();
    expect(error).not.toMatch(/invalid|expected|string/i);
    expect(db.rows).toEqual([]);
    expect(await exists(audioPath)).toBe(false);
  });

  it.each([
    ["the shortest and slowest", { title: "x", bpm: "20" }],
    ["the longest and fastest", { title: "x".repeat(120), label: "x".repeat(60), musicalKey: "x".repeat(20), bpm: "300" }],
  ])("accepts %s values", async (_name, limits) => {
    expect(await create({ ...limits, audioPath: await store("audio") })).toEqual({});
  });

  it.each([
    ["the same form again", {}],
    ["bad details", { title: "" }],
  ])("refuses a second use of the audio with %s and deletes nothing", async (_name, second) => {
    const audioPath = await store("audio");
    const coverPath = await store("cover");
    await create({ audioPath, coverPath });
    const otherCover = await store("cover");
    expect((await create({ ...second, audioPath, coverPath: otherCover })).error).toBeTruthy();
    expect((await create({ ...second, audioPath, coverPath })).error).toBeTruthy();
    expect(db.rows).toHaveLength(1);
    expect([await exists(audioPath), await exists(coverPath), await exists(otherCover)]).toEqual([true, true, true]);
  });

  it("deletes nothing when the same upload is saved at the same moment", async () => {
    const audioPath = await store("audio");
    track.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("taken", { code: "P2002", clientVersion: "SOF-TEST" }),
    );
    expect((await create({ audioPath })).error).toBeTruthy();
    expect(await exists(audioPath)).toBe(true);
  });

  it("does not hide another database failure", async () => {
    track.create.mockRejectedValueOnce(new Error("database down"));
    await expect(create({ audioPath: await store("audio") })).rejects.toThrow("database down");
  });

  it.each([
    ["no genre", []],
    ["one genre", ["genre-house"]],
    ["three genres", ["genre-house", "genre-techno", "genre-trance"]],
  ])("saves a draft with %s", async (_name, genreIds) => {
    expect(await create({ genreIds, audioPath: await store("audio") })).toEqual({});
    expect(db.rows[0]).toMatchObject({ status: "DRAFT", genres: genreIds });
  });

  it.each(WRONG_GENRES)("refuses %s and deletes the files", async (_name, genreIds) => {
    const audioPath = await store("audio");
    const coverPath = await store("cover");
    expect(await create({ genreIds, audioPath, coverPath })).toEqual(BAD_GENRES);
    expect(db.rows).toEqual([]);
    expect([await exists(audioPath), await exists(coverPath)]).toEqual([false, false]);
  });

  // Windows and macOS disks ignore case, so a path that differs only in case names the same file.
  const recased: [string, (path: string) => string][] = [
    ["the track id", (path) => path.replace("/track-1/", "/TRACK-1/")],
    ["the owner id", (path) => path.replace("/me/", "/ME/")],
    ["the folder name", (path) => path.replace("uploads/", "Uploads/")],
    ["the kind", (path) => path.replace("/audio-", "/Audio-").replace("/cover-", "/Cover-")],
    ["the unique part", (path) => path.replace(/-[0-9a-f-]{36}\./, (part) => part.toUpperCase())],
    ["the extension", (path) => path.replace(/\w+$/, (part) => part.toUpperCase())],
  ];

  it.each(recased)("never touches a saved track's files through a path with %s in another case", async (_name, change) => {
    const before = await saved({ status: "REMOVED" });
    for (const wrong of [{}, { title: "" }]) {
      for (const coverPath of [undefined, change(before.coverPath)]) {
        const result = await create({ ...wrong, audioPath: change(before.audioPath), coverPath });
        expect(result).toEqual({ error: "Upload the file again." });
      }
    }
    expect(db.rows).toEqual([before]);
    expect([await exists(before.audioPath), await exists(before.coverPath)]).toEqual([true, true]);
  });

  it("takes a producer id with capital letters, as sign-up makes them", async () => {
    requireProducer.mockResolvedValue({ ...PRODUCER, id: "AbC123xYz" });
    const audioPath = await store("audio", { owner: "AbC123xYz" });
    expect(await create({ audioPath })).toEqual({});
  });

  it.each([
    ["bad details", { title: "" }, {}],
    ["a bad cover", {}, { head: HEADS.html }],
  ])("deletes nothing when a second call with %s finds the upload saved meanwhile", async (_name, wrong, file) => {
    const audioPath = await store("audio");
    const coverPath = await store("cover", file);
    // The other call saves the track between this call's first look and its refusal.
    track.findUnique.mockImplementationOnce(async () => {
      db.rows.push({ id: "track-1", producerId: "me", audioPath });
      return null;
    });
    expect(await create({ ...wrong, audioPath, coverPath })).toEqual({ error: "This track is already saved." });
    expect([await exists(audioPath), await exists(coverPath)]).toEqual([true, true]);
  });
});

describe("createTrack and an album's cover", () => {
  beforeEach(() => void album.ids.push("album-1"));
  afterEach(() => void album.ids.splice(0));

  const neverSent = async () => `uploads/me/album-1/audio-${randomUUID()}.mp3`;

  // A hand-made request: both paths name the album's id, and the cover is the one the album shows.
  it.each<[string, () => Promise<string>, Partial<TrackDetails>]>([
    ["a bad title", neverSent, { title: "" }],
    ["a genre twice", neverSent, { genreIds: ["genre-house", "genre-house"] }],
    ["an unknown genre", neverSent, { genreIds: ["genre-none"] }],
    ["audio that never arrived", neverSent, {}],
    ["a file that is not audio", () => store("audio", { trackId: "album-1", head: HEADS.html }), {}],
    ["nothing else wrong", () => store("audio", { trackId: "album-1" }), {}],
  ])("keeps the cover and saves nothing, with %s", async (_name, audio, change) => {
    const coverPath = await store("cover", { trackId: "album-1" });
    const audioPath = await audio();

    expect(await createTrack({ ...details, ...change, audioPath, coverPath })).toEqual({
      error: "Upload the file again.",
    });

    expect(await exists(coverPath)).toBe(true);
    expect(db.rows).toEqual([]);
    expect(track.create).not.toHaveBeenCalled();
  });

  it("refuses audio under an album's id without a cover too", async () => {
    const audioPath = await store("audio", { trackId: "album-1" });

    expect(await createTrack({ ...details, audioPath })).toEqual({ error: "Upload the file again." });

    expect(await exists(audioPath)).toBe(true);
    expect(db.rows).toEqual([]);
  });
});

describe("createTrack and the profile picture", () => {
  const neverSent = async () => `uploads/me/profile-me/audio-${randomUUID()}.mp3`;

  // A hand-made request: both paths name the producer's profile id, and the cover is the picture in use.
  it.each<[string, () => Promise<string>, Partial<TrackDetails>]>([
    ["a bad title", neverSent, { title: "" }],
    ["a genre twice", neverSent, { genreIds: ["genre-house", "genre-house"] }],
    ["audio that never arrived", neverSent, {}],
    ["a file that is not audio", () => store("audio", { trackId: "profile-me", head: HEADS.html }), {}],
    ["nothing else wrong", () => store("audio", { trackId: "profile-me" }), {}],
  ])("keeps the picture and saves nothing, with %s", async (_name, audio, change) => {
    const coverPath = await store("cover", { trackId: "profile-me" });
    const audioPath = await audio();

    expect(await createTrack({ ...details, ...change, audioPath, coverPath })).toEqual({
      error: "Upload the file again.",
    });

    expect(await exists(coverPath)).toBe(true);
    expect(db.rows).toEqual([]);
    expect(track.create).not.toHaveBeenCalled();
  });
});

describe("when storage can't be read just now", () => {
  const RETRY = { error: "The upload could not be checked. Try again." };
  const path = (kind: "audio" | "cover") =>
    `uploads/me/track-1/${kind}-${randomUUID()}.${kind === "audio" ? "mp3" : "png"}`;
  const readable = () =>
    bucket.createSignedUrl.mockResolvedValueOnce({ data: { signedUrl: "http://supabase.invalid/read" }, error: null });
  const unreadable = () =>
    bucket.createSignedUrl.mockResolvedValue({ data: null, error: { message: "SOF-TEST down", statusCode: "500" } });

  beforeEach(() => {
    env.STORAGE_DRIVER = "supabase";
    const answer = new Response("ID3SOF-TEST", { status: 206, headers: { "Content-Range": "bytes 0-10/11" } });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(answer));
  });

  it.each([
    ["the audio", () => unreadable()],
    ["the cover", () => (unreadable(), readable())],
  ])("asks for another try and deletes nothing when %s can't be read", async (_name, fail) => {
    fail();
    const result = await createTrack({ ...details, audioPath: path("audio"), coverPath: path("cover") });
    expect(result).toEqual(RETRY);
    expect(db.rows).toEqual([]);
    expect(bucket.remove).not.toHaveBeenCalled();
  });

  it("keeps the new and the old cover on an edit", async () => {
    env.STORAGE_DRIVER = "local";
    const before = await saved();
    env.STORAGE_DRIVER = "supabase";
    unreadable();
    expect(await updateTrack({ ...details, trackId: "track-1", coverPath: path("cover") })).toEqual(RETRY);
    expect(db.rows).toEqual([before]);
    expect(bucket.remove).not.toHaveBeenCalled();
  });

  it("still refuses and deletes a file that is not there", async () => {
    bucket.createSignedUrl.mockResolvedValue({ data: null, error: { message: "Object not found", statusCode: "404" } });
    bucket.remove.mockResolvedValue({ data: [], error: null });
    const audioPath = path("audio");
    expect((await createTrack({ ...details, audioPath })).error).toMatch(/^Choose an MP3/);
    expect(bucket.remove).toHaveBeenCalledWith([audioPath]);
  });
});

describe("updateTrack", () => {
  const update = (input: Partial<TrackDetails> & { trackId?: string; coverPath?: string }) =>
    updateTrack({ ...details, trackId: "track-1", ...input });

  it.each(["DRAFT", "PUBLISHED"])("saves new details on a %s track and nothing else", async (status) => {
    const before = await saved({ status, isFeatured: true, artist: "SOF-TEST Old name" });
    expect(await update({ bpm: "" })).toEqual({});
    expect(db.rows).toEqual([
      { ...before, title: "SOF-TEST Night", label: "SOF-TEST Label", bpm: null, musicalKey: "A minor", isExclusive: true },
    ]);
    refreshed();
  });

  it.each(["DRAFT", "PUBLISHED"])("replaces the genres of a %s track", async (status) => {
    await saved({ status });
    expect(await update({ genreIds: ["genre-house", "genre-pop"] })).toEqual({});
    expect(db.rows[0]).toMatchObject({ genres: ["genre-house", "genre-pop"] });
  });

  it("lets a draft drop to no genre", async () => {
    await saved();
    expect(await update({ genreIds: [] })).toEqual({});
    expect(db.rows[0]).toMatchObject({ genres: [], title: "SOF-TEST Night" });
  });

  it("refuses to take the last genre from a published track and writes nothing", async () => {
    const before = await saved({ status: "PUBLISHED", isFeatured: true });
    const coverPath = await store("cover");
    expect(await update({ genreIds: [], coverPath })).toEqual({ error: "A published track needs at least one genre." });
    expect(db.rows).toEqual([before]);
    expect([await exists(before.coverPath), await exists(coverPath)]).toEqual([true, false]);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("still edits a published track that has no genre yet", async () => {
    const before = await saved({ status: "PUBLISHED", genres: [] });
    const coverPath = await store("cover");
    expect(await update({ genreIds: [], coverPath })).toEqual({});
    expect(db.rows[0]).toMatchObject({ title: "SOF-TEST Night", genres: [], coverPath });
    expect([await exists(before.coverPath), await exists(coverPath)]).toEqual([false, true]);
  });

  it("refuses to take the last genre when the draft is published while the upload is checked", async () => {
    const before = await saved();
    track.findFirst.mockImplementationOnce(async () => {
      const read = { ...db.rows[0] };
      Object.assign(db.rows[0], { status: "PUBLISHED" });
      return read;
    });
    expect((await update({ genreIds: [] })).error).toBeTruthy();
    expect(db.rows).toEqual([{ ...before, status: "PUBLISHED" }]);
  });

  it.each(WRONG_GENRES)("refuses %s, deletes the new cover and writes nothing", async (_name, genreIds) => {
    const before = await saved({ status: "PUBLISHED" });
    const coverPath = await store("cover");
    expect(await update({ genreIds, coverPath })).toEqual(BAD_GENRES);
    expect(db.rows).toEqual([before]);
    expect([await exists(before.coverPath), await exists(coverPath)]).toEqual([true, false]);
  });

  it("keeps the old cover and does not hide a database failure while the genres are saved", async () => {
    const before = await saved();
    const coverPath = await store("cover");
    track.update.mockRejectedValueOnce(new Error("database down"));
    await expect(update({ coverPath })).rejects.toThrow("database down");
    expect(db.rows).toEqual([before]);
    expect([await exists(before.coverPath), await exists(coverPath)]).toEqual([true, true]);
  });

  it("replaces the cover and deletes the old one", async () => {
    const before = await saved();
    const coverPath = await store("cover");
    expect(await update({ coverPath })).toEqual({});
    expect(db.rows[0]).toMatchObject({ coverPath });
    expect([await exists(coverPath), await exists(before.coverPath)]).toEqual([true, false]);
  });

  it("adds a cover to a track without one", async () => {
    await saved({ coverPath: null });
    const coverPath = await store("cover");
    await update({ coverPath });
    expect(db.rows[0]).toMatchObject({ coverPath });
    expect(await exists(coverPath)).toBe(true);
  });

  it.each([
    ["with good details", {}],
    ["with bad details", { title: "" }],
  ])("keeps the current cover when it is sent again %s", async (_name, sent) => {
    const before = await saved();
    await update({ ...sent, coverPath: before.coverPath });
    expect(db.rows[0]).toMatchObject({ coverPath: before.coverPath });
    expect(await exists(before.coverPath)).toBe(true);
  });

  it.each([
    ["another producer's track", { producerId: "them" }],
    ["a removed track", { status: "REMOVED" }],
  ])("changes and deletes nothing on %s", async (_name, row) => {
    const before = await saved(row);
    const coverPath = await store("cover");
    for (const sent of [{}, { coverPath }, { coverPath: before.coverPath }]) {
      expect((await update(sent)).error).toBeTruthy();
    }
    expect(db.rows).toEqual([before]);
    expect([await exists(before.coverPath), await exists(coverPath)]).toEqual([true, true]);
  });

  it.each([
    ["another producer's", { owner: "them" }],
    ["another track's", { trackId: "track-2" }],
  ])("refuses %s cover and deletes nothing", async (_name, where) => {
    const before = await saved();
    const coverPath = await store("cover", where);
    expect((await update({ coverPath })).error).toBeTruthy();
    expect(db.rows).toEqual([before]);
    expect([await exists(before.coverPath), await exists(coverPath)]).toEqual([true, true]);
  });

  it.each(["demo-1", "cm5x0k2ab0000xyz9q8w7e6r5"])("adds a cover to the existing track %s", async (id) => {
    await saved({ id, coverPath: null });
    const coverPath = await store("cover", { trackId: id });
    expect(await update({ trackId: id, coverPath })).toEqual({});
    expect(db.rows[0]).toMatchObject({ coverPath });
  });

  it("keeps the current cover when it comes back with the track id in another case", async () => {
    const before = await saved();
    const coverPath = before.coverPath.replace("/track-1/", "/TRACK-1/");
    expect((await update({ coverPath, title: "" })).error).toBeTruthy();
    expect((await update({ coverPath })).error).toBeTruthy();
    expect(db.rows).toEqual([before]);
    expect(await exists(before.coverPath)).toBe(true);
  });

  it("never takes the track's audio as its cover", async () => {
    const before = await saved();
    expect((await update({ coverPath: before.audioPath })).error).toBeTruthy();
    expect(db.rows).toEqual([before]);
    expect(await exists(before.audioPath)).toBe(true);
  });

  it.each([
    ["a page renamed to .png", { head: HEADS.html }, {}],
    ["an empty cover", { size: 0 }, {}],
    ["a cover over the limit", { size: RULES.cover.maxBytes + 1 }, {}],
    ["bad details", {}, { title: "" }],
  ])("refuses %s, deletes the new file and keeps the old cover", async (_name, file, wrong) => {
    const before = await saved();
    const coverPath = await store("cover", file);
    expect((await update({ ...wrong, coverPath })).error).toBeTruthy();
    expect(db.rows).toEqual([before]);
    expect([await exists(before.coverPath), await exists(coverPath)]).toEqual([true, false]);
  });

  it.each([
    ["is removed", { status: "REMOVED" }],
    ["changes owner", { producerId: "them" }],
  ])("writes nothing when the track %s while the upload is checked", async (_name, change) => {
    const before = await saved();
    const coverPath = await store("cover");
    track.findFirst.mockImplementationOnce(async () => {
      const read = { ...db.rows[0] };
      Object.assign(db.rows[0], change);
      return read;
    });
    expect((await update({ coverPath })).error).toBeTruthy();
    expect(db.rows).toEqual([{ ...before, ...change }]);
    expect([await exists(before.coverPath), await exists(coverPath)]).toEqual([true, false]);
  });
});

describe("changeMyTrack", () => {
  const change = (name: string, trackId = "track-1") => changeMyTrack(form({ trackId, change: name }));

  it("publishes a draft", async () => {
    const before = await saved();
    await change("publish");
    expect(db.rows).toEqual([{ ...before, status: "PUBLISHED" }]);
    refreshed();
  });

  it("leaves a draft without a genre as a draft, only refreshes", async () => {
    const before = await saved({ genres: [] });
    await change("publish");
    expect(db.rows).toEqual([before]);
    refreshed();
  });

  it("does not hide a database failure while publishing", async () => {
    const before = await saved();
    track.count.mockRejectedValueOnce(new Error("database down"));
    await expect(change("publish")).rejects.toThrow("database down");
    expect(db.rows).toEqual([before]);
  });

  it("moves a published track back to draft and takes it off the featured list", async () => {
    const before = await saved({ status: "PUBLISHED", isFeatured: true });
    await change("unpublish");
    expect(db.rows).toEqual([{ ...before, status: "DRAFT", isFeatured: false }]);
    refreshed();
  });

  it("deletes a draft with its files", async () => {
    const before = await saved();
    await change("delete");
    expect(db.rows).toEqual([]);
    expect([await exists(before.audioPath), await exists(before.coverPath)]).toEqual([false, false]);
    refreshed();
  });

  it("deletes a draft that has no cover", async () => {
    const before = await saved({ coverPath: null });
    await change("delete");
    expect(db.rows).toEqual([]);
    expect(await exists(before.audioPath)).toBe(false);
  });

  it.each([
    ["publish", "PUBLISHED"],
    ["publish", "REMOVED"],
    ["unpublish", "DRAFT"],
    ["unpublish", "REMOVED"],
    ["delete", "PUBLISHED"],
    ["delete", "REMOVED"],
  ])("does not %s a %s track, only refreshes", async (name, status) => {
    const before = await saved({ status, isFeatured: status === "PUBLISHED" });
    await change(name);
    expect(db.rows).toEqual([before]);
    expect([await exists(before.audioPath), await exists(before.coverPath)]).toEqual([true, true]);
    refreshed();
  });

  it.each([
    ["publish", "DRAFT"],
    ["unpublish", "PUBLISHED"],
    ["delete", "DRAFT"],
  ])("does not %s another producer's track", async (name, status) => {
    const before = await saved({ producerId: "them", status });
    await change(name);
    expect(db.rows).toEqual([before]);
    expect([await exists(before.audioPath), await exists(before.coverPath)]).toEqual([true, true]);
  });

  it("keeps the files when the draft is gone or published before the delete", async () => {
    const before = await saved();
    track.deleteMany.mockResolvedValueOnce({ count: 0 });
    await change("delete");
    expect([await exists(before.audioPath), await exists(before.coverPath)]).toEqual([true, true]);
  });

  it("rejects a change it does not know", async () => {
    const before = await saved({ status: "REMOVED" });
    await expect(change("restore")).rejects.toThrow();
    expect(db.rows).toEqual([before]);
  });
});
