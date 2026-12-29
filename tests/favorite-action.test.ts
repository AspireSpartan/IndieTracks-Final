import { beforeEach, describe, expect, it, vi } from "vitest";
import { setFavorite } from "@/actions/favorites";
import { Prisma } from "@/generated/prisma/client";
import { matches } from "./fake-where";

type Row = Record<string, unknown>;
type Where = { where: object };
type Create = { data: Row[]; skipDuplicates?: boolean };

const { db, requireViewer, revalidatePath, track, favorite } = vi.hoisted(() => ({
  db: { tracks: [] as Record<string, unknown>[], favorites: [] as Record<string, unknown>[] },
  requireViewer: vi.fn(),
  revalidatePath: vi.fn(),
  track: { findFirst: vi.fn() },
  favorite: { createMany: vi.fn(), deleteMany: vi.fn() },
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: { track, favorite } }));
vi.mock("@/lib/session", () => ({ requireViewer }));
vi.mock("next/cache", () => ({ revalidatePath }));

const active = { status: "ACTIVE", producerProfile: { status: "APPROVED" } };

beforeEach(() => {
  vi.resetAllMocks();
  requireViewer.mockResolvedValue({ id: "me" });
  db.favorites = [];
  db.tracks = [
    { id: "public", status: "PUBLISHED", producer: active },
    { id: "draft", status: "DRAFT", producer: active },
    { id: "removed", status: "REMOVED", producer: active },
    { id: "suspended", status: "PUBLISHED", producer: { ...active, status: "SUSPENDED" } },
    { id: "unapproved", status: "PUBLISHED", producer: { ...active, producerProfile: { status: "PENDING" } } },
    { id: "listener", status: "PUBLISHED", producer: { ...active, producerProfile: null } },
  ];
  track.findFirst.mockImplementation(async ({ where }: Where) => db.tracks.find((row) => matches(row, where)) ?? null);
  // The table's key is the user and the track together.
  favorite.createMany.mockImplementation(async ({ data, skipDuplicates }: Create) => {
    for (const row of data) {
      const saved = db.favorites.some((each) => each.userId === row.userId && each.trackId === row.trackId);
      if (saved && !skipDuplicates) throw new Error("Unique constraint failed");
      if (!saved) db.favorites.push({ ...row });
    }
  });
  favorite.deleteMany.mockImplementation(async ({ where }: Where) => {
    db.favorites = db.favorites.filter((row) => !matches(row, where));
  });
});

const refreshed = () => expect(revalidatePath).toHaveBeenCalledWith("/(listener)", "layout");
const notAvailable = { error: "This track is not available." };

describe("setFavorite", () => {
  it("stops before doing anything when nobody is signed in", async () => {
    requireViewer.mockRejectedValue(new Error("redirected"));

    await expect(setFavorite({ trackId: "public", favorite: true })).rejects.toThrow("redirected");
    expect(favorite.createMany).not.toHaveBeenCalled();
    expect(favorite.deleteMany).not.toHaveBeenCalled();
  });

  it("saves a public track for the viewer", async () => {
    expect(await setFavorite({ trackId: "public", favorite: true })).toEqual({});
    expect(db.favorites).toEqual([{ userId: "me", trackId: "public" }]);
    refreshed();
  });

  it.each(["draft", "removed", "suspended", "unapproved", "listener", "missing"])(
    "refuses a track that is not public (%s)",
    async (trackId) => {
      expect(await setFavorite({ trackId, favorite: true })).toEqual(notAvailable);
      expect(db.favorites).toEqual([]);
    },
  );

  it("succeeds when the track is added twice, keeping one row", async () => {
    expect(await setFavorite({ trackId: "public", favorite: true })).toEqual({});
    expect(await setFavorite({ trackId: "public", favorite: true })).toEqual({});
    expect(db.favorites).toHaveLength(1);
  });

  it("removes a track that is no longer public, and a second removal is fine", async () => {
    db.favorites = [{ userId: "me", trackId: "draft" }];

    expect(await setFavorite({ trackId: "draft", favorite: false })).toEqual({});
    expect(db.favorites).toEqual([]);
    expect(await setFavorite({ trackId: "draft", favorite: false })).toEqual({});
    refreshed();
  });

  it("touches the viewer's own row only, whatever the request says", async () => {
    db.favorites = [
      { userId: "other", trackId: "public" },
      { userId: "me", trackId: "public" },
    ];
    const forged = { trackId: "public", favorite: false, userId: "other" };

    await setFavorite(forged);
    expect(db.favorites).toEqual([{ userId: "other", trackId: "public" }]);

    await setFavorite({ ...forged, favorite: true });
    expect(db.favorites).toEqual([
      { userId: "other", trackId: "public" },
      { userId: "me", trackId: "public" },
    ]);
  });

  // A missing or odd track id would otherwise become "every row" in the delete.
  it.each([
    { favorite: false },
    { trackId: { not: "x" }, favorite: false },
    { trackId: "a b", favorite: true },
    { trackId: "public", favorite: "false" },
    null,
  ])("changes nothing for a hand-made request %j", async (request) => {
    db.favorites = [{ userId: "me", trackId: "public" }];

    expect(await setFavorite(request as never)).toEqual(notAvailable);
    expect(db.favorites).toEqual([{ userId: "me", trackId: "public" }]);
    expect(favorite.createMany).not.toHaveBeenCalled();
    expect(favorite.deleteMany).not.toHaveBeenCalled();
  });

  const failed = (code: string) => new Prisma.PrismaClientKnownRequestError("SOF-TEST", { code, clientVersion: "7" });

  it("says so when the track was deleted meanwhile", async () => {
    favorite.createMany.mockRejectedValue(failed("P2003"));
    expect(await setFavorite({ trackId: "public", favorite: true })).toEqual(notAvailable);
  });

  it("does not hide any other database error", async () => {
    favorite.createMany.mockRejectedValue(failed("P1001"));
    await expect(setFavorite({ trackId: "public", favorite: true })).rejects.toThrow("SOF-TEST");
  });
});
