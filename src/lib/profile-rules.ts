// The lists and checks for an artist profile. No server code, so the form can use them too.
import type { ArtistRole } from "@/generated/prisma/enums";

export const ROLES: { value: ArtistRole; label: string }[] = [
  { value: "DJ", label: "DJ" },
  { value: "PRODUCER", label: "Producer" },
  { value: "SINGER", label: "Singer" },
  { value: "RAPPER", label: "Rapper" },
  { value: "SONGWRITER", label: "Songwriter" },
  { value: "BAND", label: "Band" },
  { value: "INSTRUMENTALIST", label: "Instrumentalist" },
  { value: "SOUND_ENGINEER", label: "Sound engineer" },
];

export const MAX_ROLES = 3;
export const MAX_BIO = 500;
export const MAX_CITY = 80;
export const MAX_LINK = 200;

/** A link's name is its column on the profile. */
export type LinkName =
  | "facebookUrl"
  | "instagramUrl"
  | "tiktokUrl"
  | "youtubeUrl"
  | "soundcloudUrl"
  | "spotifyUrl"
  | "websiteUrl";

/** A platform's site, bare or as its `www.` or mobile address. */
const site = (domain: string) => [domain, `www.${domain}`, `m.${domain}`];

/** `hosts` are matched exactly. None means any host: the producer's own website. */
export const LINKS: { name: LinkName; label: string; hosts: string[] | null }[] = [
  { name: "facebookUrl", label: "Facebook", hosts: site("facebook.com") },
  { name: "instagramUrl", label: "Instagram", hosts: site("instagram.com") },
  { name: "tiktokUrl", label: "TikTok", hosts: site("tiktok.com") },
  { name: "youtubeUrl", label: "YouTube", hosts: [...site("youtube.com"), "music.youtube.com"] },
  { name: "soundcloudUrl", label: "SoundCloud", hosts: [...site("soundcloud.com"), "on.soundcloud.com"] },
  { name: "spotifyUrl", label: "Spotify", hosts: ["open.spotify.com"] },
  { name: "websiteUrl", label: "Website", hosts: null },
];

/** The address to save, null for an empty field, or why it is refused. Only a plain https address is kept. */
export function parseLink(name: LinkName, text: string): string | null | "invalid" | "too-long" {
  const address = text.trim();
  if (!address) return null;
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return "invalid";
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return "invalid";
  // The saved form can be longer than the typed one, and it has to pass again on the next save.
  if (address.length > MAX_LINK || url.href.length > MAX_LINK) return "too-long";

  const { hosts } = LINKS.find((link) => link.name === name)!;
  const known = hosts ? hosts.includes(url.hostname) : /[^.]\.[^.]/.test(url.hostname);
  return known ? url.href : "invalid";
}
