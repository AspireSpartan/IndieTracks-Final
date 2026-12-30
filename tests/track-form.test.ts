import { createElement, type ComponentProps, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { updateTrack } from "@/actions/tracks";
import { TrackForm } from "@/components/tracks/track-form";

vi.mock("@/actions/tracks", () => ({ createTrack: vi.fn(), startUpload: vi.fn(), updateTrack: vi.fn(async () => ({})) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const genres = [
  { id: "g1", name: "Techno" },
  { id: "g2", name: "House" },
  { id: "g3", name: "Rock" },
];
const track = {
  id: "t1",
  title: "SOF-TEST Song",
  label: "",
  bpm: "",
  musicalKey: "",
  isExclusive: false,
  genreIds: ["g1", "g3"],
};

/** Renders the form and keeps the element it returned, so the test can submit it without a DOM. */
function renderForm(extra: { canUpload?: boolean } = {}) {
  let form!: ReactElement<ComponentProps<"form">>;
  function Probe() {
    form = TrackForm({ genres, track, ...extra }) as typeof form;
    return form;
  }
  const html = renderToStaticMarkup(createElement(Probe));
  return { form, html };
}

describe("TrackForm genres", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("ticks the saved genres", () => {
    const boxes = renderForm().html.match(/<input\b[^>]*name="genreIds"[^>]*>/g) ?? [];
    expect(boxes.map((box) => box.includes("checked"))).toEqual([true, false, true]);
  });

  it("sends every ticked genre when saving", async () => {
    // Node's FormData cannot read a form element, so the stand-in copies the entries it is given.
    vi.stubGlobal(
      "FormData",
      class extends FormData {
        constructor(entries: [string, string][]) {
          super();
          for (const [name, value] of entries) this.append(name, value);
        }
      },
    );
    const currentTarget: [string, string][] = [
      ["title", "SOF-TEST Song"],
      ["genreIds", "g2"],
      ["genreIds", "g3"],
    ];

    await renderForm().form.props.onSubmit?.({ preventDefault() {}, currentTarget } as never);

    expect(updateTrack).toHaveBeenCalledWith(expect.objectContaining({ trackId: "t1", genreIds: ["g2", "g3"] }));
  });
});

describe("TrackForm cover without a verified email", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows the verify text in place of the cover input, and keeps the other fields", () => {
    const html = renderForm({ canUpload: false }).html;
    expect(html).toContain("Verify your email to change the cover");
    expect(html).not.toMatch(/<input\b[^>]*name="cover"/);
    expect(html).toMatch(/<input\b[^>]*name="title"/);
  });

  it("keeps the cover input for a verified producer", () => {
    const html = renderForm({ canUpload: true }).html;
    expect(html).toMatch(/<input\b[^>]*name="cover"/);
    expect(html).not.toContain("Verify your email to change the cover");
  });

  it("still saves the other fields, and keeps the current cover, without a verified email", async () => {
    vi.stubGlobal(
      "FormData",
      class extends FormData {
        constructor(entries: [string, string][]) {
          super();
          for (const [name, value] of entries) this.append(name, value);
        }
      },
    );
    const currentTarget: [string, string][] = [
      ["title", "SOF-TEST Renamed"],
      ["genreIds", "g2"],
    ];

    await renderForm({ canUpload: false }).form.props.onSubmit?.({ preventDefault() {}, currentTarget } as never);

    expect(updateTrack).toHaveBeenLastCalledWith(expect.objectContaining({ trackId: "t1", title: "SOF-TEST Renamed", genreIds: ["g2"] }));
    expect(updateTrack).toHaveBeenLastCalledWith(expect.objectContaining({ coverPath: undefined }));
  });
});
