import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import StudioAlbumsPage from "@/app/studio/albums/page";
import EditAlbumPage from "@/app/studio/albums/[id]/page";
import { DashboardShell } from "@/components/shell/dashboard-shell";

const { requireProducer, albumFindMany, albumFindFirst, trackFindMany, formAlbum } = vi.hoisted(() => ({
  requireProducer: vi.fn(),
  albumFindMany: vi.fn(),
  albumFindFirst: vi.fn(),
  trackFindMany: vi.fn(),
  formAlbum: { album: undefined as unknown },
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/session", () => ({ requireProducer }));
vi.mock("@/lib/db", () => ({
  prisma: { album: { findMany: albumFindMany, findFirst: albumFindFirst }, track: { findMany: trackFindMany } },
}));
vi.mock("@/actions/albums", () => ({ changeAlbum: vi.fn(), changeAlbumTrack: vi.fn() }));
vi.mock("@/actions/album-covers", () => ({ removeAlbumCover: vi.fn() }));
vi.mock("@/components/auth/logout-button", () => ({ LogoutButton: () => "LOGOUT" }));
vi.mock("@/components/albums/album-cover-form", () => ({
  AlbumCoverForm: ({ albumId, hasCover }: { albumId: string; hasCover: boolean }) => `COVER_FORM:${albumId}:${hasCover}`,
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  usePathname: () => "/studio",
}));
vi.mock("@/components/albums/album-title-form", () => ({
  AlbumTitleForm: ({ album }: { album?: unknown }) => {
    formAlbum.album = album;
    return "TITLE_FORM";
  },
}));

const viewer = { id: "me", role: "PRODUCER", status: "ACTIVE", emailVerified: true, producerProfile: { status: "APPROVED", artistName: "SOF-TEST Artist" } };
const params = (id: string) => Promise.resolve({ id });
const item = (trackId: string, title: string, status: string, position: number) => ({
  position,
  track: { id: trackId, title, status },
});

describe("StudioAlbumsPage", () => {
  beforeEach(() => {
    requireProducer.mockReset().mockResolvedValue(viewer);
    albumFindMany.mockReset();
  });

  it("lists the viewer's albums newest first with the published count and the right action per status", async () => {
    albumFindMany.mockResolvedValue([
      { id: "a1", title: "Night Set", status: "PUBLISHED", items: [item("t1", "A", "PUBLISHED", 1), item("t2", "B", "DRAFT", 2)] },
      { id: "a2", title: "Gone", status: "REMOVED", items: [] },
    ]);
    const html = renderToStaticMarkup(await StudioAlbumsPage());
    expect(requireProducer).toHaveBeenCalledOnce();
    expect(albumFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { producerId: "me" }, orderBy: { createdAt: "desc" } }),
    );
    expect(html).toContain("My albums");
    expect(html.match(/<h1\b[^>]*>My albums<\/h1>/g)).toHaveLength(1);
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain("Night Set");
    expect(html).toContain("1 of 2 published");
    expect(html).toContain('href="/studio/albums/a1"');
    expect(html).not.toContain('href="/studio/albums/a2"');
    expect(html).toContain("Removed by an admin");
  });

  it("says so when the viewer has no albums", async () => {
    albumFindMany.mockResolvedValue([]);
    const html = renderToStaticMarkup(await StudioAlbumsPage());
    expect(html).toContain("You have no albums yet.");
  });
});

describe("EditAlbumPage", () => {
  beforeEach(() => {
    requireProducer.mockReset().mockResolvedValue(viewer);
    albumFindFirst.mockReset();
    trackFindMany.mockReset().mockResolvedValue([]);
    formAlbum.album = undefined;
  });

  function album(status: string, items: ReturnType<typeof item>[]) {
    return { id: "a1", title: "Night Set", status, items };
  }

  it("looks up only the viewer's own album that is not removed, and gives the form its id", async () => {
    albumFindFirst.mockResolvedValue(null);
    await expect(EditAlbumPage({ params: params("a1") })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(requireProducer).toHaveBeenCalledOnce();
    expect(albumFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "a1", producerId: "me", status: { not: "REMOVED" } } }),
    );
  });

  it("gives the title form the album id and title", async () => {
    albumFindFirst.mockResolvedValue(album("DRAFT", []));
    const html = renderToStaticMarkup(await EditAlbumPage({ params: params("a1") }));
    expect(formAlbum.album).toEqual({ id: "a1", title: "Night Set" });
    expect(html).toContain("TITLE_FORM");
    expect(html).toContain('href="/studio/albums"');
    expect(html).toContain("Back to my albums");
    expect(html.match(/<h1\b/g)).toHaveLength(1);
  });

  it("offers Publish only for a draft with a published track", async () => {
    albumFindFirst.mockResolvedValue(album("DRAFT", [item("t1", "A", "PUBLISHED", 1)]));
    const withTrack = renderToStaticMarkup(await EditAlbumPage({ params: params("a1") }));
    expect(withTrack).toContain(">Publish</button>");
    expect(withTrack).not.toContain("Publish at least one of its tracks first.");

    albumFindFirst.mockResolvedValue(album("DRAFT", [item("t1", "A", "DRAFT", 1)]));
    const withoutTrack = renderToStaticMarkup(await EditAlbumPage({ params: params("a1") }));
    expect(withoutTrack).not.toContain(">Publish</button>");
    expect(withoutTrack).toContain("Publish at least one of its tracks first.");
  });

  it("shows Move to draft for a published album, and the hidden note when no track is published", async () => {
    albumFindFirst.mockResolvedValue(album("PUBLISHED", [item("t1", "A", "PUBLISHED", 1)]));
    const live = renderToStaticMarkup(await EditAlbumPage({ params: params("a1") }));
    expect(live).toContain("Move to draft");
    expect(live).not.toContain("Hidden from listeners until one of its tracks is published.");

    albumFindFirst.mockResolvedValue(album("PUBLISHED", [item("t1", "A", "DRAFT", 1)]));
    const hidden = renderToStaticMarkup(await EditAlbumPage({ params: params("a1") }));
    expect(hidden).toContain("Move to draft");
    expect(hidden).toContain("Hidden from listeners until one of its tracks is published.");
  });

  it("offers Delete only for a draft", async () => {
    albumFindFirst.mockResolvedValue(album("DRAFT", []));
    expect(renderToStaticMarkup(await EditAlbumPage({ params: params("a1") }))).toContain("Delete");
    albumFindFirst.mockResolvedValue(album("PUBLISHED", []));
    expect(renderToStaticMarkup(await EditAlbumPage({ params: params("a1") }))).not.toContain(">Delete</button>");
  });

  it("up shows only when a live track comes before the row, down only when one comes after", async () => {
    albumFindFirst.mockResolvedValue(
      album("DRAFT", [
        item("r1", "Removed First", "REMOVED", 1),
        item("t1", "Alpha", "DRAFT", 2),
        item("t2", "Bravo", "DRAFT", 3),
        item("r2", "Removed Last", "REMOVED", 4),
      ]),
    );
    const html = renderToStaticMarkup(await EditAlbumPage({ params: params("a1") }));
    // Alpha has only a removed track before it, so no "up"; Bravo has Alpha before it.
    expect(html).not.toContain("Move Alpha up");
    expect(html).toContain("Move Alpha down");
    expect(html).toContain("Move Bravo up");
    // Bravo has only a removed track after it, so no "down".
    expect(html).not.toContain("Move Bravo down");
    // The removed rows show the lock text and no buttons.
    expect(html.match(/Removed by an admin/g)).toHaveLength(2);
    expect(html).not.toContain("Move Removed First");
    expect(html).not.toContain("Remove Removed Last");
    expect(html).toContain("Remove Alpha from album");
  });

  it("lists a removed track in a single-track album with no buttons", async () => {
    albumFindFirst.mockResolvedValue(album("DRAFT", [item("r1", "Gone", "REMOVED", 1)]));
    const html = renderToStaticMarkup(await EditAlbumPage({ params: params("a1") }));
    expect(html).toContain("Removed by an admin");
    expect(html).not.toContain("Remove Gone from album");
  });

  it("says when the album has no tracks", async () => {
    albumFindFirst.mockResolvedValue(album("DRAFT", []));
    const html = renderToStaticMarkup(await EditAlbumPage({ params: params("a1") }));
    expect(html).toContain("No tracks yet. Add one below.");
  });

  it("offers the viewer's own unattached live tracks with an Add button each", async () => {
    albumFindFirst.mockResolvedValue(album("DRAFT", []));
    trackFindMany.mockResolvedValue([{ id: "t9", title: "Loose One" }]);
    const html = renderToStaticMarkup(await EditAlbumPage({ params: params("a1") }));
    expect(trackFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { producerId: "me", status: { not: "REMOVED" }, albumItem: null },
        orderBy: { createdAt: "desc" },
      }),
    );
    expect(html).toContain('Add<span class="sr-only"> Loose One</span>');
  });

  it("says when no track is left to add, and stops offering buttons at 50 tracks", async () => {
    albumFindFirst.mockResolvedValue(album("DRAFT", []));
    trackFindMany.mockResolvedValue([]);
    const none = renderToStaticMarkup(await EditAlbumPage({ params: params("a1") }));
    expect(none).toContain("All your tracks are on an album, or you have none yet.");

    const full = Array.from({ length: 50 }, (_, index) => item(`f${index}`, `Full ${index}`, "DRAFT", index + 1));
    albumFindFirst.mockResolvedValue(album("DRAFT", full));
    trackFindMany.mockResolvedValue([{ id: "t9", title: "Loose One" }]);
    const fullHtml = renderToStaticMarkup(await EditAlbumPage({ params: params("a1") }));
    expect(fullHtml).toContain("This album is full.");
    expect(fullHtml).not.toContain('<span class="sr-only"> Loose One</span>');
  });

  // A title with no spaces must break inside the page instead of widening it.
  it("lets a long unbroken title wrap in the heading and in every track row", async () => {
    albumFindFirst.mockResolvedValue(album("DRAFT", [item("t1", "Alpha", "DRAFT", 1), item("r1", "Gone", "REMOVED", 2)]));
    trackFindMany.mockResolvedValue([{ id: "t9", title: "Loose One" }]);
    const html = renderToStaticMarkup(await EditAlbumPage({ params: params("a1") }));
    expect(html).toMatch(/<h1 class="[^"]*wrap-anywhere[^"]*">Night Set</);
    for (const title of ["Alpha", "Gone", "Loose One"]) {
      expect(html).toMatch(new RegExp(`<span class="[^"]*wrap-anywhere[^"]*">${title}</span>`));
    }
  });

  // The focus wrapper must outlive the list, so the focus stays in the section when the last row goes.
  it("keeps the focus wrapper around the message that replaces an emptied list", async () => {
    const wrapped = (message: string) => `<div tabindex="-1"><p class="text-dim">${message}</p></div>`;
    albumFindFirst.mockResolvedValue(album("DRAFT", []));
    const empty = renderToStaticMarkup(await EditAlbumPage({ params: params("a1") }));
    expect(empty).toContain(wrapped("No tracks yet. Add one below."));
    expect(empty).toContain(wrapped("All your tracks are on an album, or you have none yet."));

    const full = Array.from({ length: 50 }, (_, index) => item(`f${index}`, `Full ${index}`, "DRAFT", index + 1));
    albumFindFirst.mockResolvedValue(album("DRAFT", full));
    expect(renderToStaticMarkup(await EditAlbumPage({ params: params("a1") }))).toContain(wrapped("This album is full."));
  });

  it("always shows the note about published tracks and a link to the studio", async () => {
    albumFindFirst.mockResolvedValue(album("DRAFT", []));
    const html = renderToStaticMarkup(await EditAlbumPage({ params: params("a1") }));
    expect(html).toContain("Only published tracks appear to listeners. Publish tracks one by one in");
    expect(html).toContain('href="/studio"');
  });
});

