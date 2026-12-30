"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

// The server answers the same for every address and at the hourly limit, so the text promises no delivery.
export function ResendVerificationButton({ email }: { email: string }) {
  const [error, setError] = useState<string>();
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    setError(undefined);
    const { error } = await authClient.sendVerificationEmail({ email, callbackURL: "/verify-email" });
    setBusy(false);
    if (error) setError(error.message || "Could not send the link. Try again.");
    else setSent(true);
  }

  return (
    <div className="grid gap-3">
      <div>
        <Button type="button" onClick={send} disabled={busy}>
          {busy ? "Sending..." : "Send a new link"}
        </Button>
      </div>
      {sent && (
        <p role="status" className="text-sm">
          Check your inbox and spam folder. We send at most 3 links an hour.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
