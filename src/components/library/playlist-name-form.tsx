"use client";

import { unstable_rethrow, useRouter } from "next/navigation";
import { useState } from "react";
import { createPlaylist, renamePlaylist } from "@/actions/playlists";
import { Field } from "@/components/auth/field";
import { Button } from "@/components/ui/button";
import { MAX_NAME } from "@/lib/library-rules";

const SAVE_FAILED = "Could not save. Try again.";

/**
 * Creates a playlist (then opens it) or renames one (and stays on the page).
 * Without a playlist it creates one.
 */
export function PlaylistNameForm({ playlist }: { playlist?: { id: string; name: string } }) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name") ?? "");
    setBusy(true);
    setError(undefined);
    setSaved(undefined);
    // Stays busy while the new playlist's page opens, so a second click cannot create a duplicate.
    let opening = false;
    try {
      if (playlist) {
        const result = await renamePlaylist({ playlistId: playlist.id, name });
        if (result.error) setError(result.error);
        else setSaved("Name saved.");
      } else {
        const result = await createPlaylist({ name });
        if (result.error || !result.id) setError(result.error ?? SAVE_FAILED);
        else {
          opening = true;
          router.push(`/playlists/${result.id}`);
        }
      }
    } catch (error) {
      unstable_rethrow(error); // An expired session: Next is already on the way to /login.
      setError(SAVE_FAILED);
    } finally {
      if (!opening) setBusy(false);
    }
  }

  return (
    <form method="post" onSubmit={submit} className="grid max-w-sm gap-4">
      <Field label="Playlist name" name="name" defaultValue={playlist?.name} minLength={1} maxLength={MAX_NAME} required />
      {error && (
        <p role="alert" className="text-sm text-red-400">
          {error}
        </p>
      )}
      {saved && (
        <p role="status" className="text-sm text-brand">
          {saved}
        </p>
      )}
      <Button type="submit" disabled={busy}>
        {busy ? "Saving..." : playlist ? "Save name" : "Create playlist"}
      </Button>
    </form>
  );
}
