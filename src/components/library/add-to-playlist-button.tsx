"use client";

import { ListPlus } from "lucide-react";
import Link from "next/link";
import type { TrackCardData } from "@/lib/tracks";
import { useLibrary } from "./library-provider";

const control =
  "flex size-8 shrink-0 items-center justify-center rounded-full bg-black/40 text-soft hover:bg-white/15 hover:text-white";

/** Opens the "Add to playlist" dialog for the track. Signed-out visitors go to login. */
export function AddToPlaylistButton({ track }: { track: Pick<TrackCardData, "id" | "title"> }) {
  const { signedIn, openAddDialog } = useLibrary();

  if (!signedIn) {
    return (
      <Link href="/login" aria-label={`Sign in to add ${track.title} to a playlist`} title="Sign in to add to a playlist" className={control}>
        <ListPlus aria-hidden className="size-4" />
      </Link>
    );
  }

  return (
    <button
      type="button"
      aria-label={`Add ${track.title} to a playlist`}
      title="Add to playlist"
      onClick={() => openAddDialog(track)}
      className={control}
    >
      <ListPlus aria-hidden className="size-4" />
    </button>
  );
}
