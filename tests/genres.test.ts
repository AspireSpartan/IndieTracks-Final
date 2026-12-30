import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { genreSlug, parsePage } from "@/lib/discovery-rules";
import { getGenreCounts, findGenre } from "@/lib/genres";
import { getTrackPage } from "@/lib/tracks";
import { matches } from "./fake-where";

type Row = Record<string, unknown>;

const NAMES = [
  "Bass House", "Future House", "House", "Tech House", "Progressive House", "Techno", "Trance",
  "Drum & Bass", "Dubstep", "R&B", "Hip Hop", "Electro", "Budots", "Pop", "Rock", "Indie",
  "Acoustic", "OPM", "Other",
];

// Small tables that honour where, select, orderBy, skip and take, so a missing filter shows.
const { db, prisma, notFound } = vi.hoisted(() => {
  const db = { tracks: [] as Row[], genres: [] as Row[] };
  const notFound = vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  });
  const prisma = {
    track: {} as Record<string, unknown>,
    genre: {} as Record<string, unknown>,
  };
  return { db, prisma, notFound };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma }));
vi.mock("next/navigation", () => ({ notFound }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/components/library/favorite-button", () => ({ FavoriteButton: () => null }));
vi.mock("@/components/library/add-to-playlist-button", () => ({ AddToPlaylistButton: () => null }));
vi.mock("@/components/player/play-button", () => ({ PlayButton: () => null }));
vi.mock("@/components/tracks/cover", () => ({ Cover: () => null }));

const compareBy = (orderBy: Record<string, "asc" | "desc">[]) => (a: Row, b: Row) => {
  for (const order of orderBy) {
    const [[key, direction]] = Object.entries(order);
    const [x, y] = [a[key] as number | string, b[key] as number | string];
    if (x !== y) return (x < y ? -1 : 1) * (direction === "asc" ? 1 : -1);
  }
  return 0;
};

// Plain columns, and one level of nested select (the producer's profile id), as Prisma gives them.
const pick = (row: Row | null, select: Record<string, unknown>): Row =>
  Object.fromEntries(
    Object.keys(select).flatMap((key) => {
      const want = select[key];
      if (want === true) return [[key, row?.[key]]];
      const nested = (want as { select?: Row } | null)?.select;
      return nested ? [[key, row?.[key] == null ? null : pick(row[key] as Row, nested)]] : [];
    }),
  );

function trackFindMany({ where, select, orderBy = [], skip = 0, take }: Row) {
  const found = db.tracks
    .filter((row) => matches(row, where as object))
    .sort(compareBy([orderBy].flat() as never))
    .slice(skip as number, take === undefined ? undefined : (skip as number) + (take as number));
  return found.map((row) => pick(row, select as Row));
}

prisma.track = {
  findMany: async (query: Row) => trackFindMany(query),
  count: async ({ where }: Row) => db.tracks.filter((row) => matches(row, where as object)).length,
};
// Genres with the public-track count Prisma's _count would give, for the one _count the code asks for.
prisma.genre = {
  findMany: async ({ select }: Row) =>
    db.genres.map((genre) => {
      const counted = (select as Row)._count as { select: { tracks: { where: object } } } | undefined;
      if (!counted) return { id: genre.id, name: genre.name };
      const linked = db.tracks.filter((t) => matches(t, counted.select.tracks.where) && (t.genres as Row[]).some((g) => g.id === genre.id));
      return { id: genre.id, name: genre.name, _count: { tracks: linked.length } };
    }),
};

const live = { status: "PUBLISHED", producer: { status: "ACTIVE", producerProfile: { id: "profile-1", status: "APPROVED" } } };
let nextId = 0;
function track(fields: Row = {}) {
  nextId += 1;
  return {
    id: `t${nextId}`,
    title: `Track ${nextId}`,
    artist: "Artist",
    label: null,
    bpm: 120,
    musicalKey: null,
    isExclusive: false,
    coverPath: null,
    createdAt: new Date(2026, 0, nextId),
    genres: [] as Row[],
    ...live,
    ...fields,
  };
}

const house = { id: "g-house", name: "House" };
const techno = { id: "g-techno", name: "Techno" };

beforeEach(() => {
  notFound.mockClear();
  nextId = 0;
  db.tracks = [];
  db.genres = [house, techno, { id: "g-trance", name: "Trance" }];
});

describe("genreSlug", () => {
  it("lowercases, turns & into and, and joins words with dashes", () => {
    expect(genreSlug("R&B")).toBe("r-and-b");
    expect(genreSlug("Drum & Bass")).toBe("drum-and-bass");
    expect(genreSlug("Hip Hop")).toBe("hip-hop");
  });

  it("gives the 19 shipped genres 19 different slugs", () => {
    expect(new Set(NAMES.map(genreSlug)).size).toBe(19);
  });
});

describe("parsePage", () => {
  it.each([undefined, "0", "-1", "abc", ["2", "3"], "1234567"])("gives page 1 for %j", (value) => {
    expect(parsePage(value as never)).toBe(1);
  });

  it("reads a whole number", () => {
    expect(parsePage("3")).toBe(3);
  });
});

describe("getTrackPage", () => {
  it("hides drafts, removed tracks and tracks of suspended or unapproved producers", async () => {
    db.tracks = [
      track({ status: "DRAFT" }),
      track({ status: "REMOVED" }),
      track({ producer: { status: "SUSPENDED", producerProfile: { status: "APPROVED" } } }),
      track({ producer: { status: "ACTIVE", producerProfile: { status: "PENDING" } } }),
      track({ title: "Shown" }),
    ];
    const page = await getTrackPage({}, 1);
    expect(page.total).toBe(1);
    expect(page.tracks.map((t) => t.title)).toEqual(["Shown"]);
  });

  it("sorts newest first by upload date", async () => {
    db.tracks = [track({ title: "Old", createdAt: new Date(2025, 0, 1) }), track({ title: "New", createdAt: new Date(2026, 5, 1) })];
    const page = await getTrackPage({}, 1);
    expect(page.tracks.map((t) => t.title)).toEqual(["New", "Old"]);
  });

  it("applies the genre filter", async () => {
    db.tracks = [track({ title: "Deep", genres: [house] }), track({ title: "Hard", genres: [techno] })];
    const page = await getTrackPage({ genres: { some: { id: house.id } } }, 1);
    expect(page.tracks.map((t) => t.title)).toEqual(["Deep"]);
  });

  it("pages 24 at a time and gives the last page for a page past the end", async () => {
    db.tracks = Array.from({ length: 30 }, () => track({ genres: [house] }));
    const second = await getTrackPage({}, 2);
    expect(second.tracks).toHaveLength(6);
    expect(second.pages).toBe(2);
    const past = await getTrackPage({}, 99);
    expect(past.page).toBe(2);
    expect(past.tracks).toHaveLength(6);
  });
});

describe("genre counts and lookup", () => {
  it("counts public tracks per genre and keeps zeros", async () => {
    db.tracks = [track({ genres: [house] }), track({ status: "DRAFT", genres: [house] })];
    const counts = await getGenreCounts();
    expect(counts.find((g) => g.name === "House")?.count).toBe(1);
    expect(counts.find((g) => g.name === "Techno")?.count).toBe(0);
  });

  it("finds a genre by its slug and returns null for an unknown one", async () => {
    expect(await findGenre("techno")).toEqual(techno);
    expect(await findGenre("nope")).toBeNull();
  });
});

describe("genre pages", () => {
  it("the genres page shows a zero count", async () => {
    const { default: GenresPage } = await import("@/app/(listener)/genres/page");
    const html = renderToStaticMarkup(await GenresPage());
    expect(html).toContain("0 tracks");
  });

  it("an unknown genre slug calls notFound", async () => {
    const { default: GenrePage } = await import("@/app/(listener)/genres/[slug]/page");
    const props = { params: Promise.resolve({ slug: "nope" }), searchParams: Promise.resolve({}) };
    await expect(GenrePage(props)).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalled();
  });

  it("an empty genre shows its message", async () => {
    const { default: GenrePage } = await import("@/app/(listener)/genres/[slug]/page");
    const props = { params: Promise.resolve({ slug: "techno" }), searchParams: Promise.resolve({}) };
    const html = renderToStaticMarkup(await GenrePage(props));
    expect(html).toContain("No tracks in this genre yet.");
  });
});
