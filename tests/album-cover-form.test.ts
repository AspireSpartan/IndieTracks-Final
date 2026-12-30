import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AlbumCoverForm } from "@/components/albums/album-cover-form";

// Hook slots in call order: error, progress, saved, busy. Static rendering cannot run a save, so a test sets them.
const { slots } = vi.hoisted(() => ({ slots: { next: 0, values: [] as unknown[] } }));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return { ...actual, useState: (initial: unknown) => [slots.values[slots.next++] ?? initial, () => {}] };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), unstable_rethrow: vi.fn() }));
vi.mock("@/actions/album-covers", () => ({ setAlbumCover: vi.fn() }));
vi.mock("@/actions/tracks", () => ({ startUpload: vi.fn() }));

const SAVED = 2;

function render(hasCover: boolean) {
  slots.next = 0;
  return renderToStaticMarkup(createElement(AlbumCoverForm, { albumId: "a1", hasCover }));
}

beforeEach(() => {
  slots.values = [];
  slots.values[SAVED] = "Cover saved.";
});

describe("album cover form message", () => {
  it("shows that the cover was saved while the album has its upload", () => {
    expect(render(true)).toContain("Cover saved.");
  });

  it("drops the message once the uploaded cover is removed", () => {
    expect(render(false)).not.toContain("Cover saved.");
  });
});
