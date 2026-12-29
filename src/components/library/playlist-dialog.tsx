"use client";

import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import type { Ref } from "react";
import { useId, useImperativeHandle, useRef, useState, useTransition } from "react";
import { addToPlaylist } from "@/actions/playlists";
import type { TrackCardData } from "@/lib/tracks";
import { createOpenings } from "./dialog-openings";

type Track = Pick<TrackCardData, "id" | "title">;
type PlaylistChoice = { id: string; name: string };

export type PlaylistDialogHandle = { open: (track: Track) => void };

const SAVE_FAILED = "Could not save. Try again.";

/** The "Add to playlist" dialog. The provider opens it through the ref handle. */
export function PlaylistDialog({ playlists, ref }: { playlists: PlaylistChoice[]; ref: Ref<PlaylistDialogHandle> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [openings] = useState(createOpenings);
  const openingId = useRef(0);
  const [track, setTrack] = useState<Track | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startSaving] = useTransition();
  const headingId = useId();

  useImperativeHandle(
    ref,
    () => ({
      open(next: Track) {
        openingId.current = openings.begin();
        setTrack(next);
        setStatus(null);
        setError(null);
        if (dialog.current && !dialog.current.open) dialog.current.showModal();
      },
    }),
    [openings],
  );

  function choose(playlist: PlaylistChoice) {
    if (!track) return;
    const trackId = track.id;
    const opening = openingId.current;
    startSaving(async () => {
      setStatus(null);
      setError(null);
      let message: { status?: string; error?: string };
      try {
        const result = await addToPlaylist({ playlistId: playlist.id, trackId });
        message = result.error ? { error: result.error } : { status: `Added to ${playlist.name}.` };
      } catch (error) {
        unstable_rethrow(error); // An expired session: Next is already on the way to /login.
        message = { error: SAVE_FAILED };
      }
      // The dialog was closed or opened for another track meanwhile: this result belongs to an old opening.
      if (!openings.isCurrent(opening)) return;
      setStatus(message.status ?? null);
      setError(message.error ?? null);
    });
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={headingId}
      onClose={() => {
        openings.end();
        setTrack(null);
      }}
      className="m-auto w-full max-w-md rounded-lg bg-surface p-6 text-soft backdrop:bg-black/70"
    >
      <h2 id={headingId} className="text-xl font-semibold">
        Add to playlist
      </h2>
      {track && <p className="mb-4 truncate text-dim">{track.title}</p>}
      {playlists.length === 0 ? (
        <p className="mb-4 text-dim">You have no playlists yet.</p>
      ) : (
        <ul className="mb-4 max-h-64 space-y-2 overflow-y-auto">
          {playlists.map((playlist) => (
            <li key={playlist.id}>
              <button
                type="button"
                // Not `disabled`: that would drop the keyboard focus while saving.
                aria-disabled={pending}
                onClick={() => !pending && choose(playlist)}
                className="w-full truncate rounded bg-panel px-3 py-2 text-left hover:bg-white/10 aria-disabled:opacity-50"
              >
                {playlist.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {status && <p role="status" className="mb-4 wrap-anywhere text-brand">{status}</p>}
      {error && <p role="alert" className="mb-4 text-destructive">{error}</p>}
      <div className="flex items-center justify-between gap-3">
        <Link href="/library/playlists/new" className="text-brand hover:underline">
          Create playlist
        </Link>
        <button type="button" onClick={() => dialog.current?.close()} className="rounded px-3 py-2 hover:bg-white/10">
          Close
        </button>
      </div>
    </dialog>
  );
}
