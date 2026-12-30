import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearProfile } from "@/actions/admin";
import ProducersPage from "@/app/admin/producers/page";
import { matches } from "./fake-where";

type Row = Record<string, unknown>;

const { db, log, buttons, requireAdmin, revalidatePath, deleteFile, prisma } = vi.hoisted(() => ({
  db: {
    users: [] as Record<string, unknown>[],
    profiles: [] as Record<string, unknown>[],
    audit: [] as Record<string, unknown>[],
  },
  log: [] as string[],
  buttons: [] as { action: unknown; values: Record<string, string>; danger?: boolean; confirm?: string; children: string }[],
  requireAdmin: vi.fn(),
  revalidatePath: vi.fn(),
  deleteFile: vi.fn(),
  prisma: {
    producerProfile: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn(), delete: vi.fn() },
    // The user, track and album writes are here only so a test can see that none of them is ever called.
    user: { findUniqueOrThrow: vi.fn(), update: vi.fn(), delete: vi.fn() },
    session: { deleteMany: vi.fn() },
    track: { update: vi.fn(), updateMany: vi.fn(), delete: vi.fn(), deleteMany: vi.fn() },
    album: { update: vi.fn(), updateMany: vi.fn(), delete: vi.fn(), deleteMany: vi.fn() },
    auditLog: { create: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma }));
vi.mock("@/lib/session", () => ({ requireAdmin }));
vi.mock("@/lib/storage", () => ({ deleteFile }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/components/ui/action-button", () => ({
  ActionButton: (props: (typeof buttons)[number]) => {
    buttons.push(props);
    return createElement("button", null, props.children);
  },
}));

const admin = { id: "admin-1", role: "ADMIN", status: "ACTIVE" };

const links = ["facebookUrl", "instagramUrl", "tiktokUrl", "youtubeUrl", "soundcloudUrl", "spotifyUrl", "websiteUrl"];

const emptyProfile = {
  bio: null,
  city: null,
  country: null,
  picturePath: null,
  roles: [],
  ...Object.fromEntries(links.map((name) => [name, null])),
};

const filledProfile = {
  bio: "SOF-TEST bio",
  city: "Cebu City",
  country: "PH",
  picturePath: "covers/producer-1/profile-1.jpg",
  roles: ["DJ", "SINGER"],
  ...Object.fromEntries(links.map((name) => [name, `https://example.com/${name}`])),
};

const decidedAt = new Date("2026-01-02T00:00:00Z");

const profile = (userId: string, fields: Row = {}): Row => ({
  id: `profile-of-${userId}`,
  userId,
  artistName: "SOF-TEST Artist",
  status: "APPROVED",
  decidedAt,
  createdAt: decidedAt,
  updatedAt: decidedAt,
  ...filledProfile,
  ...fields,
});

const person = (id: string, role = "PRODUCER", status = "ACTIVE") => ({ id, role, status, email: `${id}@example.com` });

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

const saved = (userId: string) => db.profiles.find((row) => row.userId === userId)!;

const otherWrites = () => [
  prisma.user.update,
  prisma.user.delete,
  prisma.session.deleteMany,
  prisma.producerProfile.delete,
  ...Object.values(prisma.track),
  ...Object.values(prisma.album),
];

const find = (where: Row) => {
  const found = db.profiles.find((row) => matches(row, where));
  if (!found) throw new Error("No profile found");
  return found;
};

beforeEach(() => {
  vi.resetAllMocks();
  buttons.length = 0;
  log.length = 0;
  requireAdmin.mockResolvedValue(admin);
  db.users = [person("producer-1"), person("admin-1", "ADMIN"), person("admin-2", "ADMIN"), person("listener-1", "LISTENER")];
  db.profiles = [profile("producer-1"), profile("admin-1"), profile("admin-2")];
  db.audit = [];
  prisma.user.findUniqueOrThrow.mockImplementation(async ({ where }: { where: Row }) => {
    const found = db.users.find((user) => matches(user, where));
    if (!found) throw new Error("No user found");
    return { ...found };
  });
  prisma.producerProfile.findUnique.mockImplementation(async ({ where }: { where: Row }) => ({ ...find(where) }));
  prisma.producerProfile.update.mockImplementation(async ({ where, data }: { where: Row; data: Row }) => {
    log.push("write");
    Object.assign(find(where), data);
  });
  prisma.auditLog.create.mockImplementation(async ({ data }: { data: Row }) => {
    log.push("audit");
    db.audit.push(data);
  });
  // Like a real transaction, a callback that throws leaves no change behind.
  prisma.$transaction.mockImplementation(async (run: (tx: typeof prisma) => unknown) => {
    const before = structuredClone(db);
    log.push("begin");
    try {
      const result = await run(prisma);
      log.push("commit");
      return result;
    } catch (error) {
      Object.assign(db, before);
      throw error;
    }
  });
  deleteFile.mockImplementation(async () => void log.push("delete file"));
});

