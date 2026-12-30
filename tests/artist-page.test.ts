import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ArtistPage, { generateMetadata } from "@/app/(listener)/artists/[id]/page";
import { findArtist } from "@/lib/artists";
import { getProducerAlbums } from "@/lib/albums";
import { getTrackPage } from "@/lib/tracks";
import { matches } from "./fake-where";

type Row = Record<string, unknown>;

// A small profile table that honours where and select, so the public rules are really tested.
const { profiles, prisma } = vi.hoisted(() => {
  const profiles = { rows: [] as Row[] };
  const prisma = { producerProfile: { findFirst: vi.fn() } };
  return { profiles, prisma };
});

const { notFound } = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/navigation", () => ({ notFound }));
vi.mock("@/lib/db", () => ({ prisma }));
vi.mock("@/lib/albums", () => ({ getProducerAlbums: vi.fn() }));
vi.mock("@/lib/tracks", () => ({ getTrackPage: vi.fn() }));
vi.mock("@/components/tracks/track-card", () => ({ TrackCard: () => null }));
vi.mock("@/components/tracks/cover", () => ({ Cover: () => null }));

// Only the selected fields come back, so a field the page must not read shows up as missing.
function project(row: Row, select: Row): Row {
  return Object.fromEntries(
    Object.keys(select).map((key) => {
      if (!(key in row)) throw new Error(`The fake table has no ${key}`);
      return [key, row[key]];
    }),
  );
}

prisma.producerProfile.findFirst.mockImplementation(async ({ where, select }: { where: object; select: Row }) => {
  const row = profiles.rows.find((each) => matches(each, where));
  return row ? project(row, select) : null;
});

const USER_ID = "user-secret-123";

const profile = (fields: Row = {}): Row => ({
  id: "artist-1",
  userId: USER_ID,
  artistName: "Ana Cruz",
  bio: null,
  picturePath: null,
  city: null,
  country: null,
  roles: [],
  facebookUrl: null,
  instagramUrl: null,
  tiktokUrl: null,
  youtubeUrl: null,
  soundcloudUrl: null,
  spotifyUrl: null,
  websiteUrl: null,
  status: "APPROVED",
  user: { status: "ACTIVE" },
  ...fields,
});

const album = (id: string) => ({ id, title: `Album ${id}`, artist: "Ana Cruz", artistId: null, trackCount: 2, coverUrl: null });

const listAlbums = vi.mocked(getProducerAlbums);
const listTracks = vi.mocked(getTrackPage);
const emptyTracks = { tracks: [], total: 0, page: 1, pages: 1 };

const params = (id = "artist-1") => ({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) });
const text = (html: string) => html.replace(/<!-- -->/g, "");

beforeEach(() => {
  vi.clearAllMocks();
  profiles.rows = [profile()];
  listAlbums.mockResolvedValue([]);
  listTracks.mockResolvedValue(emptyTracks);
});

describe("findArtist", () => {
  it.each([
    ["a suspended account", { user: { status: "SUSPENDED" } }],
    ["a pending producer", { status: "PENDING" }],
    ["a revoked producer", { status: "REJECTED" }],
  ])("is null for %s", async (_, fields) => {
    profiles.rows = [profile(fields)];
    expect(await findArtist("artist-1")).toBeNull();
  });

  it("is null for an unknown id", async () => {
    expect(await findArtist("nobody")).toBeNull();
  });

  it("gives the public fields, with the location, roles and links in the order of the lists", async () => {
    profiles.rows = [
      profile({
        bio: "Plays late sets.",
        city: "Cebu City",
        country: "PH",
        roles: ["SINGER", "DJ"],
        facebookUrl: "https://facebook.com/ana",
        spotifyUrl: "https://open.spotify.com/artist/ana",
        websiteUrl: "https://ana.example",
        picturePath: "artists/artist-1/cover-abcdef12.jpg",
      }),
    ];
    expect(await findArtist("artist-1")).toEqual({
      id: "artist-1",
      producerId: USER_ID,
      name: "Ana Cruz",
      bio: "Plays late sets.",
      location: "Cebu City, Philippines",
      roles: ["DJ", "Singer"],
      links: [
        { label: "Facebook", url: "https://facebook.com/ana" },
        { label: "Spotify", url: "https://open.spotify.com/artist/ana" },
        { label: "Website", url: "https://ana.example" },
      ],
      pictureUrl: "/api/artists/artist-1/picture?v=abcdef12",
    });
  });

  it.each([
    ["a city without a country", { city: "Cebu City" }],
    ["a country without a city", { country: "PH" }],
  ])("gives no location for %s", async (_, fields) => {
    profiles.rows = [profile(fields)];
    expect((await findArtist("artist-1"))?.location).toBeNull();
  });

  it("gives nothing optional for an unfilled profile", async () => {
    expect(await findArtist("artist-1")).toEqual({
      id: "artist-1",
      producerId: USER_ID,
      name: "Ana Cruz",
      bio: null,
      location: null,
      roles: [],
      links: [],
      pictureUrl: null,
    });
  });

  it("never gives the picture path, the user's email or the user id as a field", async () => {
    profiles.rows = [profile({ picturePath: "artists/artist-1/cover-abcdef12.jpg" })];
    const artist = await findArtist("artist-1");
    expect(artist).not.toHaveProperty("picturePath");
    expect(artist).not.toHaveProperty("userId");
    expect(artist).not.toHaveProperty("email");
  });
});

