import { renderToStaticMarkup } from "react-dom/server";
import { createElement, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StudioLayout from "@/app/studio/layout";
import StudioPage from "@/app/studio/page";
import { ActionButton } from "@/components/ui/action-button";

const { requireViewer, findMany, emailDelivery } = vi.hoisted(() => ({ requireViewer: vi.fn(), findMany: vi.fn(), emailDelivery: vi.fn(() => "resend") }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/email", () => ({ emailDelivery }));
vi.mock("@/lib/auth-client", () => ({ authClient: { sendVerificationEmail: vi.fn() } }));
vi.mock("@/components/shell/dashboard-shell", () => ({
  DashboardShell: ({ children }: { children: ReactNode }) => createElement("main", null, children),
}));
vi.mock("@/lib/session", () => ({ requireViewer }));
vi.mock("@/lib/db", () => ({ prisma: { track: { findMany } } }));
vi.mock("@/components/auth/producer-application", () => ({ ProducerApplication: () => "APPLY-FORM" }));
vi.mock("@/actions/tracks", () => ({ changeMyTrack: vi.fn() }));

const track = { id: "t1", title: "SOF-TEST Song", status: "PUBLISHED", playCount: 0, createdAt: new Date(0), _count: { genres: 1 } };
const draft = { ...track, id: "d1", title: "SOF-TEST Draft", status: "DRAFT" };
const removed = { ...track, id: "r1", title: "SOF-TEST Removed", status: "REMOVED" };
const draftNoGenre = { ...draft, id: "d2", title: "SOF-TEST No Genre", _count: { genres: 0 } };

async function render(role: string, profileStatus: string | null = null, emailVerified = true) {
  const producerProfile = profileStatus && { status: profileStatus, artistName: "SOF-TEST Artist" };
  requireViewer.mockResolvedValue({ id: "me", role, status: "ACTIVE", emailVerified, producerProfile });
  return renderToStaticMarkup(await StudioPage());
}

const headings = (html: string) => html.match(/<h1\b/g)?.length;

describe("StudioPage", () => {
  beforeEach(() => void findMany.mockReset().mockResolvedValue([]));

  it.each([null, "PENDING", "REJECTED", "APPROVED"])("tells an admin with profile %s to use a separate account", async (status) => {
    const html = await render("ADMIN", status);
    expect(html).toContain("Admin accounts can&#x27;t publish");
    expect(html).toContain("use a separate account");
    expect(html).not.toContain("APPLY-FORM");
    expect(html).not.toContain("under review");
    expect(html).not.toContain("My tracks");
  });

  it("still lists an admin's own tracks under the message, with one page heading", async () => {
    findMany.mockResolvedValue([track]);
    const html = await render("ADMIN", "APPROVED");
    expect(html).toContain("use a separate account");
    expect(html.indexOf("SOF-TEST Song")).toBeGreaterThan(html.indexOf("use a separate account"));
    expect(headings(html)).toBe(1);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { producerId: "me" } }));
  });

  it("offers a listener the application form", async () => {
    const html = await render("LISTENER");
    expect(html).toContain("Become a producer");
    expect(html).toContain("APPLY-FORM");
  });

  it("tells a pending listener the application is under review", async () => {
    const html = await render("LISTENER", "PENDING");
    expect(html).toContain("Application under review");
    expect(html).not.toContain("APPLY-FORM");
  });

  it("shows an approved producer the track table and no message", async () => {
    findMany.mockResolvedValue([track]);
    const html = await render("PRODUCER", "APPROVED");
    expect(html).toContain("My tracks");
    expect(html).toContain("SOF-TEST Song");
    expect(html).not.toContain("separate account");
    expect(headings(html)).toBe(1);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { producerId: "me" } }));
  });
});

describe("StudioPage without a verified email", () => {
  beforeEach(() => void findMany.mockReset().mockResolvedValue([]));

  it("hides the upload link, also with no tracks", async () => {
    const html = await render("PRODUCER", "APPROVED", false);
    expect(html).not.toContain('href="/studio/upload"');
    expect(html).not.toContain("Upload a track");
    expect(html).toContain("You have no tracks yet.");
  });

  it("puts the verify text in place of a draft's Publish button, and keeps Edit and Delete", async () => {
    findMany.mockResolvedValue([draft]);
    const html = await render("PRODUCER", "APPROVED", false);
    expect(html).toContain("Verify your email to publish");
    expect(html).not.toContain(">Publish</button>");
    expect(html).toContain('href="/studio/tracks/d1"');
    expect(html).toContain(">Delete</button>");
  });

  it("keeps Move to draft on a published track", async () => {
    findMany.mockResolvedValue([track]);
    const html = await render("PRODUCER", "APPROVED", false);
    expect(html).toContain(">Move to draft</button>");
    expect(html).not.toContain("Verify your email to publish");
  });

  it("keeps the upload link and Publish once the email is verified", async () => {
    findMany.mockResolvedValue([draft]);
    const html = await render("PRODUCER", "APPROVED", true);
    expect(html).toContain('href="/studio/upload"');
    expect(html).toContain(">Publish</button>");
    expect(html).not.toContain("Verify your email to publish");
  });
});

