import { mkdir, mkdtemp, open, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PUT } from "@/app/api/uploads/[...path]/route";
import { createUploadUrl, deleteFile, inspectFile, saveLocalUpload, sendAudio } from "@/lib/storage";
import { RULES } from "@/lib/upload-rules";

const { env, bucket, getViewer } = vi.hoisted(() => ({
  getViewer: vi.fn(),
  env: {
    STORAGE_DRIVER: "local",
    STORAGE_LOCAL_DIR: "",
    SUPABASE_URL: "http://supabase.invalid",
    SUPABASE_SECRET_KEY: "SOF-TEST",
    SUPABASE_BUCKET: "tracks",
  },
  bucket: { createSignedUploadUrl: vi.fn(), createSignedUrl: vi.fn(), remove: vi.fn() },
}));
vi.mock("server-only", () => ({}));
// The real file functions, with `open` wrapped so one test can make it fail.
vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs/promises")>();
  return { ...real, open: vi.fn(real.open) };
});
vi.mock("@/lib/env", () => ({ env }));
vi.mock("@/lib/session", () => ({ getViewer }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ storage: { from: () => bucket } }) }));

// `base` holds the storage folder and whatever a test puts beside it, so escapes are visible.
let base: string;

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "sof-uploads-"));
  env.STORAGE_DRIVER = "local";
  env.STORAGE_LOCAL_DIR = join(base, "storage");
  await mkdir(env.STORAGE_LOCAL_DIR);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Object.values(bucket).forEach((mock) => mock.mockReset());
  await rm(base, { recursive: true, force: true });
});

const PATH = "uploads/me/track-1/audio-0b6f1c2e-5d1a-4c3b-9a7e-2f4d8c9b1a10.mp3";
const stored = (path = PATH) => join(env.STORAGE_LOCAL_DIR, path);
const exists = (file: string) => readFile(file).then(() => true, () => false);

/** A request body that arrives in pieces and can break off part way. */
function body(chunks: string[], dropped = false) {
  const queue = chunks.map((chunk) => new TextEncoder().encode(chunk));
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      const next = queue.shift();
      if (next) controller.enqueue(next);
      else if (dropped) controller.error(new Error("connection lost"));
      else controller.close();
    },
  });
}

async function put(file: string, content: string) {
  await mkdir(join(file, ".."), { recursive: true });
  await writeFile(file, content);
}

describe("sendAudio with local storage", () => {
  it("sends the whole file or the asked-for part", async () => {
    await put(stored(), "ID3-0123456789");
    const all = await sendAudio(PATH, null);
    expect(all.status).toBe(200);
    expect(all.headers.get("content-type")).toBe("audio/mpeg");
    expect(await all.text()).toBe("ID3-0123456789");
    const part = await sendAudio(PATH, "bytes=4-7");
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 4-7/14");
    expect(await part.text()).toBe("0123");
  });

  it.each(["../outside.mp3", "notes.txt", "file.constructor", "cover.png", "missing.mp3"])(
    "answers 404 for %s",
    async (path) => {
      await put(join(base, "outside.mp3"), "secret");
      await put(stored("notes.txt"), "secret");
      await put(stored("file.constructor"), "secret");
      await put(stored("cover.png"), "secret");
      expect((await sendAudio(path, null)).status).toBe(404);
    },
  );
});

