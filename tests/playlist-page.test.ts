import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PlaylistPage, { generateMetadata } from "@/app/(listener)/(library)/playlists/[id]/page";

const { findPlaylist } = vi.hoisted(() => ({ findPlaylist: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/library", () => ({ findPlaylist }));
vi.mock("@/actions/playlists", () => ({ changePlaylist: vi.fn(), changePlaylistTrack: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/components/library/playlist-name-form", () => ({ PlaylistNameForm: () => createElement("span", null, "NAME-FORM") }));
vi.mock("@/components/library/copy-link-button", () => ({ CopyLinkButton: () => createElement("span", null, "COPY-LINK") }));
vi.mock("@/components/library/favorite-button", () => ({ FavoriteButton: () => null }));
vi.mock("@/components/library/add-to-playlist-button", () => ({ AddToPlaylistButton: () => null }));
vi.mock("@/components/player/play-button", () => ({ PlayButton: () => null }));

const card = (id: string, title: string) => ({
  id,
  title,
  artist: "Ana",
  label: null,
  bpm: null,
  musicalKey: null,
  isExclusive: false,
  coverUrl: null,
});

function playlist(overrides: Partial<{ isPublic: boolean; isOwner: boolean; tracks: ReturnType<typeof card>[] }> = {}) {
  return {
    id: "p1",
    name: "Road Songs",
    isPublic: true,
    ownerName: "Ana",
    isOwner: false,
    tracks: [card("t1", "Night Drive"), card("t2", "Morning Sun")],
    unavailable: 0,
    ...overrides,
  };
}

async function render(id = "p1") {
  const element = await PlaylistPage({ params: Promise.resolve({ id }) });
  return renderToStaticMarkup(element);
}

beforeEach(() => {
  findPlaylist.mockReset();
});

describe("playlist page for a missing or hidden playlist", () => {
  it("calls notFound when findPlaylist returns null", async () => {
    findPlaylist.mockResolvedValue(null);
    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("uses the generic title and no index for a playlist it cannot see", async () => {
    findPlaylist.mockResolvedValue(null);
    const meta = await generateMetadata({ params: Promise.resolve({ id: "p1" }) });
    expect(meta.title).toBe("Playlist");
    expect(meta.robots).toMatchObject({ index: false });
    expect(JSON.stringify(meta)).not.toContain("Road Songs");
  });

  it("never indexes a playlist that it can show", async () => {
    findPlaylist.mockResolvedValue(playlist());
    const meta = await generateMetadata({ params: Promise.resolve({ id: "p1" }) });
    expect(meta.title).toBe("Road Songs");
    expect(meta.robots).toMatchObject({ index: false });
  });
});

describe("playlist page for a visitor", () => {
  it("shows the name, owner and tracks but no owner control", async () => {
    findPlaylist.mockResolvedValue(playlist({ isOwner: false }));
    const html = await render();
    expect(html).toContain("Road Songs");
    expect(html).toContain("By Ana");
    expect(html).toContain("Night Drive");
    expect(html).toContain("Morning Sun");
    expect(html).not.toContain("NAME-FORM");
    expect(html).not.toContain(">Delete<");
    expect(html).not.toContain("from playlist");
    expect(html).not.toContain("Make public");
    expect(html).not.toContain("Make private");
    expect(html).not.toContain("COPY-LINK");
    expect(html).not.toContain("Move Night Drive down");
    expect(html).not.toContain("Move Morning Sun up");
  });

  it("gets the plain empty message when there are no tracks", async () => {
    findPlaylist.mockResolvedValue(playlist({ isOwner: false, tracks: [] }));
    const html = await render();
    expect(html).toContain("No tracks yet.");
    expect(html).not.toContain("Use Add to playlist");
  });
});

describe("playlist page for the owner", () => {
  it("shows every owner control on a private playlist", async () => {
    findPlaylist.mockResolvedValue(playlist({ isOwner: true, isPublic: false }));
    const html = await render();
    expect(html).toContain("Make public");
    expect(html).toContain("Only you can open this playlist.");
    expect(html).toContain("NAME-FORM");
    expect(html).toContain(">Delete<");
    expect(html).toContain("from playlist");
    expect(html).not.toContain("COPY-LINK");
  });

  it("offers the link copy and make private when the playlist is public", async () => {
    findPlaylist.mockResolvedValue(playlist({ isOwner: true, isPublic: true }));
    const html = await render();
    expect(html).toContain("Make private");
    expect(html).toContain("Anyone with the link can open this playlist");
    expect(html).toContain("COPY-LINK");
  });

  it("gives the first row no Move up and the last row no Move down", async () => {
    findPlaylist.mockResolvedValue(playlist({ isOwner: true }));
    const html = await render();
    expect(html).not.toContain("Move Night Drive up");
    expect(html).toContain("Move Night Drive down");
    expect(html).toContain("Move Morning Sun up");
    expect(html).not.toContain("Move Morning Sun down");
    expect(html).toContain("Remove Night Drive from playlist");
  });

  it("gets the owner empty message when there are no tracks", async () => {
    findPlaylist.mockResolvedValue(playlist({ isOwner: true, tracks: [] }));
    const html = await render();
    expect(html).toContain("No tracks yet. Use Add to playlist on any track.");
  });
});
