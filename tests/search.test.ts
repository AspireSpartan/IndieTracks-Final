import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { literalContains, parseQuery, searchWords } from "@/lib/discovery-rules";
import { searchTracks } from "@/lib/search";
import { matches } from "./fake-where";

type Row = Record<string, unknown>;

// Small track table that honours where, select, orderBy, skip and take, so a missing filter shows.
const { db, prisma } = vi.hoisted(() => {
  const db = { tracks: [] as Row[] };
  const prisma = { track: {} as Record<string, unknown> };
  return { db, prisma };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/components/library/favorite-button", () => ({ FavoriteButton: () => null }));
vi.mock("@/components/library/add-to-playlist-button", () => ({ AddToPlaylistButton: () => null }));
vi.mock("@/components/player/play-button", () => ({ PlayButton: () => null }));
vi.mock("@/components/tracks/cover", () => ({ Cover: () => null }));
vi.mock("@/components/auth/logout-button", () => ({ LogoutButton: () => null }));
vi.mock("@/lib/session", () => ({ getViewer: async () => null }));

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

const live = { status: "PUBLISHED", producer: { status: "ACTIVE", producerProfile: { id: "profile-1", status: "APPROVED" } } };
let nextId = 0;
function track(fields: Row = {}) {
  nextId += 1;
  return {
    id: `t${nextId}`,
    title: `Untitled ${nextId}`,
    artist: "Nobody",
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

// React escapes quotes and ampersands in HTML; this reads the text back.
const text = (html: string) => html.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");

beforeEach(() => {
  nextId = 0;
  db.tracks = [];
  vi.restoreAllMocks();
});

describe("parseQuery", () => {
  it("uses the first value when q is repeated", () => {
    expect(parseQuery(["night", "day"])).toBe("night");
  });

  it("gives an empty string when q is missing", () => {
    expect(parseQuery(undefined)).toBe("");
  });

  it("turns control characters into spaces, then trims", () => {
    expect(parseQuery("\u0000ab\tcd\n ")).toBe("ab cd");
  });

  it("cuts the result to 100 characters", () => {
    expect(parseQuery("a".repeat(150))).toHaveLength(100);
  });

  it("never splits an emoji, so the result survives encodeURIComponent", () => {
    const query = parseQuery("a".repeat(99) + "\u{1F600}" + "b");
    expect([...query]).toHaveLength(100);
    expect(() => encodeURIComponent(query)).not.toThrow();
  });

  it("turns a lone surrogate into a space, so the result survives encodeURIComponent", () => {
    expect(parseQuery("ab\uD800cd")).toBe("ab cd");
    expect(() => encodeURIComponent(parseQuery("ab\uDC00"))).not.toThrow();
  });
});

describe("searchWords", () => {
  it("splits on whitespace and ignores extra spaces", () => {
    expect(searchWords("  night   drive ")).toEqual(["night", "drive"]);
  });

  it("keeps the first 10 words", () => {
    const words = searchWords(Array.from({ length: 12 }, (_, i) => `w${i}`).join(" "));
    expect(words).toHaveLength(10);
    expect(words[0]).toBe("w0");
    expect(words[9]).toBe("w9");
  });

  it("gives no words for a blank query", () => {
    expect(searchWords("   ")).toEqual([]);
  });
});

describe("literalContains", () => {
  it("puts a backslash before backslash, percent and underscore", () => {
    expect(literalContains("50%_off\\x")).toBe("50\\%\\_off\\\\x");
  });

  it("leaves plain text alone", () => {
    expect(literalContains("techno")).toBe("techno");
  });
});

describe("searchTracks", () => {
  it.each(["NIGHT", "lune", "sunrise", "tEcHnO"])("finds %s in any of title, artist, label or genre", async (word) => {
    db.tracks = [
      track({ title: "Night Drive" }),
      track({ artist: "Lune Sky" }),
      track({ label: "Sunrise Rec" }),
      track({ genres: [{ name: "Techno" }] }),
    ];
    const hits = await searchTracks(word, 1);
    expect(hits.total).toBe(1);
  });

  it("hides drafts and removed tracks", async () => {
    db.tracks = [track({ title: "Night", status: "DRAFT" }), track({ title: "Night Owl" }), track({ title: "Night Gone", status: "REMOVED" })];
    const hits = await searchTracks("night", 1);
    expect(hits.tracks.map((t) => t.title)).toEqual(["Night Owl"]);
  });

  it("finds an artist and a title in either order, with extra spaces", async () => {
    db.tracks = [track({ title: "Night Drive", artist: "Lune" })];
    for (const query of ["Lune   Night", "night  lune", " Lune Night "]) {
      expect((await searchTracks(query, 1)).total).toBe(1);
    }
  });

  it("gives no results when one word matches nothing", async () => {
    db.tracks = [track({ title: "Night Drive", artist: "Lune" })];
    expect((await searchTracks("Lune zzzz", 1)).total).toBe(0);
  });

  it("treats % and _ as ordinary characters", async () => {
    db.tracks = [track({ title: "100% Pure" }), track({ title: "a_b" }), track({ title: "axb" })];
    expect((await searchTracks("%", 1)).total).toBe(1);
    expect((await searchTracks("_", 1)).total).toBe(1);
    expect((await searchTracks("%%", 1)).total).toBe(0);
  });

  it("treats a backslash as an ordinary character", async () => {
    db.tracks = [track({ title: "a\\b" }), track({ title: "ab" })];
    expect((await searchTracks("\\", 1)).total).toBe(1);
  });

  it("gives no results for a query with no words", async () => {
    db.tracks = [track({ title: "Night" })];
    expect((await searchTracks("   ", 1)).total).toBe(0);
  });
});

describe("search page", () => {
  async function renderSearch(q: string | undefined) {
    const { default: SearchPage } = await import("@/app/(listener)/search/page");
    return renderToStaticMarkup(await SearchPage({ searchParams: Promise.resolve(q === undefined ? {} : { q }) }));
  }

  it("is titled Search", async () => {
    const { metadata } = await import("@/app/(listener)/search/page");
    expect(metadata.title).toBe("Search");
  });

  it.each([undefined, "", "a", " a "])("shows the hint and runs no query for %j", async (q) => {
    const count = vi.spyOn(prisma.track as { count: () => unknown }, "count");
    const findMany = vi.spyOn(prisma.track as { findMany: () => unknown }, "findMany");
    const html = text(await renderSearch(q));
    expect(html).toContain("Type at least 2 characters to search.");
    expect(count).not.toHaveBeenCalled();
    expect(findMany).not.toHaveBeenCalled();
  });

  it("shows the no-results message with a link to genres", async () => {
    db.tracks = [track({ title: "Night" })];
    const html = text(await renderSearch("zzzz"));
    expect(html).toContain('No results for "zzzz".');
    expect(html).toContain('href="/genres"');
  });

  it("shows the query and the count when there are results", async () => {
    db.tracks = [track({ title: "Night Drive" })];
    const html = text(await renderSearch("night"));
    expect(html).toContain('Results for "night"');
    expect(html).toContain("Night Drive");
  });

  it("keeps an encoded q in the page links", async () => {
    db.tracks = Array.from({ length: 30 }, () => track({ artist: "R&B Crew" }));
    const html = await renderSearch("R&B");
    expect(html).toContain("q=R%26B");
  });
});

describe("header search box", () => {
  it("sends a labelled q field to /search", async () => {
    const { Header } = await import("@/components/shell/header");
    const html = renderToStaticMarkup(await Header());
    expect(html).toContain('action="/search"');
    expect(html).toMatch(/<input(?=[^>]*name="q")(?=[^>]*aria-label="Search tracks")/);
  });
});
