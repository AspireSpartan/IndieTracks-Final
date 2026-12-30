import { beforeEach, describe, expect, it, vi } from "vitest";
import { findPlaylist, getFavorites, getLibraryState, getPlaylists } from "@/lib/library";
import { MAX_NAME, MAX_PLAYLIST_TRACKS, MAX_PLAYLISTS, rowId, unavailableNote } from "@/lib/library-rules";
import { matches } from "./fake-where";

type Row = Record<string, unknown>;
type Order = Record<string, "asc" | "desc">;
type Query = { where?: object; select: Row; orderBy?: Order | Order[]; take?: number };

// Small tables that honour where, select, orderBy and take, so a missing filter or an extra field shows.
const { db, getViewer, prisma } = vi.hoisted(() => {
  const db = { favorites: [] as Record<string, unknown>[], playlists: [] as Record<string, unknown>[] };
  return { db, getViewer: vi.fn(), prisma: { favorite: {}, playlist: {} } as Record<string, Record<string, unknown>> };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma }));
vi.mock("@/lib/session", () => ({ getViewer }));

const compare = (orders: Order[]) => (a: Row, b: Row) => {
  for (const [key, direction] of orders.flatMap((order) => Object.entries(order))) {
    const [x, y] = [a[key], b[key]] as number[];
    if (x !== y && !(x >= y && x <= y)) return (x < y ? -1 : 1) * (direction === "asc" ? 1 : -1);
  }
  return 0;
};

function many(rows: Row[], { where = {}, orderBy = [], take }: Partial<Query>): Row[] {
  const found = rows.filter((row) => matches(row, where)).sort(compare([orderBy].flat()));
  return take === undefined ? found : found.slice(0, take);
}

/** Only what the query selects comes back, as with Prisma. */
function pick(row: Row, select: Row): Row {
  return Object.fromEntries(
    Object.entries(select).map(([key, how]) => {
      if (key === "_count") {
        const counted = Object.entries((how as { select: Record<string, true | { where: object }> }).select);
        const count = ([name, of]: (typeof counted)[number]) =>
          [name, many(row[name] as Row[], of === true ? {} : of).length] as const;
        return [key, Object.fromEntries(counted.map(count))];
      }
      if (how === true) return [key, row[key]];
      const nested = how as Query;
      const value = row[key];
      return [
        key,
        Array.isArray(value) ? many(value, nested).map((each) => pick(each, nested.select)) : pick(value as Row, nested.select),
      ];
    }),
  );
}

const table = (name: keyof typeof db) => ({
  findMany: async (query: Query) => many(db[name], query).map((row) => pick(row, query.select)),
  findFirst: async (query: Query) => many(db[name], query).map((row) => pick(row, query.select))[0] ?? null,
  count: async ({ where }: { where: object }) => many(db[name], { where }).length,
});

const user = (id: string, { status = "ACTIVE", profile = "APPROVED", role = "LISTENER" } = {}) => ({
  id,
  role,
  status,
  name: `SOF-TEST ${id}`,
  email: `${id}@sof-test.invalid`,
  producerProfile: { id: `profile-${id}`, status: profile },
});

const day = (n: number) => new Date(Date.UTC(2026, 0, n));

const track = (id: string, { status = "PUBLISHED", producer = user("producer") } = {}) => ({
  id,
  status,
  producer,
  title: `SOF-TEST title ${id}`,
  artist: "SOF-TEST Artist",
  label: null,
  bpm: null,
  musicalKey: null,
  isExclusive: false,
  audioPath: `uploads/producer/${id}/audio.mp3`,
  coverPath: `uploads/producer/${id}/cover.png`,
});

const hidden = () => [
  track("secret-draft", { status: "DRAFT" }),
  track("secret-removed", { status: "REMOVED" }),
  track("secret-suspended", { producer: user("gone", { status: "SUSPENDED" }) }),
  track("secret-unapproved", { producer: user("new", { profile: "PENDING" }) }),
];

type Track = ReturnType<typeof track>;

const item = (of: Track, position: number, addedAt = day(1)) => ({ track: of, trackId: of.id, position, addedAt });

function playlist(
  id: string,
  { owner = user("owner"), isPublic = false, items = [] as ReturnType<typeof item>[], updatedAt = day(1) } = {},
) {
  const row = { id, name: `SOF-TEST list ${id}`, isPublic, owner, ownerId: owner.id, items, updatedAt };
  db.playlists.push(row);
  return row;
}

const favorite = (userId: string, of: Track, createdAt: Date) =>
  db.favorites.push({ userId, trackId: of.id, track: of, createdAt });

beforeEach(() => {
  db.favorites = [];
  db.playlists = [];
  prisma.favorite = table("favorites");
  prisma.playlist = table("playlists");
  getViewer.mockReset().mockResolvedValue(null);
});

const signedOut = null;
const owner = user("owner");
const other = user("other");
const admin = user("admin", { role: "ADMIN" });