describe("StudioPage track actions", () => {
  beforeEach(() => void findMany.mockReset().mockResolvedValue([]));

  it("offers an approved producer an upload link, also with no tracks", async () => {
    const html = await render("PRODUCER", "APPROVED");
    expect(html).toContain('href="/studio/upload"');
    expect(html).toContain("You have no tracks yet.");
  });

  it("gives a DRAFT row Edit, Publish and Delete", async () => {
    findMany.mockResolvedValue([draft]);
    const html = await render("PRODUCER", "APPROVED");
    expect(html).toContain('href="/studio/tracks/d1"');
    expect(html).toContain('aria-label="Edit SOF-TEST Draft"');
    expect(html).toContain(">Publish</button>");
    expect(html).toContain(">Delete</button>");
    expect(html).not.toContain("Move to draft");
  });

  it("gives a DRAFT with no genre Edit and Delete, a note in place of Publish", async () => {
    findMany.mockResolvedValue([draftNoGenre]);
    const html = await render("PRODUCER", "APPROVED");
    expect(html).toContain('href="/studio/tracks/d2"');
    expect(html).toContain("Add a genre to publish");
    expect(html).not.toContain(">Publish</button>");
    expect(html).toContain(">Delete</button>");
  });

  it("gives a PUBLISHED row Edit and Move to draft, and no publish or delete", async () => {
    findMany.mockResolvedValue([track]);
    const html = await render("PRODUCER", "APPROVED");
    expect(html).toContain('href="/studio/tracks/t1"');
    expect(html).toContain(">Move to draft</button>");
    expect(html).not.toContain(">Publish</button>");
    expect(html).not.toContain(">Delete</button>");
  });

  it("gives a REMOVED row no controls, only the note", async () => {
    findMany.mockResolvedValue([removed]);
    const html = await render("PRODUCER", "APPROVED");
    expect(html).toContain("Removed by an admin");
    expect(html).not.toContain("/studio/tracks/r1");
    expect(html).not.toContain("<button");
  });

  it("shows an admin the read-only table: no upload link and no controls", async () => {
    findMany.mockResolvedValue([track, draft]);
    const html = await render("ADMIN", "APPROVED");
    expect(html).toContain("SOF-TEST Song");
    expect(html).not.toContain("/studio/upload");
    expect(html).not.toContain("/studio/tracks/");
    expect(html).not.toContain("<button");
    expect(html).not.toContain("Actions");
  });
});

describe("StudioLayout verify notice", () => {
  const NOTICE = "Verify your email address";
  const layout = async (role: string, emailVerified: boolean) => {
    requireViewer.mockResolvedValue({ id: "me", email: "ana@example.com", role, status: "ACTIVE", emailVerified, producerProfile: null });
    return renderToStaticMarkup(await StudioLayout({ children: "STUDIO-CHILD" }));
  };

  beforeEach(() => emailDelivery.mockReturnValue("resend"));

  it("shows the notice to an unverified producer, above the page", async () => {
    const html = await layout("PRODUCER", false);
    expect(html).toContain(NOTICE);
    expect(html.indexOf(NOTICE)).toBeLessThan(html.indexOf("STUDIO-CHILD"));
  });

  it("shows the notice to an unverified listener", async () => {
    expect(await layout("LISTENER", false)).toContain(NOTICE);
  });

  it("does not show the notice to a verified producer", async () => {
    const html = await layout("PRODUCER", true);
    expect(html).not.toContain(NOTICE);
    expect(html).toContain("STUDIO-CHILD");
  });

  it("does not show the notice to an unverified admin, who is not asked to verify", async () => {
    const html = await layout("ADMIN", false);
    expect(html).not.toContain(NOTICE);
    expect(html).toContain("STUDIO-CHILD");
  });
});

describe("ActionButton confirm", () => {
  afterEach(() => vi.unstubAllGlobals());

  // ActionButton has no hooks, so its element tree can be read without rendering.
  const tree = (confirm?: string) =>
    ActionButton({ action: vi.fn(), values: { trackId: "d1", change: "delete" }, danger: true, confirm, children: "Delete" }) as ReactElement<{
      onSubmit?: (event: { preventDefault: () => void }) => void;
    }>;

  it("has no submit handler without a confirm text", () => {
    expect(tree().props.onSubmit).toBeUndefined();
  });

  it("stops the submit when the user answers no, and lets it through on yes", () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal("window", { confirm });
    const preventDefault = vi.fn();
    tree("Delete this draft? This can't be undone.").props.onSubmit?.({ preventDefault });
    expect(confirm).toHaveBeenCalledWith("Delete this draft? This can't be undone.");
    expect(preventDefault).toHaveBeenCalledOnce();

    confirm.mockReturnValue(true);
    const allowed = vi.fn();
    tree("Delete this draft? This can't be undone.").props.onSubmit?.({ preventDefault: allowed });
    expect(allowed).not.toHaveBeenCalled();
  });

  it("is disabled in the server HTML only when it has a confirm text", () => {
    const html = (confirm?: string) => renderToStaticMarkup(tree(confirm));
    // The attribute itself: the button's classes also contain "disabled:".
    expect(html("Delete this draft?")).toMatch(/<button\b[^>]* disabled=""/);
    expect(html()).not.toMatch(/<button\b[^>]* disabled=""/);
  });
});
