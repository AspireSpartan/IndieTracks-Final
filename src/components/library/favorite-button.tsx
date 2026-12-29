"use client";

import { Heart } from "lucide-react";
import Link from "next/link";
import type { TrackCardData } from "@/lib/tracks";
import { cn } from "@/lib/utils";
import { useLibrary } from "./library-provider";

const control =
  "flex size-8 shrink-0 items-center justify-center rounded-full bg-black/40 text-soft hover:bg-white/15 hover:text-white";

/** Saves the track to the viewer's favorites, or takes it out. Signed-out visitors go to login. */
export function FavoriteButton({ track }: { track: Pick<TrackCardData, "id" | "title"> }) {
  const { signedIn, isFavorite, toggleFavorite } = useLibrary();

  if (!signedIn) {
    return (
      <Link href="/login" aria-label={`Sign in to favorite ${track.title}`} title="Sign in to favorite" className={control}>
        <Heart aria-hidden className="size-4" />
      </Link>
    );
  }

  const saved = isFavorite(track.id);
  return (
    <button
      type="button"
      aria-pressed={saved}
      aria-label={`Favorite ${track.title}`}
      onClick={() => toggleFavorite(track)}
      className={cn(control, saved && "text-brand hover:text-brand-light")}
    >
      <Heart aria-hidden className={cn("size-4", saved && "fill-current")} />
    </button>
  );
}