describe("findPlaylist", () => {
  it.each([
    ["signed out", signedOut],
    ["another user", other],
    ["an admin", admin],
  ])("does not give a private playlist to %s", async (_who, viewer) => {
    playlist("mine", { items: [item(track("a"), 1)] });
    getViewer.mockResolvedValue(viewer);

    expect(await findPlaylist("mine")).toBeNull();
  });

  it("gives a private playlist to its owner", async () => {
    playlist("mine", { items: [item(track("a"), 1)] });
    getViewer.mockResolvedValue(owner);

    expect(await findPlaylist("mine")).toEqual({
      id: "mine",
      name: "SOF-TEST list mine",
      isPublic: false,
      ownerName: "SOF-TEST owner",
      isOwner: true,
      unavailable: 0,
      tracks: [
        {
          id: "a",
          title: "SOF-TEST title a",
          artist: "SOF-TEST Artist",
          label: null,
          bpm: null,
          musicalKey: null,
          isExclusive: false,
          artistId: "profile-producer",
          coverUrl: expect.stringMatching(/^\/api\/tracks\/a\/cover\?v=/),
        },
      ],
    });
  });

  it.each([
    ["signed out", signedOut, false],
    ["another user", other, false],
    ["an admin", admin, false],
    ["its owner", owner, true],
  ])("gives a public playlist to %s", async (_who, viewer, isOwner) => {
    playlist("shared", { isPublic: true });
    getViewer.mockResolvedValue(viewer);

    const found = await findPlaylist("shared");
    expect(found).toMatchObject({ id: "shared", ownerName: "SOF-TEST owner", isOwner });
    expect(JSON.stringify(found)).not.toContain("@sof-test.invalid");
  });

  it.each([
    ["signed out", signedOut],
    ["another user", other],
    ["an admin", admin],
  ])("does not give a suspended owner's public playlist to %s", async (_who, viewer) => {
    playlist("shared", { isPublic: true, owner: user("owner", { status: "SUSPENDED" }) });
    getViewer.mockResolvedValue(viewer);

    expect(await findPlaylist("shared")).toBeNull();
  });

  it("finds only the asked playlist", async () => {
    playlist("shared", { isPublic: true });
    expect(await findPlaylist("nothing")).toBeNull();
  });

  it("only counts the tracks that are not public, with no title or id", async () => {
    const rows = [track("a"), ...hidden(), track("b")];
    playlist("mine", { items: rows.map((each, index) => item(each, index)) });
    getViewer.mockResolvedValue(owner);

    const found = await findPlaylist("mine");
    expect(found?.tracks.map(({ id }) => id)).toEqual(["a", "b"]);
    expect(found?.unavailable).toBe(4);
    expect(JSON.stringify(found)).not.toMatch(/secret|uploads\//);
  });

  it("orders tracks by position, then when they were added, then track id", async () => {
    playlist("mine", {
      items: [
        item(track("d"), 2),
        item(track("c"), 1, day(2)),
        item(track("b"), 1, day(1)),
        item(track("a"), 1, day(2)),
      ],
    });
    getViewer.mockResolvedValue(owner);

    expect((await findPlaylist("mine"))?.tracks.map(({ id }) => id)).toEqual(["b", "a", "c", "d"]);
  });
});

describe("getFavorites", () => {
  beforeEach(() => {
    const [draft, removed, suspended, unapproved] = hidden();
    favorite("me", track("old"), day(1));
    favorite("me", draft, day(2));
    favorite("me", track("middle"), day(3));
    favorite("me", track("new"), day(4));
    favorite("me", removed, day(5));
    favorite("me", suspended, day(6));
    favorite("me", unapproved, day(7));
    favorite("other", track("theirs"), day(8));
  });

  it("gives the viewer's public favorites, newest first, and counts the rest", async () => {
    const list = await getFavorites("me");

    expect(list.tracks.map(({ id }) => id)).toEqual(["new", "middle", "old"]);
    expect(list.unavailable).toBe(4);
    expect(JSON.stringify(list)).not.toMatch(/secret|uploads\//);
  });

  it("counts every hidden favorite, not just those among the tracks taken", async () => {
    const list = await getFavorites("me", 2);

    expect(list.tracks.map(({ id }) => id)).toEqual(["new", "middle"]);
    expect(list.unavailable).toBe(4);
  });
});

describe("getPlaylists", () => {
  it("gives the user's playlists, last changed first, counting public tracks only", async () => {
    playlist("older", { items: [item(track("a"), 1), ...hidden().map((each) => item(each, 2))], updatedAt: day(1) });
    playlist("newer", { isPublic: true, updatedAt: day(2) });
    playlist("theirs", { owner: other, isPublic: true, updatedAt: day(3) });

    expect(await getPlaylists("owner")).toEqual([
      { id: "newer", name: "SOF-TEST list newer", isPublic: true, trackCount: 0 },
      { id: "older", name: "SOF-TEST list older", isPublic: false, trackCount: 1 },
    ]);
  });
});

describe("getLibraryState", () => {
  it("gives the user's own public favorite ids and playlist names, and no hidden id", async () => {
    favorite("me", track("a"), day(1));
    hidden().forEach((each) => favorite("me", each, day(2)));
    favorite("other", track("theirs"), day(3));
    playlist("older", { owner: user("me"), updatedAt: day(1) });
    playlist("newer", { owner: user("me"), updatedAt: day(2) });
    playlist("theirs", { owner: other, isPublic: true });

    expect(await getLibraryState("me")).toEqual({
      favoriteIds: ["a"],
      playlists: [
        { id: "newer", name: "SOF-TEST list newer" },
        { id: "older", name: "SOF-TEST list older" },
      ],
    });
  });
});

describe("library rules", () => {
  it("keeps the agreed limits", () => {
    expect([MAX_PLAYLISTS, MAX_PLAYLIST_TRACKS, MAX_NAME]).toEqual([100, 200, 60]);
  });

  it("accepts row ids only", () => {
    expect(rowId.safeParse("clx_abc-123").success).toBe(true);
    expect(["", "a b", "../x", "a".repeat(65)].map((id) => rowId.safeParse(id).success)).toEqual([false, false, false, false]);
  });

  it("says how many tracks are unavailable", () => {
    expect([0, 1, 2].map(unavailableNote)).toEqual([
      null,
      "1 track is unavailable right now.",
      "2 tracks are unavailable right now.",
    ]);
  });
});
