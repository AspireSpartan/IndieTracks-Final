import { describe, expect, it } from "vitest";
import { canApplyAsProducer, canManage, canPublish, canUpload, isAdmin, type Viewer } from "@/lib/permissions";

const viewer = (changes: Partial<Viewer> = {}): Viewer => ({
  id: "me",
  role: "LISTENER",
  status: "ACTIVE",
  emailVerified: true,
  producerProfile: null,
  ...changes,
});

describe("isAdmin", () => {
  it("accepts only active admins", () => {
    expect(isAdmin(viewer({ role: "ADMIN" }))).toBe(true);
    expect(isAdmin(viewer({ role: "ADMIN", status: "SUSPENDED" }))).toBe(false);
    expect(isAdmin(viewer({ role: "PRODUCER" }))).toBe(false);
    expect(isAdmin(null)).toBe(false);
  });
});

describe("canPublish", () => {
  it("needs an approved profile on an active producer account", () => {
    const approved = { status: "APPROVED" } as const;
    expect(canPublish(viewer({ role: "PRODUCER", producerProfile: approved }))).toBe(true);
    expect(canPublish(viewer({ role: "PRODUCER", producerProfile: { status: "PENDING" } }))).toBe(false);
    expect(canPublish(viewer({ role: "LISTENER", producerProfile: approved }))).toBe(false);
    expect(canPublish(viewer({ role: "PRODUCER", producerProfile: approved, status: "SUSPENDED" }))).toBe(false);
    expect(canPublish(viewer())).toBe(false);
  });

  it("refuses every admin, even one with an approved profile", () => {
    expect(canPublish(viewer({ role: "ADMIN", producerProfile: { status: "APPROVED" } }))).toBe(false);
  });
});

describe("canUpload", () => {
  const producer = (changes: Partial<Viewer> = {}) =>
    viewer({ role: "PRODUCER", producerProfile: { status: "APPROVED" }, ...changes });

  it("is canPublish plus a verified email", () => {
    expect(canUpload(producer())).toBe(true);
    expect(canUpload(producer({ emailVerified: false }))).toBe(false);
  });

  it("refuses whoever may not publish, verified or not", () => {
    expect(canUpload(producer({ producerProfile: { status: "PENDING" } }))).toBe(false);
    expect(canUpload(producer({ status: "SUSPENDED" }))).toBe(false);
    expect(canUpload(viewer())).toBe(false);
    expect(canUpload(viewer({ role: "ADMIN", producerProfile: { status: "APPROVED" } }))).toBe(false);
    expect(canUpload(null)).toBe(false);
  });
});

describe("canManage", () => {
  it("lets admins manage others, but never an admin account", () => {
    const admin = viewer({ role: "ADMIN" });
    expect(canManage(admin, { id: "other", role: "LISTENER" })).toBe(true);
    expect(canManage(admin, { id: "other", role: "ADMIN" })).toBe(false);
    expect(canManage(viewer(), { id: "other", role: "LISTENER" })).toBe(false);
  });
});

describe("canApplyAsProducer", () => {
  it("lets active accounts apply, but not admins", () => {
    expect(canApplyAsProducer(viewer())).toBe(true);
    expect(canApplyAsProducer(viewer({ role: "PRODUCER" }))).toBe(true);
    expect(canApplyAsProducer(viewer({ role: "ADMIN" }))).toBe(false);
    expect(canApplyAsProducer(viewer({ status: "SUSPENDED" }))).toBe(false);
    expect(canApplyAsProducer(null)).toBe(false);
  });
});
