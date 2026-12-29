import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AddToPlaylistButton } from "@/components/library/add-to-playlist-button";
import { FavoriteButton } from "@/components/library/favorite-button";
import { LibraryProvider } from "@/components/library/library-provider";

vi.mock("@/actions/favorites", () => ({ setFavorite: vi.fn() }));
vi.mock("@/actions/playlists", () => ({ addToPlaylist: vi.fn() }));

const track = { id: "t1", title: "Night Drive" };

function render(signedIn: boolean, favoriteIds: string[] = []) {
  const children = createElement(
    Fragment,
    null,
    createElement(FavoriteButton, { track }),
    createElement(AddToPlaylistButton, { track }),
  );
  return renderToStaticMarkup(createElement(LibraryProvider, { signedIn, favoriteIds, playlists: [] }, children));
}

describe("library buttons when signed out", () => {
  it("both send the visitor to login and render no buttons", () => {
    const html = render(false);
    expect(html.match(/href="\/login"/g)).toHaveLength(2);
    expect(html).not.toContain("<button");
    expect(html).not.toContain("aria-pressed");
  });
});

describe("library buttons when signed in", () => {
  it("the heart is a button whose aria-pressed follows favoriteIds", () => {
    const saved = render(true, ["t1"]);
    expect(saved).toMatch(/<button[^>]*aria-pressed="true"/);
    expect(saved).toContain('aria-label="Favorite Night Drive"');

    const unsaved = render(true, ["other"]);
    expect(unsaved).toMatch(/<button[^>]*aria-pressed="false"/);
    expect(unsaved).toContain('aria-label="Favorite Night Drive"');
  });

  it("the add button is labelled with the track title", () => {
    const html = render(true);
    expect(html).toContain('aria-label="Add Night Drive to a playlist"');
    expect(html).not.toContain('href="/login"');
  });
});
