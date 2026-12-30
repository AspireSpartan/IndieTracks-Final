import { describe, expect, it } from "vitest";
import { ArtistRole } from "@/generated/prisma/enums";
import { COUNTRY_CODES, countryName, countryOptions } from "@/lib/countries";
import { LINKS, MAX_BIO, MAX_CITY, MAX_LINK, MAX_ROLES, parseLink, ROLES, type LinkName } from "@/lib/profile-rules";

describe("profile lists", () => {
  it("offers the eight roles, 1 to 3 of them", () => {
    expect(ROLES.map(({ label }) => label)).toEqual([
      "DJ", "Producer", "Singer", "Rapper", "Songwriter", "Band", "Instrumentalist", "Sound engineer",
    ]);
    expect(ROLES.map(({ value }) => value)).toEqual(Object.values(ArtistRole));
    expect([MAX_ROLES, MAX_BIO, MAX_CITY]).toEqual([3, 500, 80]);
  });

  it("names the links by their columns, in order", () => {
    expect(LINKS.map(({ name, label }) => [name, label])).toEqual([
      ["facebookUrl", "Facebook"],
      ["instagramUrl", "Instagram"],
      ["tiktokUrl", "TikTok"],
      ["youtubeUrl", "YouTube"],
      ["soundcloudUrl", "SoundCloud"],
      ["spotifyUrl", "Spotify"],
      ["websiteUrl", "Website"],
    ]);
  });

  it("has every country once, named and in name order", () => {
    expect(COUNTRY_CODES).toHaveLength(250);
    expect(new Set(COUNTRY_CODES).size).toBe(250);
    expect(COUNTRY_CODES).toContain("PH");
    expect(COUNTRY_CODES).toContain("XK");
    expect(countryName("PH")).toBe("Philippines");

    const options = countryOptions();
    expect(options).toHaveLength(250);
    expect(options.every(({ code, name }) => name !== code && name === countryName(code))).toBe(true);
    expect(options.map(({ name }) => name)).toEqual(
      options.map(({ name }) => name).sort((a, b) => a.localeCompare(b, "en")),
    );
  });
});

describe("parseLink", () => {
  it.each(["", "   "])("reads an empty field (%j) as none", (text) => {
    expect(parseLink("facebookUrl", text)).toBeNull();
    expect(parseLink("websiteUrl", text)).toBeNull();
  });

  it.each<[LinkName, string]>([
    ["facebookUrl", "https://facebook.com/sof"],
    ["facebookUrl", "https://www.facebook.com/sof"],
    ["facebookUrl", "https://m.facebook.com/sof"],
    ["instagramUrl", "https://instagram.com/sof"],
    ["instagramUrl", "https://www.instagram.com/sof"],
    ["tiktokUrl", "https://www.tiktok.com/@sof"],
    ["tiktokUrl", "https://m.tiktok.com/@sof"],
    ["youtubeUrl", "https://youtube.com/@sof"],
    ["youtubeUrl", "https://music.youtube.com/channel/sof"],
    ["soundcloudUrl", "https://m.soundcloud.com/sof"],
    ["soundcloudUrl", "https://on.soundcloud.com/abc"],
    ["spotifyUrl", "https://open.spotify.com/artist/abc?si=1"],
    ["websiteUrl", "https://sof-test.example/music"],
    ["websiteUrl", "https://facebook.com/sof"],
    ["facebookUrl", "  HTTPS://WWW.Facebook.com/a b  "],
  ])("keeps a %s address: %s", (name, text) => {
    expect(parseLink(name, text)).toBe(new URL(text).href);
  });

  it.each(LINKS.map(({ name }) => name))("refuses what is not a plain https address for %s", (name) => {
    const host = LINKS.find((link) => link.name === name)!.hosts?.[0] ?? "sof-test.example";
    for (const text of [
      `http://${host}/a`,
      `ftp://${host}/a`,
      "javascript:alert(1)",
      `javascript://${host}/%0Aalert(1)`,
      "data:text/html,x",
      `${host}/a`,
      `https://me@${host}/a`,
      `https://:secret@${host}/a`,
      `https://${host}:8443/a`,
    ]) {
      expect(parseLink(name, text), text).toBe("invalid");
    }
  });

  it.each<[LinkName, string]>([
    ["facebookUrl", "facebook.com"],
    ["instagramUrl", "instagram.com"],
    ["tiktokUrl", "tiktok.com"],
    ["youtubeUrl", "youtube.com"],
    ["soundcloudUrl", "soundcloud.com"],
    ["spotifyUrl", "open.spotify.com"],
  ])("takes only the platform's own site for %s", (name, host) => {
    for (const other of [`${host}.evil.example`, `evil${host}`, `evil.${host}`, "sof-test.example"]) {
      expect(parseLink(name, `https://${other}/a`), other).toBe("invalid");
    }
    expect(parseLink(name, `https://${host}@evil.example/a`)).toBe("invalid");
  });

  it("takes Spotify from open.spotify.com only", () => {
    expect(parseLink("spotifyUrl", "https://spotify.com/a")).toBe("invalid");
    expect(parseLink("spotifyUrl", "https://www.spotify.com/a")).toBe("invalid");
  });

  it.each(["https://localhost/a", "https://localhost./a", "https://intranet"])(
    "wants a website host with a dot: %s",
    (text) => expect(parseLink("websiteUrl", text)).toBe("invalid"),
  );

  it("takes at most 200 characters, as typed and as saved", () => {
    const start = "https://sof-test.example/";
    const longest = start + "a".repeat(200 - start.length);
    expect(MAX_LINK).toBe(200);
    expect(parseLink("websiteUrl", longest)).toBe(longest);
    expect(parseLink("websiteUrl", `${longest}a`)).toBe("too-long");
    // Short as typed, but each letter is stored as six characters: the next save would refuse it.
    expect(parseLink("websiteUrl", start + "é".repeat(40))).toBe("too-long");
  });
});
