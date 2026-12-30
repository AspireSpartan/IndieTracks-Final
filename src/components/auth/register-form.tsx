"use client";

import { AudioLines, Headphones } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { applyAsProducer } from "@/actions/producer";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { authClient } from "@/lib/auth-client";
import { Field } from "./field";

const TIERS = [
  { value: "LISTENER", title: "Listener", text: "Stream music as a fan", icon: Headphones },
  { value: "PRODUCER", title: "Producer", text: "Share your own tracks", icon: AudioLines },
] as const;

export function RegisterForm() {
  const [tier, setTier] = useState<(typeof TIERS)[number]["value"]>("LISTENER");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(undefined);
    // Every account starts as a listener. Producers then get an application for an admin to approve.
    const { error } = await authClient.signUp.email({
      name: String(form.get("name")),
      email: String(form.get("email")),
      password: String(form.get("password")),
      callbackURL: "/verify-email",
    });
    if (error) {
      setError(error.message || "Could not create the account. Try again.");
      setBusy(false);
      return;
    }
    if (tier === "PRODUCER") {
      // If this fails the account still exists, and /studio offers the application again.
      await applyAsProducer({ artistName: String(form.get("artistName")) }).catch(() => undefined);
    }
    window.location.assign(tier === "PRODUCER" ? "/studio" : "/home");
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>
          <h1 className="text-xl">Create an account</h1>
        </CardTitle>
        <CardDescription>Choose how you want to use IndieTracks.</CardDescription>
      </CardHeader>
      <CardContent>
        <form method="post" onSubmit={submit} className="grid gap-4">
          <fieldset className="grid grid-cols-2 gap-3">
            <legend className="sr-only">Account type</legend>
            {TIERS.map(({ value, title, text, icon: Icon }) => (
              <label
                key={value}
                className="cursor-pointer rounded-lg border p-4 has-checked:border-brand has-checked:bg-brand/10 has-focus-visible:ring-2 has-focus-visible:ring-brand"
              >
                <input
                  type="radio"
                  name="tier"
                  value={value}
                  checked={tier === value}
                  onChange={() => setTier(value)}
                  className="sr-only"
                />
                <Icon aria-hidden className="mb-2 size-5 text-brand" />
                <span className="block font-semibold">{title}</span>
                <span className="text-xs text-muted-foreground">{text}</span>
              </label>
            ))}
          </fieldset>
          <Field label="Name" name="name" autoComplete="name" maxLength={60} required />
          {tier === "PRODUCER" && (
            <Field
              label="Artist name"
              name="artistName"
              minLength={2}
              maxLength={60}
              hint="An admin reviews producer accounts before they can publish."
              required
            />
          )}
          <Field label="Email" name="email" type="email" autoComplete="email" required />
          <Field
            label="Password"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={10}
            hint="At least 10 characters."
            required
          />
          {error && (
            <p role="alert" className="text-sm text-red-400">
              {error}
            </p>
          )}
          <Button type="submit" disabled={busy}>
            {busy ? "Creating account..." : "Create account"}
          </Button>
        </form>
      </CardContent>
      <CardFooter className="justify-center gap-1 text-sm text-muted-foreground">
        Already have an account?
        <Link href="/login" className="text-brand hover:underline">
          Log in
        </Link>
      </CardFooter>
    </Card>
  );
}
