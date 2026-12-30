import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AlbumsPage from "@/app/(listener)/albums/page";
import AlbumPage, { generateMetadata } from "@/app/(listener)/albums/[id]/page";
import { findAlbum, getAlbumPage } from "@/lib/albums";

const { getViewer, notFound } = vi.hoisted(() => ({
  getViewer: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/navigation", () => ({ notFound }));
vi.mock("@/lib/albums", () => ({ getAlbumPage: vi.fn(), findAlbum: vi.fn() }));
vi.mock("@/lib/session", () => ({ getViewer }));
vi.mock("@/components/library/favorite-button", () => ({ FavoriteButton: () => null }));
vi.mock("@/components/library/add-to-playlist-button", () => ({ AddToPlaylistButton: () => null }));
vi.mock("@/components/player/play-button", () => ({ PlayButton: () => null }));
vi.mock("@/components/tracks/cover", () => ({ Cover: () => null }));

const text = (html: string) => html.replace(/<!-- -->/g, "");

const album = (id: string, title: string, trackCount: number) => ({
  id,
  title,
  artist: "Ana",
  artistId: "profile-ana",
  trackCount,
  coverUrl: null,
});

const track = (id: string, title: string) => ({
  id,
  title,
  artist: "Ana",
  artistId: "profile-ana",
  label: null,
  bpm: null,
  musicalKey: null,
  isExclusive: false,
  coverUrl: null,
  isFavorite: false,
});

const listPage = vi.mocked(getAlbumPage);
const find = vi.mocked(findAlbum);

beforeEach(() => {
  vi.clearAllMocks();
  getViewer.mockResolvedValue(null);
  listPage.mockResolvedValue({ albums: [], total: 0, page: 1, pages: 1 });
});

describe("/albums", () => {
  it("passes the parsed page number to the query", async () => {
    await AlbumsPage({ searchParams: Promise.resolve({ page: "2" }) });
    expect(listPage).toHaveBeenCalledWith(2);
  });

  it("shows each album as a link with its track count", async () => {
    listPage.mockResolvedValue({
      albums: [album("a1", "Night Drive", 1), album("a2", "Sun Set", 2)],
      total: 2,
      page: 1,
      pages: 1,
    });
    const html = text(renderToStaticMarkup(await AlbumsPage({ searchParams: Promise.resolve({}) })));
    expect(html).toContain('href="/albums/a1"');
    expect(html).toContain('href="/albums/a2"');
    expect(html).toContain("Night Drive");
    expect(html).toContain("1 track");
    expect(html).toContain("2 tracks");
  });

  it("shows the empty message when there are no albums", async () => {
    const html = renderToStaticMarkup(await AlbumsPage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("No albums yet.");
  });

  it("shows page links with the page query", async () => {
    listPage.mockResolvedValue({ albums: [album("a1", "Night Drive", 1)], total: 30, page: 1, pages: 2 });
    const html = renderToStaticMarkup(await AlbumsPage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain('href="/albums?page=2"');
  });

  it("does not ask for a sign-in", async () => {
    await AlbumsPage({ searchParams: Promise.resolve({}) });
    expect(getViewer).not.toHaveBeenCalled();
  });
});

describe("/albums/[id]", () => {
  it("shows the title, artist, track count and tracks in order", async () => {
    find.mockResolvedValue({
      id: "a1",
      title: "Night Drive",
      artist: "Ana",
      artistId: null,
      coverUrl: null,
      tracks: [track("t1", "First Light"), track("t2", "Second Wind")],
    });
    const html = text(renderToStaticMarkup(await AlbumPage({ params: Promise.resolve({ id: "a1" }) })));
    expect(html).toContain("<h1");
    expect(html).toContain("Night Drive");
    expect(html).toContain("By Ana · 2 tracks");
    expect(html.indexOf("First Light")).toBeLessThan(html.indexOf("Second Wind"));
    expect(html).toContain('href="/albums"');
  });

  it("links the artist name to the artist's page", async () => {
    find.mockResolvedValue({ id: "a1", title: "Night Drive", artist: "Ana", artistId: "profile-ana", coverUrl: null, tracks: [] });
    const html = text(renderToStaticMarkup(await AlbumPage({ params: Promise.resolve({ id: "a1" }) })));
    expect(html).toMatch(/By <a [^>]*href="\/artists\/profile-ana"[^>]*>Ana<\/a>/);
  });

  // A title or artist name with no spaces must break inside the page instead of widening it.
  it("lets a long unbroken title and artist name wrap", async () => {
    find.mockResolvedValue({ id: "a1", title: "Night Drive", artist: "Ana", artistId: null, coverUrl: null, tracks: [] });
    const html = renderToStaticMarkup(await AlbumPage({ params: Promise.resolve({ id: "a1" }) }));
    expect(html).toMatch(/<div class="[^"]*wrap-anywhere[^"]*"><h1[^>]*>Night Drive<\/h1><p[^>]*>By /);
  });

  it("calls notFound when the album is not public", async () => {
    find.mockResolvedValue(null);
    await expect(AlbumPage({ params: Promise.resolve({ id: "gone" }) })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalled();
  });

  it("uses the album title in the page title, else Album", async () => {
    find.mockResolvedValue({ id: "a1", title: "Night Drive", artist: "Ana", artistId: null, coverUrl: null, tracks: [] });
    expect(await generateMetadata({ params: Promise.resolve({ id: "a1" }) })).toEqual({ title: "Night Drive" });
    find.mockResolvedValue(null);
    expect(await generateMetadata({ params: Promise.resolve({ id: "x" }) })).toEqual({ title: "Album" });
  });

  it("does not ask for a sign-in", async () => {
    find.mockResolvedValue({ id: "a1", title: "Night Drive", artist: "Ana", artistId: null, coverUrl: null, tracks: [] });
    await AlbumPage({ params: Promise.resolve({ id: "a1" }) });
    expect(getViewer).not.toHaveBeenCalled();
  });
});
