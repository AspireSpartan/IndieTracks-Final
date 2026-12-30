import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import HomePage from "@/app/(listener)/home/page";
import { Cover } from "@/components/tracks/cover";
import { coverUrl } from "@/lib/cover-url";
import { sendAudio, sendCover } from "@/lib/storage";
import { getHomeTracks } from "@/lib/tracks";

const { env, bucket, findMany } = vi.hoisted(() => ({
  env: {
    STORAGE_DRIVER: "local",
    STORAGE_LOCAL_DIR: "",
    SUPABASE_URL: "http://supabase.invalid",
    SUPABASE_SECRET_KEY: "SOF-TEST",
    SUPABASE_BUCKET: "tracks",
  },
  bucket: { createSignedUrl: vi.fn() },
  findMany: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ env }));
vi.mock("@/lib/db", () => ({ prisma: { track: { findMany } } }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ storage: { from: () => bucket } }) }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/components/player/play-button", () => ({ PlayButton: () => null }));
vi.mock("@/components/library/favorite-button", () => ({ FavoriteButton: () => null }));
vi.mock("@/components/library/add-to-playlist-button", () => ({ AddToPlaylistButton: () => null }));

const COVER = "uploads/me/t1/cover-0b6f1c2e-5d1a-4c3b-9a7e-2f4d8c9b1a10.png";

describe("coverUrl", () => {
  it("is null for a track without a cover", () => {
    expect(coverUrl({ id: "t1", coverPath: null })).toBeNull();
  });

  it("points at the cover route, versioned by the end of the file name", () => {
    expect(coverUrl({ id: "t1", coverPath: COVER })).toBe("/api/tracks/t1/cover?v=8c9b1a10");
  });

  it("changes when the file changes", () => {
    const next = COVER.replace("8c9b1a10", "8c9b1a11");
    expect(coverUrl({ id: "t1", coverPath: next })).not.toBe(coverUrl({ id: "t1", coverPath: COVER }));
  });

  it("takes nothing from the folders when the file name is short", () => {
    expect(coverUrl({ id: "t1", coverPath: "uploads/me/t1/a.png" })).toBe("/api/tracks/t1/cover?v=a");
  });
});

