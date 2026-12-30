import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ChartsPage from "@/app/(listener)/charts/page";
import TrendingPage from "@/app/(listener)/trending/page";
import { TrackList } from "@/components/library/track-list";
import { getAllTimeChart, getRecentChart } from "@/lib/charts";

const { getViewer } = vi.hoisted(() => ({ getViewer: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/charts", () => ({ getAllTimeChart: vi.fn(), getRecentChart: vi.fn() }));
vi.mock("@/lib/session", () => ({ getViewer }));
vi.mock("@/components/auth/logout-button", () => ({ LogoutButton: () => null }));
vi.mock("@/components/library/favorite-button", () => ({ FavoriteButton: () => null }));
vi.mock("@/components/library/add-to-playlist-button", () => ({ AddToPlaylistButton: () => null }));
vi.mock("@/components/player/play-button", () => ({ PlayButton: () => null }));
vi.mock("@/components/tracks/cover", () => ({ Cover: () => null }));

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

const allTime = vi.mocked(getAllTimeChart);
const recent = vi.mocked(getRecentChart);

const charts = (period?: string | string[]) =>
  ChartsPage({ searchParams: Promise.resolve(period === undefined ? {} : { period }) });

// Static markup has no comment markers between text nodes in our output; strip them anyway.
const text = (html: string) => html.replace(/<!-- -->/g, "");

/** The anchor tags of the period tabs, in document order. */
function tabs(html: string) {
  const nav = html.match(/<nav aria-label="Chart period".*?<\/nav>/s)?.[0] ?? "";
  return nav.match(/<a [^>]*>[^<]*<\/a>/g) ?? [];
}

beforeEach(() => {
  vi.clearAllMocks();
  getViewer.mockResolvedValue(null);
  allTime.mockResolvedValue([]);
  recent.mockResolvedValue([]);
});

describe("/charts chooses the list from the period", () => {
  it("shows All time with no period", async () => {
    await charts();
    expect(allTime).toHaveBeenCalledTimes(1);
    expect(recent).not.toHaveBeenCalled();
  });

  it("shows All time for an unknown period", async () => {
    await charts("year");
    expect(allTime).toHaveBeenCalledTimes(1);
    expect(recent).not.toHaveBeenCalled();
  });

  it("shows All time for a repeated period", async () => {
    await charts(["month", "month"]);
    expect(allTime).toHaveBeenCalledTimes(1);
    expect(recent).not.toHaveBeenCalled();
  });

  it("shows the last 30 days for period=month", async () => {
    await charts("month");
    expect(recent).toHaveBeenCalledWith(30);
    expect(allTime).not.toHaveBeenCalled();
  });
});

describe("/trending", () => {
  it("shows the last 7 days", async () => {
    await TrendingPage();
    expect(recent).toHaveBeenCalledWith(7);
    expect(allTime).not.toHaveBeenCalled();
  });
});

describe("period tabs", () => {
  it("marks only the open tab with aria-current", async () => {
    const [all, month] = tabs(text(renderToStaticMarkup(await charts())));
    expect(all).toContain('aria-current="page"');
    expect(month).not.toContain("aria-current");

    const [all2, month2] = tabs(text(renderToStaticMarkup(await charts("month"))));
    expect(all2).not.toContain("aria-current");
    expect(month2).toContain('aria-current="page"');
  });

  it("links All time to /charts and This month to /charts?period=month", async () => {
    const [all, month] = tabs(text(renderToStaticMarkup(await charts())));
    expect(all).toContain('href="/charts"');
    expect(month).toContain('href="/charts?period=month"');
  });
});

describe("ranked rows", () => {
  it("shows ranks 1 and 2 in order", async () => {
    allTime.mockResolvedValue([card("a", "First Song"), card("b", "Second Song")]);
    const html = text(renderToStaticMarkup(await charts()));
    const first = html.indexOf(">1.<");
    const second = html.indexOf(">2.<");
    expect(first).toBeGreaterThan(-1);
    expect(second).toBeGreaterThan(first);
    expect(html.indexOf("First Song")).toBeLessThan(html.indexOf("Second Song"));
  });

  it("shows no rank on a list without ranked", () => {
    const html = renderToStaticMarkup(
      createElement(TrackList, { tracks: [card("a", "Plain Song")], unavailable: 0, empty: "none" }),
    );
    expect(html).toContain("Plain Song");
    expect(html).not.toContain("text-right text-dim");
  });
});

describe("empty messages", () => {
  it("says No plays yet. for All time", async () => {
    expect(text(renderToStaticMarkup(await charts()))).toContain("No plays yet.");
  });

  it("says No plays in the last 30 days. for This month", async () => {
    expect(text(renderToStaticMarkup(await charts("month")))).toContain("No plays in the last 30 days.");
  });

  it("says No plays in the last 7 days. for Trending", async () => {
    expect(text(renderToStaticMarkup(await TrendingPage()))).toContain("No plays in the last 7 days.");
  });
});

describe("header items", () => {
  it("links Top Charts and Trending, and Albums stays text", async () => {
    const { Header } = await import("@/components/shell/header");
    const html = renderToStaticMarkup(await Header());
    expect(html).toContain('href="/charts"');
    expect(html).toContain('href="/trending"');
    expect(html).not.toContain('href="/albums"');
    expect(html).toMatch(/<span title="Not built yet"[^>]*>Albums<\/span>/);
  });
});
