import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { removeProfilePicture, setProfilePicture } from "@/actions/profile-picture";
import { startUpload } from "@/actions/tracks";
import { GET as pictureRoute } from "@/app/api/artists/[id]/picture/route";
import { findArtistPicture, publicArtists } from "@/lib/artists";
import { pictureUrl } from "@/lib/cover-url";
import { RULES } from "@/lib/upload-rules";
import { matches } from "./fake-where";

type Row = Record<string, unknown>;
type Where = { where: Row };
type Read = Where & { select: Row };

// A small profile table that honours every filter and `select`, so a filter missing from the code shows in the answers.
const { env, db, log, writes, hooks, prisma, getViewer, requireProducer, revalidatePath, bucket } = vi.hoisted(() => {
  const db = { profiles: [] as Record<string, unknown>[] };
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
    /** The data of every write, in order. */
    writes: [] as Record<string, unknown>[],
    hooks,
    prisma: {
      producerProfile: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
      $transaction: vi.fn(),
    },
    getViewer: vi.fn(),
    requireProducer: vi.fn(),
    revalidatePath: vi.fn(),
    bucket: { createSignedUrl: vi.fn(), remove: vi.fn() },
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ env }));
vi.mock("@/lib/db", () => ({ prisma }));
vi.mock("@/lib/session", () => ({ getViewer, requireProducer }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ storage: { from: () => bucket } }),
}));

const HEADS = {
  png: Buffer.from("\x89PNG\r\n\x1a\nSOF-TEST", "latin1"),
  html: Buffer.from("<!doctype html>"),
};
const UPLOAD_AGAIN = { error: "Upload the file again." };
const BAD_PICTURE = { error: "Choose a JPG, PNG or WebP image of up to 5 MB." };

let base: string;

const exists = (path: string) => readFile(join(base, path)).then(() => true, () => false);

/** Stores a file under a new upload path and returns the path. A size pads or cuts the file. */
async function store({ owner = "me", id = "profile-me", kind = "cover", head = HEADS.png, size = -1 } = {}) {
  const path = `uploads/${owner}/${id}/${kind}-${randomUUID()}.${kind === "audio" ? "mp3" : "png"}`;
  await mkdir(dirname(join(base, path)), { recursive: true });
  await writeFile(join(base, path), head);
  if (size >= 0) await truncate(join(base, path), size);
  return path;
}

const row = (id: string) => db.profiles.find((each) => each.id === id)!;
const pictureOf = (id: string) => row(id).picturePath as string;

async function profile(userId: string, fields: Row = {}) {
  const id = `profile-${userId}`;
  db.profiles.push({
    id,
    userId,
    status: "APPROVED",
    user: { status: "ACTIVE" },
    picturePath: await store({ owner: userId, id }),
    ...fields,
  });
}

/** The signed-in producer as the session reads them: fresh, with the whole profile. */
function signIn(fields: Row = {}) {
  requireProducer.mockImplementation(async () => ({
    id: "me",
    role: "PRODUCER",
    status: "ACTIVE",
    emailVerified: true,
    producerProfile: { ...row("profile-me") },
    ...fields,
  }));
}

