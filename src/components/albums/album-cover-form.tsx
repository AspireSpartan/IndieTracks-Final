"use client";

import { unstable_rethrow, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { setAlbumCover } from "@/actions/album-covers";
import { startUpload } from "@/actions/tracks";
import { Field } from "@/components/auth/field";
import { FILE_MESSAGE, fileProblem, uploadFile } from "@/components/tracks/upload-file";
import { Button } from "@/components/ui/button";
import { extensionOf, RULES } from "@/lib/upload-rules";

// The server returns this when it could not read the stored file. The file is kept, so the next try reuses it.
const CHECK_FAILED = "The upload could not be checked. Try again.";

/** An upload step that failed; its message is shown as it is. */
class ShownError extends Error {}

/** The file already sent to storage and the path it got. A retry reuses it, so the same file is not uploaded twice. */
type Sent = { file: File; path: string };

/** Uploads a cover for the album, or replaces it. `hasCover` says whether the album has an uploaded cover now. */
export function AlbumCoverForm({ albumId, hasCover }: { albumId: string; hasCover: boolean }) {
  const router = useRouter();
  const sent = useRef<Sent | undefined>(undefined);
  const [error, setError] = useState<string>();
  const [progress, setProgress] = useState<string>();
  const [saved, setSaved] = useState<string>();
  const [busy, setBusy] = useState(false);

  // "Cover saved." stops being true when the uploaded cover is removed.
  const message = progress ?? (hasCover ? saved : undefined);

  async function sendFile(file: File) {
    setProgress("Preparing the cover...");
    const extension = extensionOf(file.name);
    // The album's id stands in for the track's id: the upload is recorded for this album.
    const start = await startUpload({ kind: "cover", extension, size: file.size, trackId: albumId });
    if ("error" in start) throw new ShownError(start.error);
    try {
      await uploadFile(start.url, file, RULES.cover.types[extension], (percent) =>
        setProgress(`Uploading the cover... ${percent}%`),
      );
    } catch {
      // The file may be stored but unchecked; the next try reuses it only if the same file is picked.
      throw new ShownError("The upload failed. Try again.");
    }
    return start.path;
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const picked = new FormData(form).get("cover");
    const file = picked instanceof File && picked.name !== "" ? picked : null;
    const problem = file ? fileProblem(file, "cover") : FILE_MESSAGE.cover;
    if (!file || problem) {
      setSaved(undefined);
      setError(problem ?? FILE_MESSAGE.cover);
      return;
    }

    setBusy(true);
    setError(undefined);
    setSaved(undefined);
    try {
      let path: string;
      if (sent.current?.file === file) {
        path = sent.current.path;
      } else {
        path = await sendFile(file);
        sent.current = { file, path };
      }

      setProgress("Saving the cover...");
      const result = await setAlbumCover({ albumId, coverPath: path });
      if (result.error) {
        // After a check failure the file is still stored, so it is kept. Any other refusal forgets it.
        if (result.error !== CHECK_FAILED) sent.current = undefined;
        setError(result.error);
      } else {
        sent.current = undefined;
        form.reset();
        setSaved("Cover saved.");
        router.refresh();
      }
    } catch (caught) {
      unstable_rethrow(caught); // An expired session: Next is already on the way to /login.
      // A thrown error may have left the file either way, so it is kept and the next try reuses it.
      setError(caught instanceof ShownError ? caught.message : "Could not save the cover. Try again.");
    } finally {
      setBusy(false);
      setProgress(undefined);
    }
  }

  return (
    <form onSubmit={submit} className="grid max-w-sm gap-4">
      <Field
        label="Album cover (optional)"
        name="cover"
        type="file"
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
        required
        hint="JPG, PNG or WebP, up to 5 MB."
      />
      {message && (
        <p role="status" className="text-sm text-dim">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-400">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy}>
        {busy ? "Saving..." : "Save cover"}
      </Button>
    </form>
  );
}
