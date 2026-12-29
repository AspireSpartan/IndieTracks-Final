"use client";

import { unstable_rethrow } from "next/navigation";
import { createContext, useContext, useOptimistic, useRef, useState, useTransition } from "react";
import { setFavorite } from "@/actions/favorites";
import type { TrackCardData } from "@/lib/tracks";
import { PlaylistDialog, type PlaylistDialogHandle } from "./playlist-dialog";

type Track = Pick<TrackCardData, "id" | "title">;
type PlaylistChoice = { id: string; name: string };

type Library = {
  signedIn: boolean;
  isFavorite: (trackId: string) => boolean;
  toggleFavorite: (track: Track) => void;
  openAddDialog: (track: Track) => void;
};

const LibraryContext = createContext<Library | null>(null);

export function useLibrary() {
  const library = useContext(LibraryContext);
  if (!library) throw new Error("useLibrary must be used inside LibraryProvider");
  return library;
}

const SAVE_FAILED = "Could not save. Try again.";

/**
 * Shares the viewer's favorites and playlist names with every heart and "Add to playlist" button.
 * Signed-out visitors get no state and no dialog.
 */
export function LibraryProvider({
  signedIn,
  favoriteIds,
  playlists,
  children,
}: {
  signedIn: boolean;
  favoriteIds: string[];
  playlists: PlaylistChoice[];
  children?: React.ReactNode;
}) {
  const [optimisticIds, setOptimisticIds] = useOptimistic(
    favoriteIds,
    (ids: string[], change: { trackId: string; favorite: boolean }) =>
      change.favorite ? [...ids.filter((id) => id !== change.trackId), change.trackId] : ids.filter((id) => id !== change.trackId),
  );
  const [, startSaving] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const dialog = useRef<PlaylistDialogHandle>(null);

  function toggleFavorite(track: Track) {
    const favorite = !optimisticIds.includes(track.id);
    startSaving(async () => {
      setOptimisticIds({ trackId: track.id, favorite });
      try {
        const result = await setFavorite({ trackId: track.id, favorite });
        if (result.error) setMessage(result.error);
      } catch (error) {
        unstable_rethrow(error); // An expired session: Next is already on the way to /login.
        setMessage(SAVE_FAILED);
      }
    });
  }

  const library: Library = {
    signedIn,
    isFavorite: (trackId) => optimisticIds.includes(trackId),
    toggleFavorite,
    openAddDialog: (track) => dialog.current?.open(track),
  };

  return (
    <LibraryContext value={library}>
      {children}
      {message && (
        <div
          role="alert"
          className="fixed inset-x-4 bottom-28 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-lg bg-surface p-3 text-sm shadow-lg"
        >
          <p>{message}</p>
          <button type="button" onClick={() => setMessage(null)} className="shrink-0 rounded px-2 py-1 text-dim hover:text-white">
            Dismiss
          </button>
        </div>
      )}
      {signedIn && <PlaylistDialog ref={dialog} playlists={playlists} />}
    </LibraryContext>
  );
}
