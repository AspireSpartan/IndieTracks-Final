import { beforeEach, describe, expect, it, vi } from "vitest";
import { findAlbum, getAlbumPage, getProducerAlbums } from "@/lib/albums";
import { matches } from "./fake-where";

type Row = Record<string, unknown>;
type Direction = "asc" | "desc";

// A small album table that honours where, orderBy, skip and take, on the albums and on their items.
const { db, prisma } = vi.hoisted(() => {
  const db = { albums: [] as Record<string, unknown>[] };
  const prisma = { album: { findMany: vi.fn(), count: vi.fn(), findFirst: vi.fn() } };
  return { db, prisma };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma }));

function sorted(rows: Row[], orderBy: unknown) {
  return [...rows].sort((a, b) => {
    for (const order of [orderBy].flat() as Record<string, Direction>[]) {
      const [[key, direction]] = Object.entries(order);
      // valueOf, so two dates with the same time are equal.
      const [x, y] = [a[key], b[key]].map((value) => (value as Date | number | string).valueOf());
      if (x !== y) return (x < y ? -1 : 1) * (direction === "asc" ? 1 : -1);
    }
    return 0;
  });
}

// Only what is selected comes back, so a storage path that was not turned into an address shows.
function project(row: Row, selection: Row): Row {
  return Object.fromEntries(
    Object.entries(selection).map(([key, want]) => {
      if (!(key in row)) throw new Error(`The fake table has no ${key}`);
      const value = row[key];
      if (want === true) return [key, value];
      const { select, where, orderBy = [], ...unread } = want as { select: Row; where?: object; orderBy?: unknown };
      if (Object.keys(unread).length > 0) throw new Error(`The fake table can't read ${Object.keys(unread).join()} on ${key}`);
      if (!Array.isArray(value)) return [key, project(value as Row, select)];
      const related = (value as Row[]).filter((each) => !where || matches(each, where));
      return [key, sorted(related, orderBy).map((each) => project(each, select))];
    }),
  );
}

type Query = { where?: object; select: Row; orderBy?: unknown; skip?: number; take?: number };
const found = (where: object = {}) => db.albums.filter((row) => matches(row, where));

function albumFindMany({ where, select, orderBy = [], skip = 0, take }: Query) {
  const rows = sorted(found(where), orderBy).slice(skip, take === undefined ? undefined : skip + take);
  return rows.map((row) => project(row, select));
}

const active = { status: "ACTIVE", producerProfile: { id: "profile-1", status: "APPROVED" } };
const NOT_PUBLIC_PRODUCER: [string, Row][] = [
  ["a suspended producer", { ...active, status: "SUSPENDED" }],
  ["an unapproved producer", { ...active, producerProfile: { status: "PENDING" } }],
  ["a revoked producer", { ...active, producerProfile: { status: "REJECTED" } }],
  ["a producer with no profile", { ...active, producerProfile: null }],
];
const NOT_PUBLIC: [string, Row][] = [
  ["a draft", { status: "DRAFT" }],
  ["a removed track", { status: "REMOVED" }],
  ...NOT_PUBLIC_PRODUCER.map(([name, producer]): [string, Row] => [`a track of ${name}`, { producer }]),
];

/** One album item. The track has a cover unless `fields` says otherwise. */
function item(trackId: string, position: number, fields: Row = {}) {
  const track = {
    id: trackId,
    title: `Track ${trackId}`,
    artist: "Artist",
    label: null,
    bpm: 120,
    musicalKey: null,
    isExclusive: false,
    coverPath: `covers/${trackId}.jpg`,
    status: "PUBLISHED",
    producer: active,
    ...fields,
  };
  return { trackId, position, track };
}

function add(id: string, fields: Row = {}) {
  db.albums.push({
    id,
    title: `Album ${id}`,
    artist: "Artist",
    coverPath: null,
    status: "PUBLISHED",
    createdAt: new Date("2026-01-01T00:00:00Z"),
    producer: active,
    producerId: "u1",
    items: [item(`${id}-track`, 1)],
    ...fields,
  });
}