const picked = (from: Row, select: Row) => Object.fromEntries(Object.keys(select).map((key) => [key, from[key]]));

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "sof-profile-picture-"));
  env.STORAGE_DRIVER = "local";
  env.STORAGE_LOCAL_DIR = base;
  db.profiles = [];
  await profile("me");
  await profile("other");
  await profile("pending", { status: "PENDING" });
  await profile("rejected", { status: "REJECTED" });
  await profile("suspended", { user: { status: "SUSPENDED" } });

  log.length = 0;
  writes.length = 0;
  hooks.before = async () => {};
  hooks.commit = async () => {};
  signIn();
  getViewer.mockResolvedValue(null);
  vi.spyOn(console, "error").mockImplementation(() => {});

  prisma.producerProfile.findFirst.mockImplementation(async ({ where, select }: Read) => {
    log.push("profile.findFirst");
    const found = db.profiles.find((each) => matches(each, where));
    return found ? picked(found, select) : null;
  });
  prisma.producerProfile.findUnique.mockImplementation(async ({ where, select }: Read) => {
    log.push("profile.findUnique");
    const found = db.profiles.find((each) => matches(each, where));
    return found ? picked(found, select) : null;
  });
  prisma.producerProfile.update.mockImplementation(async ({ where, data }: Where & { data: Row }) => {
    log.push("profile.update");
    writes.push(data);
    const found = db.profiles.find((each) => matches(each, where));
    if (!found) throw new Error("The fake table has no such row to update");
    Object.assign(found, data);
    return { id: found.id };
  });
  // Like a real transaction, a callback or a commit that throws leaves no change behind.
  prisma.$transaction.mockImplementation(async (run: (tx: typeof prisma) => unknown) => {
    await hooks.before();
    const before = structuredClone(db.profiles);
    log.push("begin");
    try {
      const result = await run(prisma);
      await hooks.commit();
      log.push("commit");
      return result;
    } catch (error) {
      db.profiles = before;
      throw error;
    }
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
  await rm(base, { recursive: true, force: true });
});

const refreshed = () => {
  expect(revalidatePath).toHaveBeenCalledWith("/studio", "layout");
  expect(revalidatePath).toHaveBeenCalledWith("/(listener)", "layout");
};

/** Whether each profile's saved picture is still there. */
const pictureFiles = () => Promise.all(db.profiles.map((each) => exists(each.picturePath as string)));
const ALL_THERE = [true, true, true, true, true];

describe("not an approved producer", () => {
  it.each([
    ["setProfilePicture", async () => setProfilePicture({ coverPath: await store() })],
    ["removeProfilePicture", () => removeProfilePicture()],
  ])("%s reads, writes and deletes nothing", async (_name, act) => {
    requireProducer.mockRejectedValue(new Error("NEXT_REDIRECT"));

    await expect(act()).rejects.toThrow("NEXT_REDIRECT");

    expect(log).toEqual([]);
    expect(await pictureFiles()).toEqual(ALL_THERE);
  });
});

