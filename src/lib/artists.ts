import "server-only";
import { cache } from "react";
import type { Prisma } from "@/generated/prisma/client";
import { pictureUrl } from "./cover-url";
import { prisma } from "./db";
import { countryName } from "./countries";
import { LINKS, ROLES } from "./profile-rules";

/** Whose artist page the public may see: approved producers with an active account. No viewer gets an exception. */
export const publicArtists = {
  status: "APPROVED",
  user: { status: "ACTIVE" },
} satisfies Prisma.ProducerProfileWhereInput;

/** The file of a public artist's picture, else null. */
export async function findArtistPicture(id: string): Promise<string | null> {
  const artist = await prisma.producerProfile.findFirst({
    where: { id, ...publicArtists },
    select: { picturePath: true },
  });
  return artist?.picturePath ?? null;
}

/** What an artist page shows. `producerId` is the producer's user id, for the track and album queries only. */
export const findArtist = cache(async (id: string) => {
  const artist = await prisma.producerProfile.findFirst({
    where: { id, ...publicArtists },
    select: {
      id: true,
      userId: true,
      artistName: true,
      bio: true,
      picturePath: true,
      city: true,
      country: true,
      roles: true,
      facebookUrl: true,
      instagramUrl: true,
      tiktokUrl: true,
      youtubeUrl: true,
      soundcloudUrl: true,
      spotifyUrl: true,
      websiteUrl: true,
    },
  });
  if (!artist) return null;

  // Both or neither: a city alone or a country alone is not shown as a location.
  const location = artist.city && artist.country ? `${artist.city}, ${countryName(artist.country)}` : null;
  const roles = ROLES.filter((role) => artist.roles.includes(role.value)).map((role) => role.label);
  const links = LINKS.flatMap(({ name, label }) => {
    const url = artist[name];
    return url ? [{ label, url }] : [];
  });

  return {
    id: artist.id,
    producerId: artist.userId,
    name: artist.artistName,
    bio: artist.bio,
    location,
    roles,
    links,
    pictureUrl: pictureUrl({ id: artist.id, picturePath: artist.picturePath }),
  };
});
