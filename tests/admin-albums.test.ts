import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { moderateAlbum } from "@/actions/admin";
import AdminAlbumsPage from "@/app/admin/albums/page";
import { DashboardShell } from "@/components/shell/dashboard-shell";
import { matches } from "./fake-where";

type Row = Record<string, unknown>;

const { db, buttons, requireAdmin, revalidatePath, prisma } = vi.hoisted(() => ({
  db: { albums: [] as Record<string, unknown>[], audit: [] as Record<string, unknown>[] },
  buttons: [] as { action: unknown; values: Record<string, string>; danger?: boolean; children: string }[],
  requireAdmin: vi.fn(),
  revalidatePath: vi.fn(),
  prisma: {
    album: { findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn(), delete: vi.fn(), deleteMany: vi.fn() },
    // The track and item writes are here only so a test can see that none of them is ever called.
    track: { update: vi.fn(), updateMany: vi.fn(), delete: vi.fn(), deleteMany: vi.fn() },
    albumItem: { create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), delete: vi.fn(), deleteMany: vi.fn() },
    auditLog: { create: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma }));
vi.mock("@/lib/session", () => ({ requireAdmin }));
vi.mock("@/lib/storage", () => ({ deleteFile: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next/navigation", () => ({ usePathname: () => "/admin" }));
vi.mock("@/components/auth/logout-button", () => ({ LogoutButton: () => "LOGOUT" }));
vi.mock("@/components/ui/action-button", () => ({
  ActionButton: (props: (typeof buttons)[number]) => {
    buttons.push(props);
    return createElement("button", null, props.children);
  },
}));

const admin = { id: "admin-1", role: "ADMIN", status: "ACTIVE" };

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

const status = (id: string) => db.albums.find((album) => album.id === id)?.status;

const otherWrites = () =>
  [prisma.track, prisma.albumItem]
    .flatMap((table) => Object.values(table))
    .concat(prisma.album.updateMany, prisma.album.delete, prisma.album.deleteMany);

beforeEach(() => {
  vi.resetAllMocks();
  buttons.length = 0;
  requireAdmin.mockResolvedValue(admin);
  db.albums = [
    { id: "live", status: "PUBLISHED" },
    { id: "gone", status: "REMOVED" },
    { id: "work", status: "DRAFT" },
  ];
  db.audit = [];
  // Like Prisma's promises, a write does nothing until the transaction runs it.
  prisma.album.update.mockImplementation(({ where, data }: { where: Row; data: Row }) => () => {
    const found = db.albums.find((album) => matches(album, where));
    if (!found) throw new Error("No album found");
    Object.assign(found, data);
  });
  prisma.auditLog.create.mockImplementation(({ data }: { data: Row }) => () => void db.audit.push(data));
  // All or nothing, as in the database.
  prisma.$transaction.mockImplementation(async (writes: (() => void)[]) => {
    const before = structuredClone(db);
    try {
      for (const write of writes) write();
    } catch (error) {
      Object.assign(db, before);
      throw error;
    }
  });
});

describe("moderateAlbum", () => {
  it("lets no one but an admin read or write", async () => {
    requireAdmin.mockRejectedValue(new Error("NEXT_REDIRECT"));
    await expect(moderateAlbum(form({ albumId: "live", change: "remove" }))).rejects.toThrow("NEXT_REDIRECT");
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.album.update).not.toHaveBeenCalled();
    expect(prisma.album.findMany).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it.each([
    ["remove", "live", "REMOVED"],
    ["restore", "gone", "PUBLISHED"],
  ])("%s changes the album and records it in one transaction", async (change, albumId, after) => {
    await moderateAlbum(form({ albumId, change }));
    expect(status(albumId)).toBe(after);
    expect(db.audit).toEqual([{ actorId: "admin-1", action: `album.${change}`, targetType: "Album", targetId: albumId }]);
    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(prisma.$transaction.mock.calls[0][0]).toHaveLength(2);
    expect(revalidatePath).toHaveBeenCalledWith("/admin", "layout");
    for (const write of otherWrites()) expect(write).not.toHaveBeenCalled();
  });

  it.each([
    ["remove", "work"],
    ["remove", "gone"],
    ["restore", "work"],
    ["restore", "live"],
    ["remove", "nope"],
    ["restore", "nope"],
  ])("refuses to %s album %s and records nothing", async (change, albumId) => {
    const before = structuredClone(db);
    await expect(moderateAlbum(form({ albumId, change }))).rejects.toThrow("No album found");
    expect(db).toEqual(before);
    expect(revalidatePath).not.toHaveBeenCalled();
    for (const write of otherWrites()) expect(write).not.toHaveBeenCalled();
  });

  it.each<[string, Record<string, string>]>([
    ["an unknown change", { albumId: "live", change: "delete" }],
    ["a track change", { albumId: "live", change: "feature" }],
    ["no change", { albumId: "live" }],
    ["no id", { change: "remove" }],
    ["an empty id", { albumId: "", change: "remove" }],
    ["an overlong id", { albumId: "a".repeat(65), change: "remove" }],
  ])("throws on %s without touching the database", async (_, fields) => {
    await expect(moderateAlbum(form(fields))).rejects.toThrow();
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.album.update).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });
});

describe("AdminAlbumsPage", () => {
  const row = (id: string, title: string, albumStatus: string, tracks: number) => ({
    id,
    title,
    artist: "SOF-TEST Artist",
    status: albumStatus,
    _count: { items: tracks },
  });
  const render = async () => renderToStaticMarkup(await AdminAlbumsPage());

  it("reads nothing for a non-admin", async () => {
    requireAdmin.mockRejectedValue(new Error("NEXT_REDIRECT"));
    await expect(AdminAlbumsPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(prisma.album.findMany).not.toHaveBeenCalled();
  });

  it("lists the newest 100 albums with their artist, status and track count", async () => {
    prisma.album.findMany.mockResolvedValue([row("live", "SOF-TEST Night Set", "PUBLISHED", 7)]);
    const html = await render();
    expect(requireAdmin).toHaveBeenCalledOnce();
    expect(prisma.album.findMany).toHaveBeenCalledWith({
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { _count: { select: { items: true } } },
    });
    expect(html).toMatch(/<h1\b[^>]*>Albums<\/h1>/);
    for (const column of ["Title", "Artist", "Status", "Tracks", "Actions"]) expect(html).toContain(`>${column}</th>`);
    expect(html).toContain("SOF-TEST Night Set");
    expect(html).toContain("SOF-TEST Artist");
    expect(html).toContain("Published");
    expect(html).toContain(">7</td>");
  });

  it("offers Remove on a published album, Restore on a removed one and nothing on a draft", async () => {
    prisma.album.findMany.mockResolvedValue([
      row("live", "A", "PUBLISHED", 1),
      row("gone", "B", "REMOVED", 1),
      row("work", "C", "DRAFT", 1),
    ]);
    const html = await render();
    expect(buttons.map(({ action, values, danger, children }) => ({ action, values, danger: Boolean(danger), children }))).toEqual([
      { action: moderateAlbum, values: { albumId: "live", change: "remove" }, danger: true, children: "Remove" },
      { action: moderateAlbum, values: { albumId: "gone", change: "restore" }, danger: false, children: "Restore" },
    ]);
    const draftRow = html.split("<tr").find((part) => part.includes(">C</td>"));
    expect(draftRow).toBeDefined();
    expect(draftRow).not.toContain("<button");
  });

  it("says so when there are no albums", async () => {
    prisma.album.findMany.mockResolvedValue([]);
    expect(await render()).toContain("No albums yet.");
  });
});

describe("Admin menu", () => {
  it("lists Albums after Tracks, linking to /admin/albums", () => {
    const props = { area: "admin" as const, email: "admin@example.com", children: null };
    const html = renderToStaticMarkup(createElement(DashboardShell, props));
    const tracksAt = html.indexOf('href="/admin/tracks"');
    const albumsAt = html.indexOf('href="/admin/albums"');
    expect(tracksAt).toBeGreaterThan(-1);
    expect(albumsAt).toBeGreaterThan(tracksAt);
    expect(html.slice(albumsAt, html.indexOf("</a>", albumsAt))).toMatch(/Albums$/);
  });
});
