import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AlbumCard } from "@/components/albums/album-card";
import { ArtistLink } from "@/components/artists/artist-link";
import { TrackList } from "@/components/library/track-list";
import { TrackCard } from "@/components/tracks/track-card";
import HomePage from "@/app/(listener)/home/page";
import { toCard } from "@/lib/tracks";

const { getHomeTracks } = vi.hoisted(() => ({ getHomeTracks: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/tracks", async (original) => ({ ...(await original<typeof import("@/lib/tracks")>()), getHomeTracks }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/components/player/play-button", () => ({ PlayButton: () => null }));
vi.mock("@/components/library/favorite-button", () => ({ FavoriteButton: () => null }));
vi.mock("@/components/library/add-to-playlist-button", () => ({ AddToPlaylistButton: () => null }));

const render = (props: { id: string | null; name: string; className?: string }) =>
  renderToStaticMarkup(createElement(ArtistLink, props));

describe("the artist name on a track or an album", () => {
  it("links to the artist's page with the name as the text", () => {
    const html = render({ id: "profile-7", name: "SOF-TEST Artist", className: "truncate" });
    expect(html).toContain('href="/artists/profile-7"');
    expect(html).toContain(">SOF-TEST Artist</a>");
    expect(html).toContain("truncate");
    expect(html).toContain("hover:underline");
  });

  it("is plain text when there is no profile to link to", () => {
    const html = render({ id: null, name: "SOF-TEST Artist" });
    expect(html).toBe("SOF-TEST Artist");
    expect(html).not.toContain("<a");
  });
});

describe("an album card", () => {
  const album = { id: "album-1", title: "SOF-TEST Album", artist: "SOF-TEST Artist", trackCount: 2, coverUrl: null };

  it("opens the album from the title and the artist's page from the name, never one link inside another", () => {
    const html = renderToStaticMarkup(createElement(AlbumCard, { album: { ...album, artistId: "profile-7" } }));
    expect(html).toContain('href="/albums/album-1"');
    expect(html).toContain('href="/artists/profile-7"');
    expect(html).not.toMatch(/<a\b(?:(?!<\/a>)[\s\S])*<a\b/);
  });

  it("keeps the artist name as plain text when the producer has no profile", () => {
    const html = renderToStaticMarkup(createElement(AlbumCard, { album: { ...album, artistId: null } }));
    expect(html).toContain('href="/albums/album-1"');
    expect(html).not.toContain("/artists/");
  });

  // The rows around these links cut off what sticks out, so a focus ring drawn outside a link is lost.
  it("draws the focus ring inside the artist name, and on the whole card for the album title", () => {
    expect(render({ id: "profile-7", name: "SOF-TEST Artist" })).toContain("focus-visible:-outline-offset-2");

    const html = renderToStaticMarkup(createElement(AlbumCard, { album: { ...album, artistId: "profile-7" } }));
    const title = html.match(/<a [^>]*href="\/albums\/album-1"[^>]*>/)?.[0] ?? "";
    expect(title).toContain("focus-visible:outline-none");
    expect(title).toContain("focus-visible:after:outline-2");
    expect(title).toContain("focus-visible:after:-outline-offset-2");
  });
});

describe("the screens with artist names", () => {
  const track = {
    id: "track-1",
    title: "SOF-TEST Track",
    artist: "SOF-TEST Artist",
    artistId: "profile-7",
    label: null,
    bpm: null,
    musicalKey: null,
    isExclusive: false,
    coverUrl: null,
  };
  const linkTo = (id: string) => new RegExp(`<a [^>]*href="/artists/${id}"[^>]*>SOF-TEST Artist</a>`);

  it("links the name on a track card", () => {
    const html = renderToStaticMarkup(createElement(TrackCard, { track, queue: [track] }));
    expect(html).toMatch(linkTo("profile-7"));
  });

  it("links the name in a track list", () => {
    const html = renderToStaticMarkup(createElement(TrackList, { tracks: [track], unavailable: 0, empty: "none" }));
    expect(html).toMatch(linkTo("profile-7"));
  });

  it("links the name in the featured tiles and the Top 10 on Home", async () => {
    getHomeTracks.mockResolvedValue({
      featured: [{ ...track, artistId: "profile-featured" }],
      releases: [],
      top: [{ ...track, id: "track-2", artistId: "profile-top" }],
    });
    const html = renderToStaticMarkup(await HomePage());
    expect(html).toMatch(linkTo("profile-featured"));
    expect(html).toMatch(linkTo("profile-top"));
  });
});

describe("the track card data", () => {
  const row = {
    id: "track-1",
    title: "SOF-TEST Track",
    artist: "SOF-TEST Artist",
    label: null,
    bpm: 120,
    musicalKey: null,
    isExclusive: false,
    coverPath: null,
  };

  // The user id is not in the select; it is here so the check can see a mapping that returns it by mistake.
  const withProducer = (producer: object) => ({ ...row, producer }) as Parameters<typeof toCard>[0];

  it("carries the profile id as artistId, and not the producer", () => {
    const card = toCard(withProducer({ id: "user-9", producerProfile: { id: "profile-7" } }));
    expect(card.artistId).toBe("profile-7");
    expect(card).not.toHaveProperty("producer");
    expect(card).not.toHaveProperty("producerId");
    expect(JSON.stringify(card)).not.toContain("user-9");
  });

  it("gives a null artistId when the producer has no profile", () => {
    expect(toCard(withProducer({ id: "user-9", producerProfile: null })).artistId).toBeNull();
  });
});
