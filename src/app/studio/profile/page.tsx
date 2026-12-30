import type { Metadata } from "next";
import Link from "next/link";
import { removeProfilePicture } from "@/actions/profile-picture";
import { PictureForm } from "@/components/artists/picture-form";
import { ProfileForm, type ProfileValues } from "@/components/artists/profile-form";
import { Cover } from "@/components/tracks/cover";
import { ActionButton } from "@/components/ui/action-button";
import { countryName, countryOptions } from "@/lib/countries";
import { pictureUrl } from "@/lib/cover-url";
import { canUpload } from "@/lib/permissions";
import { LINKS, type LinkName, ROLES } from "@/lib/profile-rules";
import { requireProducer } from "@/lib/session";

export const metadata: Metadata = { title: "My profile" };

export default async function ProfilePage() {
  const viewer = await requireProducer();
  const profile = viewer.producerProfile!;
  const verified = canUpload(viewer);

  const values: ProfileValues = {
    bio: profile.bio,
    city: profile.city,
    country: profile.country,
    roles: profile.roles,
    links: Object.fromEntries(LINKS.map(({ name }) => [name, profile[name]])) as Record<LinkName, string | null>,
  };
  const roleNames = profile.roles.map((role) => ROLES.find((each) => each.value === role)?.label ?? role).join(", ");

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">My profile</h1>
      <p className="text-dim">
        <span className="wrap-anywhere text-white">{profile.artistName}</span>
        {" · "}
        <Link href={`/artists/${profile.id}`} className="underline-offset-4 hover:underline">
          View my public page
        </Link>
      </p>
      {!verified && <p className="text-dim">Verify your email to edit your profile.</p>}

      <section className="grid gap-4 rounded-lg bg-surface p-6">
        <h2 className="text-lg font-semibold text-white">Picture</h2>
        <div className="flex flex-wrap items-start gap-6">
          <Cover id={profile.id} src={pictureUrl(profile)} className="size-40 shrink-0 rounded" />
          <div className="grid max-w-sm gap-4">
            {verified && <PictureForm profileId={profile.id} hasPicture={profile.picturePath !== null} />}
            {profile.picturePath && (
              <div>
                <ActionButton action={removeProfilePicture} values={{}} danger confirm="Remove your picture? The generated artwork shows instead.">
                  Remove picture
                </ActionButton>
              </div>
            )}
          </div>
        </div>
        <p className="text-sm text-dim">Without a picture, your profile shows generated artwork.</p>
      </section>

      <section className="grid gap-4 rounded-lg bg-surface p-6">
        <h2 className="text-lg font-semibold text-white">Details</h2>
        {verified ? (
          <ProfileForm profile={values} countries={countryOptions()} />
        ) : (
          <dl className="grid max-w-xl gap-4">
            <div>
              <dt className="text-sm text-dim">Bio</dt>
              <dd className="wrap-anywhere whitespace-pre-line text-white">{profile.bio ?? "Not set"}</dd>
            </div>
            <div>
              <dt className="text-sm text-dim">City</dt>
              <dd className="wrap-anywhere text-white">{profile.city ?? "Not set"}</dd>
            </div>
            <div>
              <dt className="text-sm text-dim">Country</dt>
              <dd className="text-white">{profile.country ? countryName(profile.country) : "Not set"}</dd>
            </div>
            <div>
              <dt className="text-sm text-dim">Roles</dt>
              <dd className="text-white">{roleNames || "Not set"}</dd>
            </div>
            {LINKS.map(({ name, label }) => (
              <div key={name}>
                <dt className="text-sm text-dim">{label}</dt>
                <dd className="wrap-anywhere text-white">{profile[name] ?? "Not set"}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>
    </div>
  );
}
