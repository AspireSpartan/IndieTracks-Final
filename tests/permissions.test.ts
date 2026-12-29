import { describe, expect, it } from "vitest";
import { canApplyAsProducer, canManage, canPublish, isAdmin, type Viewer } from "@/lib/permissions";

const viewer = (changes: Partial<Viewer> = {}): Viewer => ({
  id: "me",
  role: "LISTENER",
  status: "ACTIVE",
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
