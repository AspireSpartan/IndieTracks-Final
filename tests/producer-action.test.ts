import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyAsProducer } from "@/actions/producer";

const { requireViewer, upsert } = vi.hoisted(() => ({ requireViewer: vi.fn(), upsert: vi.fn() }));
vi.mock("@/lib/session", () => ({ requireViewer }));
vi.mock("@/lib/db", () => ({ prisma: { producerProfile: { upsert } } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const viewer = (role: string, producerProfile: { status: string } | null = null) =>
  requireViewer.mockResolvedValue({ id: "me", role, status: "ACTIVE", producerProfile });

describe("applyAsProducer", () => {
  beforeEach(() => void upsert.mockReset());

  it.each([
    ["a first application", null],
    ["another try after a rejection", { status: "REJECTED" }],
  ])("refuses an admin and writes nothing on %s", async (_name, profile) => {
    viewer("ADMIN", profile);
    const result = await applyAsProducer({ artistName: "SOF-TEST Admin" });
    expect(result.error).toMatch(/admin/i);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("saves a listener's application", async () => {
    viewer("LISTENER");
    expect(await applyAsProducer({ artistName: "SOF-TEST Listener" })).toEqual({});
    expect(upsert).toHaveBeenCalledOnce();
  });

  // Public text is only set on the profile page, so an application can't set it unseen.
  it("does not save a bio sent with an application", async () => {
    viewer("LISTENER");
    const request = { artistName: "SOF-TEST Listener", bio: "SOF-TEST hidden text" };
    expect(await applyAsProducer(request)).toEqual({});
    expect(upsert.mock.calls[0][0].create).not.toHaveProperty("bio");
    expect(upsert.mock.calls[0][0].update).not.toHaveProperty("bio");
  });
});
