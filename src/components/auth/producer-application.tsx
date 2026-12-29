"use client";

import { useState } from "react";
import { applyAsProducer } from "@/actions/producer";
import { Button } from "@/components/ui/button";
import { Field } from "./field";

export function ProducerApplication({ artistName }: { artistName?: string }) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    const result = await applyAsProducer({ artistName: String(form.get("artistName")) }).catch(() => ({
      error: "Could not send the application. Try again.",
    }));
    setError(result.error);
    setBusy(false);
  }

  return (
    <form method="post" onSubmit={submit} className="mt-6 grid max-w-sm gap-4">
      <Field label="Artist name" name="artistName" defaultValue={artistName} minLength={2} maxLength={60} required />
      {error && (
        <p role="alert" className="text-sm text-red-400">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy}>
        {busy ? "Sending..." : "Apply as a producer"}
      </Button>
    </form>
  );
}
