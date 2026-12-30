"use client";

import { unstable_rethrow, useRouter } from "next/navigation";
import { useState } from "react";
import { createAlbum, renameAlbum } from "@/actions/albums";
import { Field } from "@/components/auth/field";
import { Button } from "@/components/ui/button";
import { MAX_ALBUM_TITLE } from "@/lib/album-rules";

const SAVE_FAILED = "Could not save. Try again.";

/**
 * Creates an album (then opens it) or renames one (and stays on the page).
 * Without an album it creates one.
 */
export function AlbumTitleForm({ album }: { album?: { id: string; title: string } }) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = String(new FormData(event.currentTarget).get("title") ?? "");
    setBusy(true);
    setError(undefined);
    setSaved(undefined);
    // Stays busy while the new album's page opens, so a second click cannot create a duplicate.
    let opening = false;
    try {
      if (album) {
        const result = await renameAlbum({ albumId: album.id, title });
        if (result.error) setError(result.error);
        else setSaved("Title saved.");
      } else {
        const result = await createAlbum({ title });
        if (result.error || !result.id) setError(result.error ?? SAVE_FAILED);
        else {
          opening = true;
          router.push(`/studio/albums/${result.id}`);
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
      <Field label="Album title" name="title" defaultValue={album?.title} minLength={1} maxLength={MAX_ALBUM_TITLE} required />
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
        {busy ? "Saving..." : album ? "Save title" : "Create album"}
      </Button>
    </form>
  );
}
