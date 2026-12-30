import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ProfilePage from "@/app/studio/profile/page";

const { requireProducer } = vi.hoisted(() => ({ requireProducer: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/session", () => ({ requireProducer }));
vi.mock("@/actions/profile", () => ({ saveProfile: vi.fn() }));
vi.mock("@/actions/profile-picture", () => ({ setProfilePicture: vi.fn(), removeProfilePicture: vi.fn() }));
vi.mock("@/actions/tracks", () => ({ startUpload: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), unstable_rethrow: vi.fn() }));

const profile = {
  id: "artist-1",
  artistName: "Ana Cruz",
  bio: "Makes warm house.",
  city: "Lisbon",
  country: "PT",
  roles: ["DJ", "PRODUCER"],
  picturePath: null as string | null,
  facebookUrl: "https://facebook.com/ana",
  instagramUrl: null,
  tiktokUrl: null,
  youtubeUrl: null,
  soundcloudUrl: null,
  spotifyUrl: null,
  websiteUrl: null,
  status: "APPROVED",
};

const viewer = (emailVerified: boolean, picturePath: string | null = null) => ({
  id: "me",
  role: "PRODUCER",
  status: "ACTIVE",
  emailVerified,
  producerProfile: { ...profile, picturePath },
});

async function render() {
  return renderToStaticMarkup(await ProfilePage());
}

beforeEach(() => {
  requireProducer.mockReset().mockResolvedValue(viewer(true));
});

describe("ProfilePage", () => {
  it("is refused for a listener or an admin by requireProducer", async () => {
    requireProducer.mockRejectedValue(new Error("NEXT_REDIRECT"));
    await expect(ProfilePage()).rejects.toThrow("NEXT_REDIRECT");
    expect(requireProducer).toHaveBeenCalledOnce();
  });

  it("fills the form with the saved values", async () => {
    const html = await render();
    expect(html).toContain("Makes warm house.");
    expect(html).toMatch(/<input[^>]*name="city"[^>]*value="Lisbon"/);
    expect(html).toMatch(/<option value="PT"[^>]*selected/);
    expect(html).toMatch(/checked=""[^>]*value="DJ"/);
    expect(html).toMatch(/checked=""[^>]*value="PRODUCER"/);
    expect(html).not.toMatch(/checked=""[^>]*value="SINGER"/);
    expect(html).toMatch(/name="facebookUrl"[^>]*value="https:\/\/facebook.com\/ana"/);
  });

  it("shows the title, the artist name and a link to the public page", async () => {
    const html = await render();
    expect(html.match(/<h1\b[^>]*>My profile<\/h1>/g)).toHaveLength(1);
    expect(html).toContain("Ana Cruz");
    expect(html).toContain('href="/artists/artist-1"');
    expect(html).toContain("View my public page");
  });

  it("gives a verified producer the save button and the picture upload", async () => {
    const html = await render();
    expect(html).toContain("Save profile");
    expect(html).toContain('type="file"');
    expect(html).not.toContain("Verify your email to edit your profile.");
  });

  it("shows an unverified producer the values, with no save button and no file input", async () => {
    requireProducer.mockResolvedValue(viewer(false));
    const html = await render();
    expect(html).not.toContain("Save profile");
    expect(html).not.toContain('type="file"');
    expect(html).toContain("Verify your email to edit your profile.");
    expect(html).toContain("Makes warm house.");
    expect(html).toContain("Lisbon");
    expect(html).toContain("Portugal");
  });

  // A bio or city with no spaces must break inside the page instead of widening it.
  it("lets a long unbroken bio and city wrap in the read-only view", async () => {
    const bio = "b".repeat(80);
    const city = "c".repeat(80);
    requireProducer.mockResolvedValue({ ...viewer(false), producerProfile: { ...profile, bio, city } });
    const html = await render();
    expect(html).toMatch(new RegExp(`<dd class="[^"]*wrap-anywhere[^"]*">${bio}</dd>`));
    expect(html).toMatch(new RegExp(`<dd class="[^"]*wrap-anywhere[^"]*">${city}</dd>`));
  });

  it("offers Remove picture only when there is a picture", async () => {
    expect(await render()).not.toContain("Remove picture");
    requireProducer.mockResolvedValue(viewer(true, "covers/artist-1/x.webp"));
    const html = await render();
    expect(html).toContain("Remove picture");
    expect(html).toContain("/api/artists/artist-1/picture");
  });
});
