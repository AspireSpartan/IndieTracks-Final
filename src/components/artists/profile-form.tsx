"use client";

import { unstable_rethrow } from "next/navigation";
import { useId, useState } from "react";
import { saveProfile, type ProfileInput } from "@/actions/profile";
import { Field } from "@/components/auth/field";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { LINKS, MAX_BIO, MAX_CITY, MAX_ROLES, ROLES, type LinkName } from "@/lib/profile-rules";

const SAVE_FAILED = "Could not save. Try again.";

// The same look as the other inputs (see ui/input.tsx); a textarea and a select need their own height.
const control =
  "border-input w-full rounded-md border bg-transparent px-3 py-1 text-base shadow-xs outline-none transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] md:text-sm";

/** The profile's current values, as the form starts with them. */
export type ProfileValues = {
  bio: string | null;
  city: string | null;
  country: string | null;
  roles: string[];
  links: Record<LinkName, string | null>;
};

/** Edits the producer's public profile. Saved values stay in the fields after a refused save. */
export function ProfileForm({ profile, countries }: { profile: ProfileValues; countries: { code: string; name: string }[] }) {
  const countryId = useId();
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? "");
    const input: ProfileInput = {
      bio: text("bio"),
      city: text("city"),
      country: text("country"),
      roles: data.getAll("roles").map(String),
      links: Object.fromEntries(LINKS.map(({ name }) => [name, text(name)])) as Record<LinkName, string>,
    };
    setBusy(true);
    setError(undefined);
    setSaved(undefined);
    try {
      const result = await saveProfile(input);
      if (result.error) setError(result.error);
      else setSaved("Profile saved.");
    } catch (caught) {
      unstable_rethrow(caught); // An expired session: Next is already on the way to /login.
      setError(SAVE_FAILED);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form method="post" onSubmit={submit} className="grid max-w-xl gap-6">
      <fieldset className="grid gap-3">
        <legend className="mb-1 text-sm font-medium">Roles</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {ROLES.map((role) => (
            <label key={role.value} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="roles"
                value={role.value}
                defaultChecked={profile.roles.includes(role.value)}
                className="size-4 accent-pink"
              />
              {role.label}
            </label>
          ))}
        </div>
        <p className="text-xs text-dim">{`Choose 1 to ${MAX_ROLES}.`}</p>
      </fieldset>

      <div className="grid gap-2">
        <Label htmlFor="bio">Bio (optional)</Label>
        <textarea id="bio" name="bio" maxLength={MAX_BIO} defaultValue={profile.bio ?? ""} rows={5} className={`${control} py-2`} />
        <p className="text-xs text-dim">{`Up to ${MAX_BIO} characters.`}</p>
      </div>

      <Field label="City (optional)" name="city" maxLength={MAX_CITY} defaultValue={profile.city ?? ""} hint="Enter a city and a country together." />

      <div className="grid gap-2">
        <Label htmlFor={countryId}>Country (optional)</Label>
        <select id={countryId} name="country" defaultValue={profile.country ?? ""} className={`${control} h-9`}>
          <option value="" className="bg-surface text-white">
            Choose a country
          </option>
          {countries.map((country) => (
            <option key={country.code} value={country.code} className="bg-surface text-white">
              {country.name}
            </option>
          ))}
        </select>
      </div>

      <fieldset className="grid gap-4">
        <legend className="mb-1 text-sm font-medium">Links</legend>
        {LINKS.map((link) => (
          <Field
            key={link.name}
            type="url"
            label={link.label}
            name={link.name}
            defaultValue={profile.links[link.name] ?? ""}
            hint="Paste the full address, starting with https://"
          />
        ))}
      </fieldset>

      {error && (
        <p role="alert" className="text-sm text-red-400">
          {error}
        </p>
      )}
      {saved && (
        <p role="status" className="text-sm text-brand">
          {saved}
        </p>
      )}
      <div>
        <Button type="submit" disabled={busy}>
          {busy ? "Saving..." : "Save profile"}
        </Button>
      </div>
    </form>
  );
}
