import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import StudioPage from "@/app/studio/page";

const { requireViewer, findMany } = vi.hoisted(() => ({ requireViewer: vi.fn(), findMany: vi.fn() }));
vi.mock("@/lib/session", () => ({ requireViewer }));
vi.mock("@/lib/db", () => ({ prisma: { track: { findMany } } }));
vi.mock("@/components/auth/producer-application", () => ({ ProducerApplication: () => "APPLY-FORM" }));

const track = { id: "t1", title: "SOF-TEST Song", status: "PUBLISHED", playCount: 0, createdAt: new Date(0) };

async function render(role: string, profileStatus: string | null = null) {
  const producerProfile = profileStatus && { status: profileStatus, artistName: "SOF-TEST Artist" };
  requireViewer.mockResolvedValue({ id: "me", role, status: "ACTIVE", producerProfile });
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
  });
});
