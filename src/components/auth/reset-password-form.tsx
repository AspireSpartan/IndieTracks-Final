"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { authClient } from "@/lib/auth-client";
import { Field } from "./field";

const EXPIRED = "This link has expired or was already used.";

export function ResetPasswordForm({ token }: { token: string }) {
  const [error, setError] = useState<string>();
  const [expired, setExpired] = useState(false);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(undefined);
    const { error } = await authClient.resetPassword({ newPassword: String(form.get("newPassword")), token });
    setBusy(false);
    if (!error) setDone(true);
    else if (error.code === "INVALID_TOKEN") setExpired(true);
    else setError(error.message || "Could not change the password. Try again.");
  }

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>
          <h1 className="text-xl">Reset your password</h1>
        </CardTitle>
        {!done && !expired && <CardDescription>Choose a new password.</CardDescription>}
      </CardHeader>
      <CardContent>
        {done ? (
          <div className="grid gap-4">
            <p role="status" className="text-sm">
              Your password is changed, and you are logged out on every device.
            </p>
            {/* A plain link, so the login page loads fresh. */}
            <a href="/login" className="text-sm text-brand hover:underline">
              Log in
            </a>
          </div>
        ) : expired ? (
          <div className="grid gap-4">
            <p role="alert" className="text-sm text-red-400">
              {EXPIRED}
            </p>
            <Link href="/forgot-password" className="text-sm text-brand hover:underline">
              Get a new reset link
            </Link>
          </div>
        ) : (
          <form method="post" onSubmit={submit} className="grid gap-4">
            <Field
              label="New password"
              name="newPassword"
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
              {busy ? "Saving..." : "Change password"}
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
