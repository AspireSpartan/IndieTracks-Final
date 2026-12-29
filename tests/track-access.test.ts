import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as cover } from "@/app/api/tracks/[id]/cover/route";
import { GET as stream } from "@/app/api/tracks/[id]/stream/route";
import { findPlayableTrack } from "@/lib/track-access";

type Row = Record<string, unknown>;

// A small track table that honours every filter and `select`, so a filter missing from the code shows in the answers.
const { env, db, getViewer } = vi.hoisted(() => {
  const db = { rows: [] as Record<string, unknown>[] };
  return { db, env: { STORAGE_DRIVER: "local", STORAGE_LOCAL_DIR: "" }, getViewer: vi.fn() };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ env }));
vi.mock("@/lib/session", () => ({ getViewer }));
vi.mock("@/lib/db", () => {
  const matches = (row: Row, where: Row): boolean =>
    Object.entries(where).every(([key, want]) =>
      typeof want === "object" && want !== null ? matches(row[key] as Row, want as Row) : row[key] === want,
    );
  const findFirst = async ({ where, select }: { where: Row; select: Row }) => {
    const row = db.rows.find((each) => matches(each, where));
    return row ? Object.fromEntries(Object.keys(select).map((key) => [key, row[key]])) : null;
  };
  return { prisma: { track: { findFirst } } };
});

const producer = { status: "ACTIVE", producerProfile: { status: "APPROVED" } };
const row = (id: string, status: string, extra: Row = {}) => ({
  id,
  status,
  producerId: "me",
  producer,
  audioPath: `uploads/me/${id}/audio-${id}.mp3`,
  coverPath: `uploads/me/${id}/cover-${id}.png`,
  ...extra,
});

const viewer = (id: string, role = "PRODUCER") => ({ id, role, status: "ACTIVE" });
const signedOut = null;
const owner = viewer("me");
const other = viewer("someone-else");
const listener = viewer("a-listener", "LISTENER");
const admin = viewer("boss", "ADMIN");

let folder: string;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "sof-covers-"));
  env.STORAGE_LOCAL_DIR = folder;
  db.rows = [
    row("public", "PUBLISHED"),
    row("draft", "DRAFT"),
    row("removed", "REMOVED"),
    row("hidden", "PUBLISHED", { producer: { ...producer, status: "SUSPENDED" } }),
    row("revoked", "PUBLISHED", { producer: { status: "ACTIVE", producerProfile: { status: "REVOKED" } } }),
  ];
  for (const { audioPath, coverPath } of db.rows) {
    for (const path of [audioPath, coverPath] as string[]) await put(path, `SOF-TEST ${path}`);
  }
  getViewer.mockReset().mockResolvedValue(signedOut);
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

async function put(path: string, content: string) {
  await mkdir(dirname(join(folder, path)), { recursive: true });
  await writeFile(join(folder, path), content);
}

/** Every case of who may load which track. `true` means they get the files. */
const ACCESS = [
  ["public", "signed out", signedOut, true],
  ["public", "another producer", other, true],
  ...["draft", "removed", "hidden", "revoked"].flatMap((id) => [
    [id, "signed out", signedOut, false],
    [id, "a listener", listener, false],
    [id, "another producer", other, false],
    [id, "the owner", owner, true],
    [id, "an admin", admin, true],
  ]),
] as [string, string, ReturnType<typeof viewer> | null, boolean][];

type Handler = (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>;
const get = (handler: Handler, id: string) =>
  handler(new Request(`http://localhost/api/tracks/${id}`), { params: Promise.resolve({ id }) });

describe("GET /api/tracks/[id]/stream", () => {
  it.each(ACCESS)("track %s for %s", async (id, _who, who, allowed) => {
    getViewer.mockResolvedValue(who);
    const response = await get(stream, id);
    expect(response.status).toBe(allowed ? 200 : 404);
    if (allowed) expect(await response.text()).toBe(`SOF-TEST uploads/me/${id}/audio-${id}.mp3`);
  });

  it("still plays a demo track, whose file is not an upload", async () => {
    db.rows = [row("demo", "PUBLISHED", { audioPath: "demo/demo.wav", coverPath: null })];
    await put("demo/demo.wav", "SOF-TEST demo");
    const response = await get(stream, "demo");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("audio/wav");
  });
});

describe("findPlayableTrack", () => {
  it.each(ACCESS)("track %s for %s", async (id, _who, who, allowed) => {
    getViewer.mockResolvedValue(who);
    expect(await findPlayableTrack(id)).toEqual(
      allowed ? { audioPath: `uploads/me/${id}/audio-${id}.mp3`, coverPath: `uploads/me/${id}/cover-${id}.png` } : null,
    );
  });

  it("finds nothing for an unknown id", async () => {
    getViewer.mockResolvedValue(admin);
    expect(await findPlayableTrack("nope")).toBeNull();
  });
});

describe("GET /api/tracks/[id]/cover", () => {
  it.each(ACCESS)("track %s for %s", async (id, _who, who, allowed) => {
    getViewer.mockResolvedValue(who);
    const response = await get(cover, id);
    expect(response.status).toBe(allowed ? 200 : 404);
    if (allowed) expect(await response.text()).toBe(`SOF-TEST uploads/me/${id}/cover-${id}.png`);
  });

  it("answers 404 for a track without a cover", async () => {
    db.rows = [row("bare", "PUBLISHED", { coverPath: null })];
    expect((await get(cover, "bare")).status).toBe(404);
  });

  it("answers 404 for an unknown id", async () => {
    expect((await get(cover, "nope")).status).toBe(404);
  });
});