describe("setProfilePicture", () => {
  it("is refused for an unverified email before storage is touched", async () => {
    signIn({ emailVerified: false });
    env.STORAGE_DRIVER = "supabase";

    const answer = await setProfilePicture({ coverPath: await store() });

    expect(answer).toEqual({ error: "Verify your email address first. Open Studio to get a new link." });
    expect(bucket.createSignedUrl).not.toHaveBeenCalled();
    expect(bucket.remove).not.toHaveBeenCalled();
    expect(log).toEqual([]);
  });

  it("saves the new picture, deletes the old one and writes nothing else", async () => {
    const old = pictureOf("profile-me");
    const others = pictureOf("profile-other");
    const next = await store();

    expect(await setProfilePicture({ coverPath: next, status: "APPROVED" } as { coverPath: string })).toEqual({});

    expect(pictureOf("profile-me")).toBe(next);
    expect(pictureOf("profile-other")).toBe(others);
    expect(await exists(next)).toBe(true);
    expect(await exists(old)).toBe(false);
    expect(writes.map((data) => Object.keys(data))).toEqual([["updatedAt"], ["picturePath"]]);
    refreshed();
  });

  it("adds a picture to a profile without one", async () => {
    row("profile-me").picturePath = null;
    const next = await store();

    expect(await setProfilePicture({ coverPath: next })).toEqual({});

    expect(pictureOf("profile-me")).toBe(next);
  });

  it("takes the path startUpload gives for a cover under the profile's id", async () => {
    const upload = await startUpload({ kind: "cover", extension: "png", size: 100, trackId: "profile-me" });
    if ("error" in upload) throw new Error(upload.error);
    await writeFile(join(base, upload.path), HEADS.png);

    expect(await setProfilePicture({ coverPath: upload.path })).toEqual({});
    expect(pictureOf("profile-me")).toBe(upload.path);
  });

  it.each([
    ["another producer's upload", () => store({ owner: "other" })],
    ["another producer's upload under my profile id", () => store({ owner: "other", id: "profile-me" })],
    ["another producer's picture in use", async () => pictureOf("profile-other")],
    ["my upload under another profile's id", () => store({ id: "profile-other" })],
    ["a track's cover", () => store({ id: "track-1" })],
    ["an audio file", () => store({ kind: "audio" })],
    ["the profile id in another case", () => store({ id: "PROFILE-ME" })],
  ])("refuses %s and deletes nothing", async (_name, make) => {
    const path = await make();
    const old = pictureOf("profile-me");

    expect(await setProfilePicture({ coverPath: path })).toEqual(UPLOAD_AGAIN);

    expect(pictureOf("profile-me")).toBe(old);
    expect(await exists(path)).toBe(true);
    expect(await pictureFiles()).toEqual(ALL_THERE);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("refuses a path that is no upload", async () => {
    expect(await setProfilePicture({ coverPath: "../cover.png" })).toEqual(UPLOAD_AGAIN);
    expect(await setProfilePicture({ coverPath: 7 as unknown as string })).toEqual(UPLOAD_AGAIN);
  });

  it.each([
    ["is not an image", { head: HEADS.html }],
    ["is over 5 MB", { size: RULES.cover.maxBytes + 1 }],
    ["is empty", { size: 0 }],
  ])("refuses a file that %s, deletes it and keeps the old picture", async (_name, file) => {
    const old = pictureOf("profile-me");
    const next = await store(file);

    expect(await setProfilePicture({ coverPath: next })).toEqual(BAD_PICTURE);

    expect(await exists(next)).toBe(false);
    expect(pictureOf("profile-me")).toBe(old);
    expect(await exists(old)).toBe(true);
  });

  it("keeps the file when storage can't be read just now", async () => {
    env.STORAGE_DRIVER = "supabase";
    bucket.createSignedUrl.mockResolvedValue({ data: null, error: { message: "SOF-TEST down", statusCode: "500" } });
    const old = pictureOf("profile-me");

    const answer = await setProfilePicture({ coverPath: await store() });

    expect(answer).toEqual({ error: "The upload could not be checked. Try again." });
    expect(bucket.remove).not.toHaveBeenCalled();
    expect(pictureOf("profile-me")).toBe(old);
  });

  it("does nothing when the saved path is sent back", async () => {
    const path = pictureOf("profile-me");
    await writeFile(join(base, path), HEADS.html);

    expect(await setProfilePicture({ coverPath: path })).toEqual({});

    expect(await exists(path)).toBe(true);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("locks the profile before it reads the picture it replaces", async () => {
    await setProfilePicture({ coverPath: await store() });

    expect(log).toEqual(["begin", "profile.update", "profile.findUnique", "profile.update", "commit"]);
  });

  it("still has the old file when the change is committed", async () => {
    const old = pictureOf("profile-me");
    let atCommit: boolean | undefined;
    hooks.commit = async () => {
      atCommit = await exists(old);
    };

    await setProfilePicture({ coverPath: await store() });

    expect(atCommit).toBe(true);
    expect(await exists(old)).toBe(false);
  });

  it("deletes nothing when the change can't be committed", async () => {
    const old = pictureOf("profile-me");
    const next = await store();
    hooks.commit = async () => {
      throw new Error("SOF-TEST commit failed");
    };

    await expect(setProfilePicture({ coverPath: next })).rejects.toThrow("SOF-TEST");

    expect(pictureOf("profile-me")).toBe(old);
    expect([await exists(old), await exists(next)]).toEqual([true, true]);
  });

  it("deletes the picture another request saved in the meantime", async () => {
    const between = await store();
    const next = await store();
    hooks.before = async () => {
      row("profile-me").picturePath = between;
    };

    await setProfilePicture({ coverPath: next });

    expect(pictureOf("profile-me")).toBe(next);
    expect(await exists(between)).toBe(false);
  });

  it("keeps the file when another request saved the same one in the meantime", async () => {
    const next = await store();
    hooks.before = async () => {
      row("profile-me").picturePath = next;
    };

    expect(await setProfilePicture({ coverPath: next })).toEqual({});

    expect(await exists(next)).toBe(true);
  });
});

describe("removeProfilePicture", () => {
  it("removes the picture and its file, and no one else's", async () => {
    const old = pictureOf("profile-me");
    const others = pictureOf("profile-other");

    await removeProfilePicture();

    expect(row("profile-me").picturePath).toBeNull();
    expect(pictureOf("profile-other")).toBe(others);
    expect(await exists(old)).toBe(false);
    expect(await exists(others)).toBe(true);
    refreshed();
  });

  it("still works for a producer whose email is not verified", async () => {
    signIn({ emailVerified: false });
    const old = pictureOf("profile-me");

    await removeProfilePicture();

    expect(row("profile-me").picturePath).toBeNull();
    expect(await exists(old)).toBe(false);
  });

  it("does nothing to a profile without a picture", async () => {
    row("profile-me").picturePath = null;

    await removeProfilePicture();

    expect(row("profile-me").picturePath).toBeNull();
    refreshed();
  });

  it("locks the profile, and keeps the file until the change is committed", async () => {
    const old = pictureOf("profile-me");
    let atCommit: boolean | undefined;
    hooks.commit = async () => {
      atCommit = await exists(old);
    };

    await removeProfilePicture();

    expect(log).toEqual(["begin", "profile.update", "profile.findUnique", "profile.update", "commit"]);
    expect(atCommit).toBe(true);
  });

  it("keeps the picture when the change can't be committed", async () => {
    const old = pictureOf("profile-me");
    hooks.commit = async () => {
      throw new Error("SOF-TEST commit failed");
    };

    await expect(removeProfilePicture()).rejects.toThrow("SOF-TEST");

    expect(pictureOf("profile-me")).toBe(old);
    expect(await exists(old)).toBe(true);
  });
});

describe("pictureUrl", () => {
  it("is null without a picture", () => {
    expect(pictureUrl({ id: "profile-me", picturePath: null })).toBeNull();
  });

  it("names the profile and the file's version, never the storage path", () => {
    const url = pictureUrl({ id: "profile-me", picturePath: "uploads/me/profile-me/cover-SOF-TEST-abcd1234.png" });

    expect(url).toBe("/api/artists/profile-me/picture?v=abcd1234");
  });
});

const viewer = (id: string, role = "PRODUCER") => ({ id, role, status: "ACTIVE" });

describe("who can load an artist's picture", () => {
  const get = (id: string) =>
    pictureRoute(new Request(`http://test/api/artists/${id}/picture`), { params: Promise.resolve({ id }) });
  const everyone = [null, viewer("a-listener", "LISTENER"), viewer("boss", "ADMIN")];

  it("shows approved producers with an active account only", () => {
    expect(publicArtists).toEqual({ status: "APPROVED", user: { status: "ACTIVE" } });
  });

  it.each([...everyone, viewer("me")])("sends a public artist's picture to %o", async (who) => {
    getViewer.mockResolvedValue(who);

    const response = await get("profile-me");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toBe("private, max-age=300");
    expect(Buffer.from(await response.arrayBuffer())).toEqual(HEADS.png);
  });

  // No exception for the owner or an admin.
  it.each(["pending", "rejected", "suspended"])("gives 404 to everyone for a %s artist", async (name) => {
    for (const who of [...everyone, viewer(name)]) {
      getViewer.mockResolvedValue(who);
      expect(await findArtistPicture(`profile-${name}`)).toBeNull();
      expect((await get(`profile-${name}`)).status).toBe(404);
    }
  });

  it("gives 404 for an artist without a picture and for an unknown id", async () => {
    row("profile-me").picturePath = null;

    expect((await get("profile-me")).status).toBe(404);
    expect((await get("nothing")).status).toBe(404);
  });
});