describe("/artists/ID", () => {
  it("gives the page title as the artist's name", async () => {
    expect(await generateMetadata(params())).toEqual({ title: "Ana Cruz" });
  });

  it("gives the title Artist for a hidden profile", async () => {
    profiles.rows = [profile({ status: "PENDING" })];
    expect(await generateMetadata(params())).toEqual({ title: "Artist" });
  });

  it("is a 404 for a hidden profile", async () => {
    profiles.rows = [profile({ status: "REJECTED" })];
    await expect(ArtistPage(params())).rejects.toThrow("NEXT_NOT_FOUND");
    expect(listAlbums).not.toHaveBeenCalled();
  });

  it("shows the filled values and the artist's own tracks and albums by the user id", async () => {
    profiles.rows = [
      profile({
        bio: "Plays late sets.",
        city: "Cebu City",
        country: "PH",
        roles: ["SINGER", "DJ"],
        facebookUrl: "https://facebook.com/ana",
      }),
    ];
    listAlbums.mockResolvedValue([album("a1")]);
    const html = text(renderToStaticMarkup(await ArtistPage(params())));

    expect(html).toContain("Ana Cruz");
    expect(html).toContain("DJ · Singer");
    expect(html).toContain("Cebu City, Philippines");
    expect(html).toContain("Plays late sets.");
    expect(html).toContain("Facebook");
    expect(html).toContain("(opens in a new tab)");
    expect(listAlbums).toHaveBeenCalledWith(USER_ID);
    expect(listTracks).toHaveBeenCalledWith({ producerId: USER_ID }, 1);
  });

  it("leaves out the empty parts and says there are no tracks", async () => {
    const html = text(renderToStaticMarkup(await ArtistPage(params())));
    expect(html).toContain("No tracks yet.");
    expect(html).not.toContain("Albums");
    expect(html).not.toContain("·");
    expect(html).not.toContain("(opens in a new tab)");
  });

  it("shows the Albums section only when there are albums, with album titles as h3", async () => {
    listAlbums.mockResolvedValue([album("a1")]);
    const html = text(renderToStaticMarkup(await ArtistPage(params())));
    expect(html).toContain("Albums");
    expect(html).toContain("<h3");
    expect(html).toContain("Album a1");
  });

  it("gives every outside link a new tab and the safe relations", async () => {
    profiles.rows = [profile({ facebookUrl: "https://facebook.com/ana", websiteUrl: "https://ana.example" })];
    const html = renderToStaticMarkup(await ArtistPage(params()));
    const external = html.match(/<a [^>]*href="https?:[^"]*"[^>]*>/g) ?? [];
    expect(external).toHaveLength(2);
    for (const link of external) {
      expect(link).toContain('target="_blank"');
      expect(link).toContain('rel="noopener noreferrer nofollow"');
    }
  });

  it("never shows the user id in the HTML", async () => {
    profiles.rows = [profile({ bio: "Hello" })];
    listAlbums.mockResolvedValue([album("a1")]);
    expect(renderToStaticMarkup(await ArtistPage(params()))).not.toContain(USER_ID);
  });

  it("links the other track pages to the artist's address", async () => {
    listTracks.mockResolvedValue({ tracks: [], total: 30, page: 1, pages: 2 });
    const html = renderToStaticMarkup(await ArtistPage(params()));
    expect(html).toContain('href="/artists/artist-1?page=2"');
  });
});
