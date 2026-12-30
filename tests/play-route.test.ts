import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/tracks/[id]/play/route";

const { env, countPlay, getViewer, cookies, store, jar } = vi.hoisted(() => {
  const jar = new Map<string, string>();
  return {
    env: { BETTER_AUTH_URL: "" },
    countPlay: vi.fn(),
    getViewer: vi.fn(),
    cookies: vi.fn(),
    store: { get: vi.fn(), set: vi.fn() },
    jar,
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ env }));
vi.mock("@/lib/plays", () => ({ countPlay }));
vi.mock("@/lib/session", () => ({ getViewer }));
vi.mock("next/headers", () => ({ cookies }));

const COOKIE = "indietracks-listener";
const BROWSER = "3f2b8c1a-9d4e-4f6a-8b7c-1e2d3f4a5b6c";

function send(id = "track-1", site: string | null = "same-origin") {
  const request = new Request(`http://localhost/api/tracks/${encodeURIComponent(id)}/play`, {
    method: "POST",
    headers: site === null ? {} : { "sec-fetch-site": site },
  });
  return POST(request, { params: Promise.resolve({ id }) });
}

beforeEach(() => {
  vi.resetAllMocks();
  jar.clear();
  env.BETTER_AUTH_URL = "http://localhost:3000";
  countPlay.mockResolvedValue("ok");
  getViewer.mockResolvedValue(null);
  cookies.mockResolvedValue(store);
  store.get.mockImplementation((name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined));
  store.set.mockImplementation((name: string, value: string) => void jar.set(name, value));
});

describe("a signed-in listener", () => {
  beforeEach(() => getViewer.mockResolvedValue({ id: "user-1" }));

  it("is counted by account, and gets no cookie", async () => {
    const response = await send();

    expect(response.status).toBe(204);
    expect(countPlay.mock.calls).toEqual([["track-1", { userId: "user-1" }]]);
    expect(store.set).not.toHaveBeenCalled();
  });

  it("is counted by account even with a browser cookie", async () => {
    jar.set(COOKIE, BROWSER);

    expect((await send()).status).toBe(204);
    expect(countPlay.mock.calls).toEqual([["track-1", { userId: "user-1" }]]);
    expect(store.set).not.toHaveBeenCalled();
  });
});

describe("a signed-out listener", () => {
  it("is counted by the browser cookie", async () => {
    jar.set(COOKIE, BROWSER);

    const response = await send();

    expect(response.status).toBe(204);
    expect(countPlay.mock.calls).toEqual([["track-1", { browserId: BROWSER }]]);
    expect(store.set).not.toHaveBeenCalled();
  });

  it.each([
    ["no cookie", undefined],
    ["an empty cookie", ""],
    ["a cookie that is not a UUID", "listener-1"],
  ])("counts nothing with %s, and hands out a new one", async (_, value) => {
    if (value !== undefined) jar.set(COOKIE, value);

    const response = await send();

    expect(response.status).toBe(202);
    expect(countPlay).not.toHaveBeenCalled();
    expect(store.set).toHaveBeenCalledOnce();
    expect(jar.get(COOKIE)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("is counted when it sends the request again with the new cookie", async () => {
    expect((await send()).status).toBe(202);
    const browserId = jar.get(COOKIE);

    expect((await send()).status).toBe(204);
    expect(countPlay.mock.calls).toEqual([["track-1", { browserId }]]);
  });

  it("never counts a browser that drops the cookie, however often it asks", async () => {
    for (let loop = 0; loop < 3; loop++) {
      jar.clear();
      expect((await send()).status).toBe(202);
    }
    expect(countPlay).not.toHaveBeenCalled();
  });

  it.each([
    ["http://localhost:3000", false],
    ["https://indietracks.example", true],
  ])("gets a private cookie for a year on %s", async (url, secure) => {
    env.BETTER_AUTH_URL = url;

    await send();

    expect(store.set).toHaveBeenCalledWith(COOKIE, jar.get(COOKIE), {
      httpOnly: true,
      sameSite: "lax",
      path: "/api/tracks",
      maxAge: 60 * 60 * 24 * 365,
      secure,
    });
  });
});

describe("refusals", () => {
  it("answers 404 for a track that is not public", async () => {
    jar.set(COOKIE, BROWSER);
    countPlay.mockResolvedValue("not-found");

    expect((await send("draft")).status).toBe(404);
    expect(countPlay.mock.calls).toEqual([["draft", { browserId: BROWSER }]]);
  });

  it.each(["a b", "%00", "a/b", "", "a".repeat(65)])("answers 404 for the id %j without asking the database", async (id) => {
    jar.set(COOKIE, BROWSER);

    expect((await send(id)).status).toBe(404);
    expect(getViewer).not.toHaveBeenCalled();
    expect(countPlay).not.toHaveBeenCalled();
  });

  it.each(["cross-site", "same-site", "none"])("answers 403 when the request is %s", async (site) => {
    const response = await send("track-1", site);

    expect(response.status).toBe(403);
    expect(getViewer).not.toHaveBeenCalled();
    expect(countPlay).not.toHaveBeenCalled();
    expect(store.set).not.toHaveBeenCalled();
  });

  it("accepts a request from a browser that does not say where it was sent from", async () => {
    jar.set(COOKIE, BROWSER);

    expect((await send("track-1", null)).status).toBe(204);
    expect(countPlay).toHaveBeenCalledOnce();
  });
});
