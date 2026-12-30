import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveProfile, type ProfileInput } from "@/actions/profile";
import { VERIFY_FIRST } from "@/lib/permissions";

const { requireProducer, update, revalidatePath } = vi.hoisted(() => ({
  requireProducer: vi.fn(),
  update: vi.fn(),
  revalidatePath: vi.fn(),
}));
vi.mock("@/lib/session", () => ({ requireProducer }));
vi.mock("@/lib/db", () => ({ prisma: { producerProfile: { update } } }));
vi.mock("next/cache", () => ({ revalidatePath }));

const PRODUCER = {
  id: "me",
  role: "PRODUCER",
  status: "ACTIVE",
  emailVerified: true,
  producerProfile: { status: "APPROVED" },
};

const NO_LINKS = {
  facebookUrl: "",
  instagramUrl: "",
  tiktokUrl: "",
  youtubeUrl: "",
  soundcloudUrl: "",
  spotifyUrl: "",
  websiteUrl: "",
};
const input = (changes: Partial<ProfileInput> = {}): ProfileInput => ({
  bio: "",
  city: "",
  country: "",
  roles: ["DJ"],
  links: NO_LINKS,
  ...changes,
});

beforeEach(() => {
  requireProducer.mockReset().mockResolvedValue(PRODUCER);
  update.mockReset();
  revalidatePath.mockReset();
});

/** The save is refused with this message, and nothing is written or refreshed. */
async function refused(request: unknown, error: string) {
  expect(await saveProfile(request as ProfileInput)).toEqual({ error });
  expect(update).not.toHaveBeenCalled();
  expect(revalidatePath).not.toHaveBeenCalled();
}

const ROLES_ERROR = "Pick 1 to 3 roles.";
const PLACE_ERROR = "Enter both a city and a country, or leave both empty.";
const COUNTRY_ERROR = "Pick a country from the list.";

describe("saveProfile", () => {
  it("writes the checked values to the viewer's own profile and refreshes both areas", async () => {
    const result = await saveProfile(
      input({
        bio: "  I play records.  ",
        city: " Cebu City ",
        country: "PH",
        roles: ["DJ", "SOUND_ENGINEER", "SINGER"],
        links: { ...NO_LINKS, facebookUrl: " https://www.Facebook.com/sof ", websiteUrl: "https://sof-test.example" },
      }),
    );

    expect(result).toEqual({});
    expect(update).toHaveBeenCalledExactlyOnceWith({
      where: { userId: "me" },
      data: {
        bio: "I play records.",
        city: "Cebu City",
        country: "PH",
        roles: ["DJ", "SOUND_ENGINEER", "SINGER"],
        facebookUrl: "https://www.facebook.com/sof",
        instagramUrl: null,
        tiktokUrl: null,
        youtubeUrl: null,
        soundcloudUrl: null,
        spotifyUrl: null,
        websiteUrl: "https://sof-test.example/",
      },
    });
    expect(revalidatePath.mock.calls).toEqual([
      ["/studio", "layout"],
      ["/(listener)", "layout"],
    ]);
  });

  it("saves empty text as none", async () => {
    await saveProfile(input({ bio: "   ", city: " " }));
    expect(update.mock.calls[0][0].data).toMatchObject({ bio: null, city: null, country: null, facebookUrl: null });
  });

  it("never writes a field the form doesn't own", async () => {
    const extra = { status: "REJECTED", artistName: "SOF-TEST Other", picturePath: "cover/x", userId: "other" };
    await saveProfile({ ...input(), ...extra } as ProfileInput);

    const { where, data } = update.mock.calls[0][0];
    expect(where).toEqual({ userId: "me" });
    for (const field of Object.keys(extra)) expect(data).not.toHaveProperty(field);
  });

  it("refuses a producer whose email is not verified", async () => {
    requireProducer.mockResolvedValue({ ...PRODUCER, emailVerified: false });
    await refused(input(), VERIFY_FIRST);
  });

  it("writes nothing when the viewer is not an approved producer", async () => {
    requireProducer.mockRejectedValue(new Error("redirect"));
    await expect(saveProfile(input())).rejects.toThrow("redirect");
    expect(update).not.toHaveBeenCalled();
  });

  it.each([
    ["no role", []],
    ["four roles", ["DJ", "PRODUCER", "SINGER", "RAPPER"]],
    ["a repeated role", ["DJ", "DJ"]],
    ["an unknown role", ["ADMIN"]],
    ["no list", "DJ"],
  ])("refuses %s", async (_name, roles) => {
    await refused({ ...input(), roles }, ROLES_ERROR);
  });

  it("takes a bio and a city of the greatest length", async () => {
    expect(await saveProfile(input({ bio: "a".repeat(500), city: "a".repeat(80), country: "PH" }))).toEqual({});
  });

  it("refuses a long bio and a long city", async () => {
    await refused(input({ bio: "a".repeat(501) }), "Keep the bio to 500 characters or fewer.");
    await refused(input({ city: "a".repeat(81), country: "PH" }), "Keep the city to 80 characters or fewer.");
  });

  it("wants a city and a country together", async () => {
    await refused(input({ city: "Cebu City" }), PLACE_ERROR);
    await refused(input({ country: "PH" }), PLACE_ERROR);
    await refused(input({ city: "   ", country: "PH" }), PLACE_ERROR);
  });

  it.each(["ZZ", "ph", "Philippines"])("refuses the unknown country %s", async (country) => {
    await refused(input({ city: "Cebu City", country }), COUNTRY_ERROR);
  });

  it.each([
    ["facebookUrl", "Facebook"],
    ["instagramUrl", "Instagram"],
    ["tiktokUrl", "TikTok"],
    ["youtubeUrl", "YouTube"],
    ["soundcloudUrl", "SoundCloud"],
    ["spotifyUrl", "Spotify"],
    ["websiteUrl", "Website"],
  ])("names the platform of a bad %s", async (name, label) => {
    await refused(input({ links: { ...NO_LINKS, [name]: "javascript:alert(1)" } }), `Enter a full https address for ${label}.`);
  });

  it.each([
    ["typed", "a".repeat(200)],
    ["saved", "é".repeat(40)],
  ])("states the limit for a link that is too long as %s", async (_name, path) => {
    await refused(
      input({ links: { ...NO_LINKS, websiteUrl: `https://sof-test.example/${path}` } }),
      "The Website link is too long. The limit is 200 characters, and a special character counts as several.",
    );
  });

  it("answers a request with the wrong shape in plain words", async () => {
    await refused(null, "Check the form and try again.");
    await refused({ ...input(), bio: 5 }, "Keep the bio to 500 characters or fewer.");
    await refused({ ...input(), links: { facebookUrl: "" } }, "Check the links and try again.");
  });
});
