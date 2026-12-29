import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PlaylistNameForm } from "@/components/library/playlist-name-form";

// Hook slots: error, saved, busy. Each call to the component reads them in this order.
const { setters, slots, createPlaylist, renamePlaylist, push } = vi.hoisted(() => ({
  setters: [] as Array<[number, unknown]>,
  slots: { next: 0 },
  createPlaylist: vi.fn(),
  renamePlaylist: vi.fn(),
  push: vi.fn(),
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      const index = slots.next++;
      return [initial, (value: unknown) => setters.push([index, value])];
    },
  };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/actions/playlists", () => ({ createPlaylist, renamePlaylist }));

const BUSY = 2;

beforeEach(() => {
  setters.length = 0;
  vi.clearAllMocks();
});

function busyValues() {
  return setters.filter(([index]) => index === BUSY).map(([, value]) => value);
}

/** Runs the component once with the mocked hooks and returns the form element it renders. */
function mount(playlist?: { id: string; name: string }) {
  slots.next = 0;
  const element = PlaylistNameForm({ playlist }) as { props: { onSubmit: (event: unknown) => Promise<void> } };
  return element;
}

async function submit(playlist?: { id: string; name: string }) {
  const form = mount(playlist);
  await form.props.onSubmit({ preventDefault: () => {}, currentTarget: undefined });
}

describe("playlist name form markup", () => {
  it("posts the form, so a submit before hydration does not put the name in the address", () => {
    const html = renderToStaticMarkup(createElement(PlaylistNameForm));
    expect(html).toMatch(/<form[^>]*method="post"/);
  });
});

describe("playlist name form while a new playlist opens", () => {
  it("stays busy after creating, because the page is still opening", async () => {
    createPlaylist.mockResolvedValue({ id: "p9" });
    await submit();
    expect(push).toHaveBeenCalledWith("/playlists/p9");
    expect(busyValues()).toEqual([true]);
  });

  it("is enabled again after a failed create", async () => {
    createPlaylist.mockResolvedValue({ error: "Name is too long." });
    await submit();
    expect(busyValues()).toEqual([true, false]);
  });
});

describe("playlist name form when renaming", () => {
  it("is enabled again after the name is saved", async () => {
    renamePlaylist.mockResolvedValue({});
    await submit({ id: "p1", name: "Old" });
    expect(busyValues()).toEqual([true, false]);
    expect(push).not.toHaveBeenCalled();
  });
});
