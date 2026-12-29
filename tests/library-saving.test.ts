import { createElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { redirect } from "next/navigation";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LibraryProvider } from "@/components/library/library-provider";
import { PlaylistDialog } from "@/components/library/playlist-dialog";
import { PlaylistNameForm } from "@/components/library/playlist-name-form";
import { ActionButton } from "@/components/ui/action-button";

// No DOM here: components run once inside a real render with the hooks below mocked, then their handlers are called.
const { state, setFavorite, addToPlaylist, createPlaylist } = vi.hoisted(() => ({
  state: { slot: 0, values: [] as unknown[], set: [] as unknown[], pending: false, formPending: false, saving: Promise.resolve() as unknown },
  setFavorite: vi.fn(),
  addToPlaylist: vi.fn(),
  createPlaylist: vi.fn(),
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      const slot = state.slot++;
      return [state.values[slot] ?? (typeof initial === "function" ? (initial as () => unknown)() : initial), (value: unknown) => state.set.push(value)];
    },
    useOptimistic: (value: unknown) => [value, () => {}],
    useTransition: () => [state.pending, (work: () => Promise<void>) => void (state.saving = work())],
  };
});
vi.mock("react-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-dom")>()),
  useFormStatus: () => ({ pending: state.formPending }),
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/actions/favorites", () => ({ setFavorite }));
vi.mock("@/actions/playlists", () => ({ addToPlaylist, createPlaylist, renamePlaylist: vi.fn() }));

type Props = { children?: ReactNode; [key: string]: unknown };

/** Runs a component inside a real render and returns what it rendered. */
function run(component: () => ReactNode) {
  let tree: ReactNode;
  state.slot = 0;
  const html = renderToStaticMarkup(createElement(() => (tree = component())));
  return { html, tree };
}

function find(node: ReactNode, match: (element: ReactElement<Props>) => boolean): ReactElement<Props> | undefined {
  if (Array.isArray(node)) return node.map((child) => find(child, match)).find(Boolean);
  if (!node || typeof node !== "object" || !("props" in node)) return undefined;
  const element = node as ReactElement<Props>;
  return match(element) ? element : find(element.props.children, match);
}

/** What a server action rejects with in the browser when the server redirected, as for an expired session. */
function loginRedirect() {
  try {
    redirect("/login");
  } catch (error) {
    return error;
  }
}

const SAVE_FAILED = "Could not save. Try again.";
const track = { id: "t1", title: "Night Drive" };

beforeEach(() => {
  Object.assign(state, { slot: 0, values: [], set: [], pending: false, formPending: false, saving: Promise.resolve() });
  vi.clearAllMocks();
});

const heart = () => {
  const { tree } = run(() => LibraryProvider({ signedIn: false, favoriteIds: [], playlists: [] }));
  (tree as ReactElement<{ value: { toggleFavorite: (t: typeof track) => void } }>).props.value.toggleFavorite(track);
  return state.saving;
};

const dialogButton = () => {
  // Slots: openings, track.
  state.values = [undefined, track];
  const { tree, html } = run(() => PlaylistDialog({ playlists: [{ id: "p1", name: "Road Songs" }], ref: null }));
  const button = find(tree, (el) => el.type === "button" && el.props.children === "Road Songs")!;
  return { html, click: button.props.onClick as () => void };
};

const createForm = () => {
  const { tree } = run(() => PlaylistNameForm({}));
  const submit = (tree as ReactElement<{ onSubmit: (event: unknown) => Promise<void> }>).props.onSubmit;
  return submit({ preventDefault: () => {}, currentTarget: undefined });
};

describe("an expired session while saving", () => {
  const cases = [
    ["heart", setFavorite, () => heart()],
    ["add dialog", addToPlaylist, () => (dialogButton().click(), state.saving)],
    ["create form", createPlaylist, () => createForm()],
  ] as const;

  it.each(cases)("%s lets the redirect through without a message", async (_name, action, save) => {
    const error = loginRedirect();
    action.mockRejectedValue(error);
    await expect(save()).rejects.toBe(error);
    expect(state.set).not.toContain(SAVE_FAILED);
    expect(state.set).not.toContainEqual({ error: SAVE_FAILED });
  });

  it.each(cases)("%s still reports a real failure", async (_name, action, save) => {
    action.mockRejectedValue(new Error("offline"));
    await save();
    expect(state.set).toContain(SAVE_FAILED);
  });
});

describe("keyboard focus while saving", () => {
  it("the dialog's playlist button stays focusable and ignores a second choice", () => {
    state.pending = true;
    const { html, click } = dialogButton();
    expect(html).toMatch(/<button[^>]*aria-disabled="true"[^>]*>Road Songs/);
    expect(html).not.toMatch(/<button[^>]* disabled=""[^>]*>Road Songs/);
    click();
    expect(addToPlaylist).not.toHaveBeenCalled();
  });

  it("an action button stays focusable and cannot be sent twice", () => {
    state.formPending = true;
    const action = vi.fn();
    const { html, tree: form } = run(() => ActionButton({ action, values: {}, children: "Move" }));
    expect(html).toContain('aria-disabled="true"');
    expect(html).not.toContain(' disabled=""');

    // Submit is not exported: reach it through the form's children.
    const submit = find(form, (el) => typeof el.type === "function")!;
    const button = run(() => (submit.type as (props: Props) => ReactNode)(submit.props)).tree as ReactElement<{
      onClick: (event: unknown) => void;
    }>;
    const preventDefault = vi.fn();
    button.props.onClick({ preventDefault });
    expect(preventDefault).toHaveBeenCalled();
  });
});