describe("sending covers", () => {
  let base: string;

  beforeEach(async () => {
    base = await mkdtemp(join(tmpdir(), "sof-send-"));
    env.STORAGE_DRIVER = "local";
    env.STORAGE_LOCAL_DIR = join(base, "storage");
    bucket.createSignedUrl.mockReset().mockResolvedValue({ data: { signedUrl: "http://supabase.invalid/signed" }, error: null });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(base, { recursive: true, force: true });
  });

  async function put(path: string) {
    await mkdir(dirname(join(env.STORAGE_LOCAL_DIR, path)), { recursive: true });
    await writeFile(join(env.STORAGE_LOCAL_DIR, path), "SOF-TEST bytes");
  }

  it.each([
    ["jpg", "image/jpeg"],
    ["png", "image/png"],
    ["webp", "image/webp"],
  ])("sends a local %s as %s, kept by the browser for five minutes only", async (extension, type) => {
    await put(`cover.${extension}`);
    const response = await sendCover(`cover.${extension}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(type);
    expect(response.headers.get("cache-control")).toBe("private, max-age=300");
    expect(await response.text()).toBe("SOF-TEST bytes");
  });

  it("keeps audio out of every cache", async () => {
    await put("song.mp3");
    expect((await sendAudio("song.mp3", null)).headers.get("cache-control")).toBe("private, no-store");
  });

  it.each(["local", "supabase"])("never serves audio as a cover or an image as audio (%s)", async (driver) => {
    env.STORAGE_DRIVER = driver;
    for (const path of ["song.mp3", "song.wav", "song.flac", "cover.svg", "cover.constructor", "cover"]) {
      await put(path);
      expect((await sendCover(path)).status).toBe(404);
    }
    for (const path of ["cover.jpg", "cover.png", "cover.webp"]) {
      await put(path);
      expect((await sendAudio(path, null)).status).toBe(404);
    }
    expect(bucket.createSignedUrl).not.toHaveBeenCalled();
  });

  it("answers 404 for a missing cover or a path outside the storage folder", async () => {
    await writeFile(join(base, "outside.png"), "secret");
    expect((await sendCover("missing.png")).status).toBe(404);
    expect((await sendCover("../outside.png")).status).toBe(404);
  });

  it("redirects to Supabase with the same cache rule for each kind", async () => {
    env.STORAGE_DRIVER = "supabase";
    const image = await sendCover(COVER);
    expect(image.status).toBe(302);
    expect(image.headers.get("location")).toBe("http://supabase.invalid/signed");
    expect(image.headers.get("cache-control")).toBe("private, max-age=300");
    const audio = await sendAudio("song.mp3", null);
    expect(audio.status).toBe(302);
    expect(audio.headers.get("cache-control")).toBe("private, no-store");
  });

  it("answers 502 when Supabase can't sign a cover", async () => {
    env.STORAGE_DRIVER = "supabase";
    bucket.createSignedUrl.mockResolvedValue({ data: null, error: { message: "down" } });
    expect((await sendCover(COVER)).status).toBe(502);
  });
});

const card = (id: string, coverPath: string | null) => ({
  id,
  title: `SOF-TEST ${id}`,
  artist: "SOF-TEST",
  coverPath,
  producer: { producerProfile: { id: `profile-${id}` } },
});

/** Answers each list query with its own tracks, giving back only the selected columns, as Prisma does. */
function homeRows(...lists: ReturnType<typeof card>[][]) {
  findMany.mockReset();
  for (const list of lists) {
    findMany.mockImplementationOnce(async ({ select }: { select: Record<string, boolean> }) =>
      list.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => select[key]))),
    );
  }
}

describe("getHomeTracks", () => {
  it("gives cover addresses and never storage paths", async () => {
    const rows = [card("t1", COVER), card("t2", null)];
    homeRows(rows, rows, rows);
    const lists = await getHomeTracks();
    for (const list of [lists.featured, lists.releases, lists.top]) {
      expect(list.map((track) => track.coverUrl)).toEqual(["/api/tracks/t1/cover?v=8c9b1a10", null]);
      expect(list.some((track) => "coverPath" in track)).toBe(false);
    }
    expect(JSON.stringify(lists)).not.toContain("uploads/");
  });
});

describe("Cover", () => {
  const render = (props: { src?: string | null; className?: string }) =>
    renderToStaticMarkup(createElement(Cover, { id: "t1", ...props }));
  const classes = (html: string) => /class="([^"]*)"/.exec(html)![1].split(" ");

  it.each([undefined, null])("shows only the generated art when src is %s", (src) => {
    const html = render({ src });
    expect(html).not.toContain("<img");
    expect(html).toContain("linear-gradient");
    expect(html).toContain("<svg");
  });

  it("lays the image over the generated art, which stays for when the image fails", () => {
    const html = render({ src: "/api/tracks/t1/cover?v=1" });
    expect(html).toMatch(/<img[^>]* src="\/api\/tracks\/t1\/cover\?v=1"/);
    expect(html).toMatch(/<img[^>]* alt=""/);
    expect(html).toMatch(/<img[^>]* loading="lazy"/);
    expect(html).toMatch(/<img[^>]* class="absolute inset-0 size-full object-cover"/);
    expect(html).toContain("linear-gradient");
    expect(html).toContain("<svg");
  });

  it("clips the image to its box, and lets the caller position that box", () => {
    expect(classes(render({ className: "size-12" }))).toEqual(expect.arrayContaining(["relative", "overflow-hidden"]));
    const placed = classes(render({ className: "absolute inset-0" }));
    expect(placed).toContain("absolute");
    expect(placed).not.toContain("relative");
  });
});

describe("HomePage", () => {
  it("shows the cover of each featured track and release", async () => {
    homeRows([card("f1", COVER)], [card("r1", COVER), card("r2", null)], []);
    const html = renderToStaticMarkup(await HomePage());
    const sources = [...html.matchAll(/<img[^>]* src="([^"]*)"/g)].map((match) => match[1]);
    expect(sources).toEqual(["/api/tracks/f1/cover?v=8c9b1a10", "/api/tracks/r1/cover?v=8c9b1a10"]);
  });
});