describe("local uploads", () => {
  it("hands out the local upload route as the address", async () => {
    expect(await createUploadUrl(PATH)).toBe(`/api/uploads/${PATH}`);
  });

  it("saves a file and reports its size and first 16 bytes", async () => {
    expect(await saveLocalUpload(PATH, body(["ID3-0123456789", "abcdefghij"]), 100)).toBe("saved");
    expect(await readFile(stored(), "utf8")).toBe("ID3-0123456789abcdefghij");
    expect(await inspectFile(PATH)).toEqual({ size: 24, head: new TextEncoder().encode("ID3-0123456789ab") });
  });

  it("reports a short or empty file as it is", async () => {
    await saveLocalUpload(PATH, body([]), 100);
    expect(await inspectFile(PATH)).toEqual({ size: 0, head: new Uint8Array() });
  });

  it("accepts a file exactly at the limit", async () => {
    expect(await saveLocalUpload(PATH, body(["12345", "67890"]), 10)).toBe("saved");
  });

  it("leaves no file when the upload is over the limit", async () => {
    expect(await saveLocalUpload(PATH, body(["12345", "67890", "x"]), 10)).toBe("too-large");
    expect(await readdir(join(stored(), ".."))).toEqual([]);
  });

  it("leaves no file when the connection drops", async () => {
    await expect(saveLocalUpload(PATH, body(["ID3"], true), 100)).rejects.toThrow("connection lost");
    expect(await exists(stored())).toBe(false);
  });

  it("never overwrites or removes a file that was already there", async () => {
    await put(stored(), "first upload");
    expect(await saveLocalUpload(PATH, body(["second"]), 100)).toBe("exists");
    expect(await saveLocalUpload(PATH, body(["far too long for the limit"]), 5)).toBe("exists");
    expect(await readFile(stored(), "utf8")).toBe("first upload");
  });

  it("deletes a file, and says nothing when it is already gone", async () => {
    await put(stored(), "ID3");
    await deleteFile(PATH);
    expect(await exists(stored())).toBe(false);
    await expect(deleteFile(PATH)).resolves.toBeUndefined();
    expect(console.error).not.toHaveBeenCalled();
  });

  it("logs a failed delete without throwing", async () => {
    await mkdir(stored(), { recursive: true });
    await expect(deleteFile(PATH)).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalled();
  });

  it("finds nothing where there is no file", async () => {
    expect(await inspectFile(PATH)).toBeNull();
    await mkdir(stored(), { recursive: true });
    expect(await inspectFile(PATH)).toBeNull();
  });

  it("throws when a file is there but can't be opened", async () => {
    await put(stored(), "ID3");
    vi.mocked(open).mockRejectedValueOnce(Object.assign(new Error("SOF-TEST busy"), { code: "EBUSY" }));
    await expect(inspectFile(PATH)).rejects.toThrow("SOF-TEST busy");
  });

  it.each([
    ["a parent path", () => "../outside.mp3"],
    ["a path that climbs out midway", () => "uploads/../../outside.mp3"],
    ["an absolute path", () => join(base, "outside.mp3")],
  ])("refuses %s everywhere", async (_name, path) => {
    const outside = join(base, "outside.mp3");
    await expect(createUploadUrl(path())).rejects.toThrow(/outside/i);
    await expect(saveLocalUpload(path(), body(["new"]), 100)).rejects.toThrow(/outside/i);
    expect(await exists(outside)).toBe(false);
    await put(outside, "keep me");
    expect(await inspectFile(path())).toBeNull();
    await deleteFile(path());
    expect(await readFile(outside, "utf8")).toBe("keep me");
  });
});

describe("Supabase uploads", () => {
  const signedRead = (response: Response) => {
    bucket.createSignedUrl.mockResolvedValue({ data: { signedUrl: "http://supabase.invalid/signed" }, error: null });
    const fetch = vi.fn().mockResolvedValue(response);
    vi.stubGlobal("fetch", fetch);
    return fetch;
  };

  beforeEach(() => void (env.STORAGE_DRIVER = "supabase"));

  it("asks for a signed upload address that cannot overwrite", async () => {
    bucket.createSignedUploadUrl.mockResolvedValue({ data: { signedUrl: "http://supabase.invalid/put" }, error: null });
    expect(await createUploadUrl(PATH)).toBe("http://supabase.invalid/put");
    expect(bucket.createSignedUploadUrl.mock.calls).toEqual([[PATH]]);
  });

  it("throws when Supabase gives no upload address", async () => {
    bucket.createSignedUploadUrl.mockResolvedValue({ data: null, error: { message: "no bucket" } });
    await expect(createUploadUrl(PATH)).rejects.toThrow();
  });

  it("reads the first 16 bytes and takes the size from Content-Range", async () => {
    const fetch = signedRead(
      new Response("ID3-0123456789ab", { status: 206, headers: { "Content-Range": "bytes 0-15/5000" } }),
    );
    expect(await inspectFile(PATH)).toEqual({ size: 5000, head: new TextEncoder().encode("ID3-0123456789ab") });
    expect(fetch.mock.calls[0][1].headers).toEqual({ Range: "bytes=0-15" });
  });

  it.each([
    ["an empty file (416)", new Response("nope", { status: 416, headers: { "Content-Range": "bytes */0" } })],
    ["an empty file (200)", new Response(null, { status: 200, headers: { "Content-Length": "0" } })],
  ])("reports size 0 for %s", async (_name, response) => {
    signedRead(response);
    expect(await inspectFile(PATH)).toEqual({ size: 0, head: new Uint8Array() });
  });

  it("returns null when there is no such file", async () => {
    bucket.createSignedUrl.mockResolvedValue({ data: null, error: { message: "Object not found", statusCode: "404" } });
    expect(await inspectFile(PATH)).toBeNull();
    signedRead(new Response("gone", { status: 404 }));
    expect(await inspectFile(PATH)).toBeNull();
  });

  it.each([
    ["the whole file", new Response("ID3", { status: 200 })],
    ["a server error", new Response("nope", { status: 503 })],
    ["no size", new Response("ID3", { status: 206, headers: { "Content-Range": "bytes 0-2/*" } })],
  ])("throws when the answer is %s", async (_name, response) => {
    signedRead(response);
    await expect(inspectFile(PATH)).rejects.toThrow();
  });

  it("throws when the file cannot be signed or fetched", async () => {
    bucket.createSignedUrl.mockResolvedValue({ data: null, error: { message: "down", statusCode: "500" } });
    await expect(inspectFile(PATH)).rejects.toThrow();
    signedRead(new Response()).mockRejectedValue(new Error("offline"));
    await expect(inspectFile(PATH)).rejects.toThrow();
  });

  it("deletes through the bucket and only logs a failure", async () => {
    bucket.remove.mockResolvedValue({ data: [], error: null });
    await deleteFile(PATH);
    expect(bucket.remove).toHaveBeenCalledWith([PATH]);
    bucket.remove.mockResolvedValue({ data: null, error: { message: "denied" } });
    await expect(deleteFile(PATH)).resolves.toBeUndefined();
    bucket.remove.mockRejectedValue(new Error("offline"));
    await expect(deleteFile(PATH)).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledTimes(2);
  });
});

