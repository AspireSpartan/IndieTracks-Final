import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import FavoritesPage from "@/app/(listener)/(library)/library/favorites/page";
import LibraryPage from "@/app/(listener)/(library)/library/page";
import NewPlaylistPage from "@/app/(listener)/(library)/library/playlists/new/page";
import PlaylistsPage from "@/app/(listener)/(library)/library/playlists/page";
import { LibraryNav } from "@/components/library/library-nav";

const { requireViewer, getFavorites, getPlaylists } = vi.hoisted(() => ({
  requireViewer: vi.fn(),
  getFavorites: vi.fn(),
  getPlaylists: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/session", () => ({ requireViewer }));
vi.mock("@/lib/library", () => ({ getFavorites, getPlaylists }));
vi.mock("@/actions/playlists", () => ({ createPlaylist: vi.fn(), renamePlaylist: vi.fn() }));
vi.mock("@/components/library/favorite-button", () => ({ FavoriteButton: () => null }));
vi.mock("@/components/library/add-to-playlist-button", () => ({ AddToPlaylistButton: () => null }));
vi.mock("@/components/player/play-button", () => ({ PlayButton: () => null }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/library/favorites",
  useRouter: () => ({ push: vi.fn() }),
}));

const viewer = { id: "viewer-1", name: "Ana" };
const card = {
  id: "t1",
  title: "Night Drive",
  artist: "Ana",
  label: null,
  bpm: null,
  musicalKey: null,
  isExclusive: false,
  coverUrl: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  requireViewer.mockResolvedValue(viewer);
  getFavorites.mockResolvedValue({ tracks: [], unavailable: 0 });
  getPlaylists.mockResolvedValue([]);
});

describe("library pages ask for the viewer first", () => {
  const pages = {
    "My library": LibraryPage,
    "Favorite tracks": FavoritesPage,
    Playlists: PlaylistsPage,
    "Create playlist": NewPlaylistPage,
  };

  for (const [name, Page] of Object.entries(pages)) {
    it(`${name} stops before reading data when there is no viewer`, async () => {
      requireViewer.mockRejectedValue(new Error("redirect to login"));
      await expect(Page()).rejects.toThrow("redirect to login");
      expect(getFavorites).not.toHaveBeenCalled();
      expect(getPlaylists).not.toHaveBeenCalled();
    });

    it(`${name} calls requireViewer`, async () => {
      await Page();
      expect(requireViewer).toHaveBeenCalledTimes(1);
    });
  }
});

describe("favorite tracks page", () => {
  it("passes the viewer's own id to getFavorites", async () => {
    await FavoritesPage();
    expect(getFavorites.mock.calls[0][0]).toBe("viewer-1");
  });

  it("shows the unavailable note with a count and no hidden title", async () => {
    getFavorites.mockResolvedValue({ tracks: [card], unavailable: 2 });
    const html = renderToStaticMarkup(await FavoritesPage());
    expect(html).toContain("Night Drive");
    expect(html).toContain("2 tracks are unavailable right now.");
  });

  it("shows the empty message when there are no favorites", async () => {
    const html = renderToStaticMarkup(await FavoritesPage());
    expect(html).toContain("No favorite tracks yet.");
  });

  it("shows the note, not the empty message, when every saved track is hidden", async () => {
    getFavorites.mockResolvedValue({ tracks: [], unavailable: 3 });
    const html = renderToStaticMarkup(await FavoritesPage());
    expect(html).toContain("3 tracks are unavailable right now.");
    expect(html).not.toContain("No favorite tracks yet.");
  });

});

describe("My library page", () => {
  it("lists playlists and the 12 newest favorites with a link to all", async () => {
    getPlaylists.mockResolvedValue([{ id: "p1", name: "Late Set", isPublic: true, trackCount: 4 }]);
    getFavorites.mockResolvedValue({ tracks: [card], unavailable: 0 });
    const html = renderToStaticMarkup(await LibraryPage());

    expect(getFavorites).toHaveBeenCalledWith("viewer-1", 12);
    expect(html).toContain("<h1");
    expect(html).toContain("My library");
    expect(html).toContain("Late Set");
    expect(html).toContain("Public");
    expect(html).toContain('href="/playlists/p1"');
    expect(html).toContain("Night Drive");
    expect(html).toContain('href="/library/favorites"');
    expect(html).toContain("All favorite tracks");
  });

  it("shows the playlist and favorites empty messages", async () => {
    const html = renderToStaticMarkup(await LibraryPage());
    expect(html).toContain("You have no playlists yet.");
    expect(html).toContain("No favorite tracks yet.");
  });
});

describe("playlists page", () => {
  it("lists each playlist as private or public and links to create one", async () => {
    getPlaylists.mockResolvedValue([
      { id: "p1", name: "Late Set", isPublic: true, trackCount: 4 },
      { id: "p2", name: "Drafts", isPublic: false, trackCount: 0 },
    ]);
    const html = renderToStaticMarkup(await PlaylistsPage());
    expect(html).toContain("Late Set");
    expect(html).toContain("Drafts");
    expect(html).toContain("Public");
    expect(html).toContain("Private");
    expect(html).toContain('href="/library/playlists/new"');
  });

  it("shows the empty message when there are no playlists", async () => {
    const html = renderToStaticMarkup(await PlaylistsPage());
    expect(html).toContain("You have no playlists yet.");
  });
});

describe("create playlist page", () => {
  it("renders a required name field of at most 60 characters", async () => {
    const html = renderToStaticMarkup(await NewPlaylistPage());
    expect(html).toContain('name="name"');
    expect(html).toContain('maxLength="60"');
    expect(html).toContain("required");
  });
});

describe("library navigation", () => {
  it("labels the nav and links the four library pages", () => {
    const html = renderToStaticMarkup(createElement(LibraryNav));
    expect(html).toContain('aria-label="Library"');
    expect(html).toContain('href="/library"');
    expect(html).toContain('href="/library/playlists"');
    expect(html).toContain('href="/library/playlists/new"');
    expect(html).toContain('href="/library/favorites"');
  });

  it("marks the open page with aria-current", () => {
    const html = renderToStaticMarkup(createElement(LibraryNav));
    expect(html).toMatch(/<a (?:[^>]*\s)?aria-current="page"[^>]*href="\/library\/favorites"|<a (?:[^>]*\s)?href="\/library\/favorites"[^>]*aria-current="page"/);
  });
});
