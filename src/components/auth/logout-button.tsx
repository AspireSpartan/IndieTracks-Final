"use client";

import { LogOut } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";

export function LogoutButton({ className }: { className?: string }) {
  return (
    <button
      type="button"
      onClick={async () => {
        await authClient.signOut();
        // A full page load drops everything cached for the signed-in user.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign("/");
      }}
      className={cn("flex items-center justify-center gap-2 font-semibold", className)}
    >
      <LogOut aria-hidden className="size-4" />
      Log out
    </button>
  );
}
