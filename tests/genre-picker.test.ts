import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GenrePicker } from "@/components/tracks/genre-picker";
import { checkDetails } from "@/components/tracks/track-form";
import { getGenres } from "@/lib/genres";

const { findMany } = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: { genre: { findMany } } }));
vi.mock("@/actions/tracks", () => ({ createTrack: vi.fn(), startUpload: vi.fn(), updateTrack: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

describe("getGenres", () => {
  beforeEach(() => findMany.mockReset());

  it("returns the genres in name order with Other last", async () => {
    findMany.mockResolvedValue([
      { id: "g-other", name: "Other" },
      { id: "g-rock", name: "Rock" },
      { id: "g-bass", name: "Bass House" },
      { id: "g-acoustic", name: "Acoustic" },
    ]);
    await expect(getGenres()).resolves.toEqual([
      { id: "g-acoustic", name: "Acoustic" },
      { id: "g-bass", name: "Bass House" },
      { id: "g-rock", name: "Rock" },
      { id: "g-other", name: "Other" },
    ]);
    expect(findMany).toHaveBeenCalledWith({ select: { id: true, name: true } });
  });
});

describe("GenrePicker", () => {
  const genres = [
    { id: "g1", name: "Techno" },
    { id: "g2", name: "House" },
  ];

  it("renders one named checkbox per genre in a fieldset with a legend and a linked hint", () => {
    const html = renderToStaticMarkup(createElement(GenrePicker, { genres, selected: [] }));
    expect(html).toMatch(/<fieldset\b/);
    expect(html).toContain(">Genres</legend>");
    expect(html.match(/name="genreIds"/g)).toHaveLength(2);
    expect(html).toContain('value="g1"');
    expect(html).toContain("Choose up to 3. A draft can wait, but a track needs a genre to be published.");
    const id = html.match(/aria-describedby="([^"]+)"/)?.[1];
    expect(id).toBeTruthy();
    expect(html).toContain(`id="${id}"`);
  });

  it("checks only the selected genres", () => {
    const html = renderToStaticMarkup(createElement(GenrePicker, { genres, selected: ["g2"] }));
    const boxes = html.match(/<input\b[^>]*>/g) ?? [];
    expect(boxes).toHaveLength(2);
    expect(boxes[0]).not.toContain("checked");
    expect(boxes[1]).toContain("checked");
  });
});

describe("checkDetails genres", () => {
  const base = { title: "SOF-TEST Song", label: "", bpm: "", musicalKey: "" };

  it("refuses more than 3 genres before any upload", () => {
    expect(checkDetails({ ...base, genreIds: ["a", "b", "c", "d"] })).toBe("Choose up to 3 genres.");
  });

  it("accepts 0 to 3 genres", () => {
    expect(checkDetails({ ...base, genreIds: [] })).toBeUndefined();
    expect(checkDetails({ ...base, genreIds: ["a", "b", "c"] })).toBeUndefined();
  });
});
