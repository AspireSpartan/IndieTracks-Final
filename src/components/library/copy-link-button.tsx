"use client";

import { Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

/** Copies the playlist's address. The result is read out in a status line. */
export function CopyLinkButton() {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setState("copied");
    } catch {
      setState("failed");
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" variant="secondary" size="sm" onClick={copy}>
        <Copy aria-hidden />
        Copy link
      </Button>
      <p role="status" className="text-sm text-brand">
        {state === "copied" && "Link copied."}
        {state === "failed" && "Copy the address from your browser instead."}
      </p>
    </div>
  );
}