describe("EditAlbumPage cover", () => {
  beforeEach(() => {
    requireProducer.mockReset().mockResolvedValue(viewer);
    albumFindFirst.mockReset();
    trackFindMany.mockReset().mockResolvedValue([]);
  });

  const tile = (trackId: string, title: string, status: string, position: number, coverPath: string | null) => ({
    position,
    track: { id: trackId, title, status, coverPath },
  });
  const withItems = (coverPath: string | null, items: ReturnType<typeof tile>[]) => ({
    id: "a1",
    title: "Night Set",
    status: "DRAFT",
    coverPath,
    items,
  });

  it("without a verified email, puts the verify text in place of Publish and hides the cover form", async () => {
    requireProducer.mockResolvedValue({ ...viewer, emailVerified: false });
    albumFindFirst.mockResolvedValue(withItems(null, [tile("t1", "A", "PUBLISHED", 1, null)]));
    const html = renderToStaticMarkup(await EditAlbumPage({ params: params("a1") }));
    expect(html).toContain("Verify your email to publish");
    expect(html).not.toContain(">Publish</button>");
    expect(html).not.toContain("COVER_FORM");
    expect(html).toContain(">Delete</button>");
  });

  it("without a verified email, still offers Move to draft on a published album", async () => {
    requireProducer.mockResolvedValue({ ...viewer, emailVerified: false });
    albumFindFirst.mockResolvedValue({ ...withItems(null, [tile("t1", "A", "PUBLISHED", 1, null)]), status: "PUBLISHED" });
    const html = renderToStaticMarkup(await EditAlbumPage({ params: params("a1") }));
    expect(html).toContain(">Move to draft</button>");
    expect(html).not.toContain(">Publish</button>");
  });

  it("shows the album's own upload, gives the form the album id, and offers to remove the upload", async () => {
    albumFindFirst.mockResolvedValue(withItems("albums/a1/cover-own12345.png", []));
    const html = renderToStaticMarkup(await EditAlbumPage({ params: params("a1") }));
    expect(html).toContain("/api/albums/a1/cover?v=own12345");
    expect(html).toContain("COVER_FORM:a1:true");
    expect(html).toContain("Remove uploaded cover");
  });

  it("without an upload, shows the first published track's cover and no remove button", async () => {
    albumFindFirst.mockResolvedValue(
      withItems(null, [tile("t1", "Quiet", "PUBLISHED", 1, null), tile("t2", "Loud", "PUBLISHED", 2, "tracks/t2/cover-bbbbbbbb.jpg")]),
    );
    const html = renderToStaticMarkup(await EditAlbumPage({ params: params("a1") }));
    expect(html).toContain("/api/tracks/t2/cover?v=bbbbbbbb");
    expect(html).toContain("COVER_FORM:a1:false");
    expect(html).not.toContain("Remove uploaded cover");
    expect(html).toContain("Without an upload, the album shows the cover of its first published track that has one.");
  });

  it("does not use a draft track's cover", async () => {
    albumFindFirst.mockResolvedValue(withItems(null, [tile("d1", "Draft", "DRAFT", 1, "tracks/d1/cover-aaaaaaaa.jpg")]));
    const html = renderToStaticMarkup(await EditAlbumPage({ params: params("a1") }));
    expect(html).not.toContain("/api/tracks/d1/cover");
    expect(html).not.toContain("Remove uploaded cover");
  });
});

describe("Studio menu", () => {
  it("lists My albums after My tracks, linking to /studio/albums", () => {
    const props = { area: "studio" as const, email: "producer@example.com", children: null };
    const html = renderToStaticMarkup(createElement(DashboardShell, props));
    const tracksAt = html.indexOf("My tracks");
    const albumsAt = html.indexOf("My albums");
    expect(tracksAt).toBeGreaterThan(-1);
    expect(albumsAt).toBeGreaterThan(tracksAt);
    expect(html).toContain('href="/studio/albums"');
  });
});