describe("clearProfile", () => {
  const clear = (userId = "producer-1") => clearProfile(form({ userId }));

  const expectNothingChanged = (before: typeof db) => {
    expect(db).toEqual(before);
    expect(deleteFile).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
    for (const write of otherWrites()) expect(write).not.toHaveBeenCalled();
  };

  it("lets no one but an admin read or write", async () => {
    requireAdmin.mockRejectedValue(new Error("NEXT_REDIRECT"));
    const before = structuredClone(db);
    await expect(clear()).rejects.toThrow("NEXT_REDIRECT");
    expect(prisma.user.findUniqueOrThrow).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.producerProfile.update).not.toHaveBeenCalled();
    expectNothingChanged(before);
  });

  it.each([
    ["their own", "admin-1"],
    ["another admin's", "admin-2"],
  ])("refuses %s profile and writes nothing", async (_, userId) => {
    const before = structuredClone(db);
    await expect(clear(userId)).rejects.toThrow("Admin accounts can't be changed here.");
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expectNothingChanged(before);
  });

  it.each([
    ["a user with no profile", "listener-1"],
    ["an unknown user", "nobody"],
  ])("throws for %s and writes nothing", async (_, userId) => {
    const before = structuredClone(db);
    await expect(clear(userId)).rejects.toThrow(/No (profile|user) found/);
    expectNothingChanged(before);
  });

  it.each<[string, Record<string, string>]>([
    ["no id", {}],
    ["an empty id", { userId: "" }],
    ["an overlong id", { userId: "a".repeat(65) }],
  ])("throws on %s without touching the database", async (_, fields) => {
    const before = structuredClone(db);
    await expect(clearProfile(form(fields))).rejects.toThrow();
    expect(prisma.user.findUniqueOrThrow).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expectNothingChanged(before);
  });

  it.each(["PENDING", "APPROVED", "REJECTED"])("empties a %s profile and leaves the rest alone", async (status) => {
    db.profiles = [profile("producer-1", { status })];
    const before = structuredClone(db);
    await clear();
    // The whole row, so the name, the status and the decision date are seen to be unwritten.
    expect(saved("producer-1")).toEqual({ ...before.profiles[0], ...emptyProfile, updatedAt: expect.any(Date) });
    expect(db.users).toEqual(before.users);
    for (const write of otherWrites()) expect(write).not.toHaveBeenCalled();
  });

  it("records one audit row, in the same transaction as the change", async () => {
    await clear();
    expect(db.audit).toEqual([{ actorId: "admin-1", action: "profile.clear", targetType: "User", targetId: "producer-1" }]);
    expect(prisma.$transaction).toHaveBeenCalledOnce();
    // The first write locks the profile, so the picture path read after it is the one cleared.
    expect(log).toEqual(["begin", "write", "write", "audit", "commit", "delete file"]);
    expect(prisma.producerProfile.update.mock.invocationCallOrder[0]).toBeLessThan(
      prisma.producerProfile.findUnique.mock.invocationCallOrder[0],
    );
  });

  it("deletes the picture it cleared and refreshes the pages", async () => {
    await clear();
    expect(deleteFile.mock.calls).toEqual([["covers/producer-1/profile-1.jpg"]]);
    expect(revalidatePath.mock.calls).toEqual([
      ["/admin", "layout"],
      ["/studio", "layout"],
      ["/(listener)", "layout"],
    ]);
  });

  it("deletes no file when there is no picture", async () => {
    db.profiles = [profile("producer-1", { picturePath: null })];
    await clear();
    expect(saved("producer-1").bio).toBeNull();
    expect(deleteFile).not.toHaveBeenCalled();
  });

  it("changes nothing and keeps the file if the audit write fails", async () => {
    prisma.auditLog.create.mockRejectedValue(new Error("audit is down"));
    const before = structuredClone(db);
    await expect(clear()).rejects.toThrow("audit is down");
    expectNothingChanged(before);
  });
});

describe("ProducersPage", () => {
  const row = (fields: Row = {}, user: Row = person("producer-1")) => ({
    ...profile(user.id as string, { ...emptyProfile, ...fields }),
    user,
  });
  const render = async (rows: Row[]) => {
    prisma.producerProfile.findMany.mockResolvedValue(rows);
    return renderToStaticMarkup(await ProducersPage());
  };
  const clearButtons = () => buttons.filter((button) => button.children === "Clear profile");

  it("reads nothing for a non-admin", async () => {
    requireAdmin.mockRejectedValue(new Error("NEXT_REDIRECT"));
    await expect(ProducersPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(prisma.producerProfile.findMany).not.toHaveBeenCalled();
  });

  it("offers Clear profile as a dangerous action that asks first", async () => {
    await render([row(filledProfile)]);
    expect(clearButtons()).toHaveLength(1);
    const [button] = clearButtons();
    expect(button.action).toBe(clearProfile);
    expect(button.values).toEqual({ userId: "producer-1" });
    expect(button.danger).toBe(true);
    expect(button.confirm).toBe(
      "Clear this profile? It removes the picture, bio, location, roles and links. Tracks stay up.",
    );
  });

  it.each<[string, unknown]>(
    Object.entries(filledProfile as Row).map(([name, value]) => [name, value]),
  )("offers it when only %s is filled in", async (name, value) => {
    await render([row({ [name]: value })]);
    expect(clearButtons()).toHaveLength(1);
  });

  it("does not offer it for an empty profile", async () => {
    await render([row()]);
    expect(clearButtons()).toHaveLength(0);
  });

  it.each([
    ["their own", person("admin-1", "ADMIN")],
    ["another admin's", person("admin-2", "ADMIN")],
  ])("does not offer it on %s profile", async (_, user) => {
    await render([row(filledProfile, user)]);
    expect(buttons).toHaveLength(0);
  });

  it("links the artist name to the public page", async () => {
    const html = await render([row()]);
    expect(html).toMatch(/<a\b[^>]*href="\/artists\/profile-of-producer-1"[^>]*>SOF-TEST Artist<\/a>/);
  });

  it.each([
    ["a pending profile", "PENDING", "ACTIVE"],
    ["a rejected profile", "REJECTED", "ACTIVE"],
    ["a suspended account", "APPROVED", "SUSPENDED"],
  ])("shows the name as plain text for %s", async (_, status, accountStatus) => {
    const html = await render([row({ status }, person("producer-1", "PRODUCER", accountStatus))]);
    expect(html).toContain("SOF-TEST Artist");
    expect(html).not.toContain("/artists/");
  });
});