describe("PUT /api/uploads/[...path]", () => {
  const COVER = "uploads/me/track-1/cover-0b6f1c2e-5d1a-4c3b-9a7e-2f4d8c9b1a10.png";
  const viewer = (role = "PRODUCER", profile: string | null = "APPROVED", id = "me") => ({
    id,
    role,
    status: "ACTIVE",
    emailVerified: true,
    producerProfile: profile && { status: profile },
  });
  const send = (path: string, content?: string | Uint8Array<ArrayBuffer>) =>
    PUT(new Request(`http://localhost/api/uploads/${path}`, { method: "PUT", body: content }), {
      params: Promise.resolve({ path: path.split("/") }),
    });
  const nothingSaved = async () => expect(await readdir(env.STORAGE_LOCAL_DIR)).toEqual([]);

  beforeEach(() => void getViewer.mockReset().mockResolvedValue(viewer()));

  it("saves the owner's file and answers 201", async () => {
    expect((await send(PATH, "ID3-song")).status).toBe(201);
    expect(await readFile(stored(), "utf8")).toBe("ID3-song");
  });

  it("does not exist when storage is Supabase", async () => {
    env.STORAGE_DRIVER = "supabase";
    expect((await send(PATH, "ID3")).status).toBe(404);
    await nothingSaved();
  });

  it("answers 401 to someone signed out or suspended", async () => {
    getViewer.mockResolvedValue(null);
    expect((await send(PATH, "ID3")).status).toBe(401);
    await nothingSaved();
  });

  it.each([
    ["a listener", viewer("LISTENER", null)],
    ["an admin with an approved profile", viewer("ADMIN", "APPROVED")],
    ["a revoked producer", viewer("PRODUCER", "REVOKED")],
    ["a pending producer", viewer("PRODUCER", "PENDING")],
    ["another producer", viewer("PRODUCER", "APPROVED", "someone-else")],
    ["a listener whose email is not verified", { ...viewer("LISTENER", null), emailVerified: false }],
  ])("answers 403 to %s and saves nothing", async (_name, who) => {
    getViewer.mockResolvedValue(who);
    const response = await send(PATH, "ID3");
    expect(response.status).toBe(403);
    expect(await response.text()).toBe("You can't upload files");
    await nothingSaved();
  });

  it("tells a producer whose email is not verified to verify it, and saves nothing", async () => {
    getViewer.mockResolvedValue({ ...viewer(), emailVerified: false });
    const response = await send(PATH, "ID3");
    expect(response.status).toBe(403);
    expect(await response.text()).toBe("Verify your email address first. Open Studio to get a new link.");
    await nothingSaved();
  });

  it.each(["uploads/me/track-1/audio-mine.mp3", "uploads/me/../../outside.mp3", "demo/song.mp3"])(
    "answers 400 to the path %s",
    async (path) => {
      expect((await send(path, "ID3")).status).toBe(400);
      await nothingSaved();
    },
  );

  it("answers 400 when there is no file", async () => {
    expect((await send(PATH)).status).toBe(400);
    await nothingSaved();
  });

  it("answers 413 over the limit for the kind in the path", async () => {
    const overCover = new Uint8Array(RULES.cover.maxBytes + 1);
    expect((await send(COVER, overCover)).status).toBe(413);
    expect(await exists(stored(COVER))).toBe(false);
    expect((await send(PATH, overCover)).status).toBe(201);
  });

  it("answers 409 for a path that already has a file, and keeps it", async () => {
    await put(stored(), "first upload");
    expect((await send(PATH, "second")).status).toBe(409);
    expect(await readFile(stored(), "utf8")).toBe("first upload");
  });
});
