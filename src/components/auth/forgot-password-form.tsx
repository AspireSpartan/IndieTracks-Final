"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { authClient } from "@/lib/auth-client";
import { Field } from "./field";

// The same text for every address, so the page never shows whether an account exists.
const SENT = "If that address has an account, a reset link is on its way. It works for 1 hour. We send at most 3 an hour, so check your spam folder too.";

export function ForgotPasswordForm() {
  const [error, setError] = useState<string>();
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(undefined);
    const { error } = await authClient.requestPasswordReset({
      email: String(form.get("email")),
      redirectTo: "/reset-password",
    });
    setBusy(false);
    if (error) setError(error.message || "Could not send the link. Try again.");
    else setSent(true);
  }

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>
          <h1 className="text-xl">Forgot your password?</h1>
        </CardTitle>
        <CardDescription>Enter the email address you signed up with.</CardDescription>
      </CardHeader>
      <CardContent>
        {sent ? (
          <p role="status" className="text-sm">
            {SENT}
          </p>
        ) : (
          <form method="post" onSubmit={submit} className="grid gap-4">
            <Field label="Email" name="email" type="email" autoComplete="email" required />
            {error && (
              <p role="alert" className="text-sm text-red-400">
                {error}
              </p>
            )}
            <Button type="submit" disabled={busy}>
              {busy ? "Sending..." : "Send reset link"}
            </Button>
          </form>
        )}
      </CardContent>
      <CardFooter className="justify-center gap-1 text-sm text-muted-foreground">
        Remembered it?
        <Link href="/login" className="text-brand hover:underline">
          Log in
        </Link>
      </CardFooter>
    </Card>
  );
}