const ids = (rows: { id: string }[]) => rows.map((row) => row.id);
/** 01, 02, ... so that ids sort the same way as the numbers. */
const numbered = (count: number) => Array.from({ length: count }, (_, i) => String(i + 1).padStart(2, "0"));
const cover = (trackId: string) => `/api/tracks/${trackId}/cover?v=${trackId.slice(-8)}`;

beforeEach(() => {
  db.albums = [];
  prisma.album.findMany.mockImplementation(async (query: Query) => albumFindMany(query));
  prisma.album.count.mockImplementation(async ({ where }: { where?: object }) => found(where).length);
  prisma.album.findFirst.mockImplementation(async (query: Query) => albumFindMany(query)[0] ?? null);
});

/** The album must be in neither the list, the total nor its own page. */
async function expectHidden(id: string) {
  const page = await getAlbumPage(1);
  expect(ids(page.albums)).toEqual(["shown"]);
  expect(page.total).toBe(1);
  expect(await findAlbum(id)).toBeNull();
}

describe("which albums are public", () => {
  beforeEach(() => add("shown"));

  it.each(["DRAFT", "REMOVED"])("leaves out a %s album", async (status) => {
    add("hidden", { status });
    await expectHidden("hidden");
  });

  it.each(NOT_PUBLIC)("leaves out an album whose only track is %s", async (_, fields) => {
    add("hidden", { items: [item("a", 1, fields), item("b", 2, fields)] });
    await expectHidden("hidden");
  });

  it.each(NOT_PUBLIC_PRODUCER)("leaves out an album of %s", async (_, producer) => {
    add("hidden", { producer });
    await expectHidden("hidden");
  });

  it("leaves out an album with no tracks", async () => {
    add("hidden", { items: [] });
    await expectHidden("hidden");
  });

  it("shows the album again when one of its tracks is public again", async () => {
    const back = item("a", 1, { status: "DRAFT" });
    add("back", { items: [back] });
    await expectHidden("back");
    back.track.status = "PUBLISHED";
    expect(ids((await getAlbumPage(1)).albums)).toContain("back");
    expect(await findAlbum("back")).not.toBeNull();
  });

  it("gives null for an album that does not exist", async () => {
    expect(await findAlbum("nothing")).toBeNull();
  });
});

describe("what a public album shows", () => {
  it.each(NOT_PUBLIC)("leaves %s out of the count, the cover and the track list", async (_, fields) => {
    add("a", { items: [item("hidden", 1, fields), item("seen", 2)] });

    const [card] = (await getAlbumPage(1)).albums;
    expect(card).toMatchObject({ trackCount: 1, coverUrl: cover("seen") });
    const album = await findAlbum("a");
    expect(ids(album!.tracks)).toEqual(["seen"]);
    expect(album!.coverUrl).toBe(cover("seen"));
  });

  it("lists the tracks by position, then track id", async () => {
    add("a", { items: [item("third", 3), item("first", 1), item("tie-b", 2), item("tie-a", 2)] });
    expect(ids((await findAlbum("a"))!.tracks)).toEqual(["first", "tie-a", "tie-b", "third"]);
  });

  it("takes the cover of the first public track that has one", async () => {
    add("a", { items: [item("later", 3), item("bare", 1, { coverPath: null }), item("first", 2)] });

    const [card] = (await getAlbumPage(1)).albums;
    expect(card).toMatchObject({ trackCount: 3, coverUrl: cover("first") });
    expect((await findAlbum("a"))!.coverUrl).toBe(cover("first"));
  });

  it("has no cover when no public track has one", async () => {
    add("a", { items: [item("bare", 1, { coverPath: null }), item("draft", 2, { status: "DRAFT" })] });
    expect((await getAlbumPage(1)).albums[0].coverUrl).toBeNull();
    expect((await findAlbum("a"))!.coverUrl).toBeNull();
  });

  it("sends only the card fields, never a storage path", async () => {
    add("a", { coverPath: "covers/own.jpg" });

    const [card] = (await getAlbumPage(1)).albums;
    expect(Object.keys(card).sort()).toEqual(["artist", "artistId", "coverUrl", "id", "title", "trackCount"]);
    const album = (await findAlbum("a"))!;
    expect(Object.keys(album).sort()).toEqual(["artist", "artistId", "coverUrl", "id", "title", "tracks"]);
    expect(Object.keys(album.tracks[0]).sort()).toEqual(["artist", "artistId", "bpm", "coverUrl", "id", "isExclusive", "label", "musicalKey", "title"]);
    expect(card.artistId).toBe("profile-1");
    expect(album.artistId).toBe("profile-1");
    expect(JSON.stringify([card, album])).not.toContain("covers/");
  });
});

