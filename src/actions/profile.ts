"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { COUNTRY_CODES } from "@/lib/countries";
import { prisma } from "@/lib/db";
import { canUpload, VERIFY_FIRST } from "@/lib/permissions";
import { LINKS, MAX_BIO, MAX_CITY, MAX_LINK, MAX_ROLES, parseLink, ROLES, type LinkName } from "@/lib/profile-rules";
import { requireProducer } from "@/lib/session";

export type ProfileInput = {
  bio: string;
  city: string;
  country: string;
  roles: string[];
  links: Record<LinkName, string>;
};

const BAD_FORM = "Check the form and try again.";
const BAD_ROLES = `Pick 1 to ${MAX_ROLES} roles.`;
const BAD_BIO = `Keep the bio to ${MAX_BIO} characters or fewer.`;
const BAD_CITY = `Keep the city to ${MAX_CITY} characters or fewer.`;
const BAD_COUNTRY = "Pick a country from the list.";
const BAD_LINKS = "Check the links and try again.";

// Only the fields listed here are read, so a request can't set the status, the name or the picture.
const profile = z.object(
  {
    bio: z.string(BAD_BIO).trim().max(MAX_BIO, BAD_BIO),
    city: z.string(BAD_CITY).trim().max(MAX_CITY, BAD_CITY),
    country: z.string(BAD_COUNTRY).refine((code) => !code || COUNTRY_CODES.includes(code), BAD_COUNTRY),
    roles: z
      .array(z.enum(ROLES.map(({ value }) => value), BAD_ROLES), BAD_ROLES)
      .min(1, BAD_ROLES)
      .max(MAX_ROLES, BAD_ROLES)
      .refine((roles) => new Set(roles).size === roles.length, BAD_ROLES),
    links: z.record(z.enum(LINKS.map(({ name }) => name)), z.string(BAD_LINKS), BAD_LINKS),
  },
  BAD_FORM,
);

/** Saves the producer's own public profile. It is live at once. */
export async function saveProfile(input: ProfileInput): Promise<{ error?: string }> {
  const viewer = await requireProducer();
  if (!canUpload(viewer)) return { error: VERIFY_FIRST };
  const parsed = profile.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { bio, city, country, roles, links } = parsed.data;
  if (!city !== !country) return { error: "Enter both a city and a country, or leave both empty." };

  const urls = {} as Record<LinkName, string | null>;
  for (const { name, label } of LINKS) {
    const url = parseLink(name, links[name]);
    if (url === "invalid") return { error: `Enter a full https address for ${label}.` };
    if (url === "too-long") {
      return { error: `The ${label} link is too long. The limit is ${MAX_LINK} characters, and a special character counts as several.` };
    }
    urls[name] = url;
  }

  await prisma.producerProfile.update({
    where: { userId: viewer.id },
    data: { bio: bio || null, city: city || null, country: country || null, roles, ...urls },
  });
  revalidatePath("/studio", "layout");
  revalidatePath("/(listener)", "layout");
  return {};
}