describe("an album's own cover", () => {
  const own = (file: string) => `uploads/me/a/cover-${file}.png`;
  const urls = async () => [(await getAlbumPage(1)).albums[0].coverUrl, (await findAlbum("a"))!.coverUrl];

  it("comes before the covers of its tracks, at an address that changes with the file", async () => {
    add("a", { coverPath: own("0000-first111") });
    expect(await urls()).toEqual(Array(2).fill("/api/albums/a/cover?v=first111"));

    db.albums[0].coverPath = own("0000-second22");
    expect(await urls()).toEqual(Array(2).fill("/api/albums/a/cover?v=second22"));
  });

  it("shows when no track has a cover", async () => {
    add("a", { coverPath: own("0000-only1111"), items: [item("bare", 1, { coverPath: null })] });
    expect(await urls()).toEqual(Array(2).fill("/api/albums/a/cover?v=only1111"));
  });
});

describe("getAlbumPage", () => {
  it("puts the newest album first, equal dates by id", async () => {
    add("a-old", { createdAt: new Date("2026-02-01T00:00:00Z") });
    add("b-twin", { createdAt: new Date("2026-03-01T00:00:00Z") });
    add("c-twin", { createdAt: new Date("2026-03-01T00:00:00Z") });
    add("a-new", { createdAt: new Date("2026-04-01T00:00:00Z") });
    expect(ids((await getAlbumPage(1)).albums)).toEqual(["a-new", "c-twin", "b-twin", "a-old"]);
  });

  it("shows 24 on a page", async () => {
    numbered(25).forEach((id) => add(id));
    const newestFirst = numbered(25).reverse();

    const first = await getAlbumPage(1);
    expect(ids(first.albums)).toEqual(newestFirst.slice(0, 24));
    expect(first).toMatchObject({ total: 25, page: 1, pages: 2 });
    expect(ids((await getAlbumPage(2)).albums)).toEqual(newestFirst.slice(24));
  });

  it("gives the last page for a page past the end", async () => {
    numbered(25).forEach((id) => add(id));
    const past = await getAlbumPage(9);
    expect(past).toMatchObject({ page: 2, pages: 2 });
    expect(ids(past.albums)).toEqual(["01"]);
  });

  it("has one empty page when there are no albums", async () => {
    expect(await getAlbumPage(3)).toEqual({ albums: [], total: 0, page: 1, pages: 1 });
  });
});

describe("getProducerAlbums", () => {
  beforeEach(() => {
    add("mine-old", { createdAt: new Date("2026-01-01T00:00:00Z") });
    add("mine-new", { createdAt: new Date("2026-03-01T00:00:00Z") });
    add("theirs", { producerId: "u2" });
    add("mine-draft", { status: "DRAFT" });
    add("mine-hidden-tracks", { items: [item("x", 1, { status: "REMOVED" })] });
  });

  it("gives only that producer's public albums, newest first", async () => {
    expect(ids(await getProducerAlbums("u1"))).toEqual(["mine-new", "mine-old"]);
  });

  it("gives the card shape with a cover address, never a storage path", async () => {
    const [first] = await getProducerAlbums("u1");
    expect(first).toEqual({
      id: "mine-new",
      title: "Album mine-new",
      artist: "Artist",
      artistId: "profile-1",
      trackCount: 1,
      coverUrl: cover("mine-new-track"),
    });
  });

  it("gives every public album, not only one page", async () => {
    for (let i = 0; i < 25; i++) add(`bulk-${numbered(25)[i]}`);
    expect(await getProducerAlbums("u1")).toHaveLength(27);
  });
});
