"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createTrack, startUpload, updateTrack } from "@/actions/tracks";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/auth/field";
import { extensionOf, type FileKind, RULES } from "@/lib/upload-rules";
import { GenrePicker } from "./genre-picker";
import { FILE_MESSAGE, fileProblem, uploadFile } from "./upload-file";

export type TrackRecord = {
  id: string;
  title: string;
  label: string;
  bpm: string;
  musicalKey: string;
  isExclusive: boolean;
  genreIds: string[];
};

// The server returns this when it could not read the stored file. The files are kept, so the next try reuses them.
const CHECK_FAILED = "The upload could not be checked. Try again.";
// The server returns this when the track was already saved (an earlier try went through). Go to the studio, not a second save.
const ALREADY_SAVED = "This track is already saved.";

/** An upload step that failed; its message is shown as it is. */
class ShownError extends Error {}

type Sent = { file: File; path: string };
type SentAudio = Sent & { trackId: string };
type SentCover = Sent & { trackId: string };

/** The picked file, or null when none was chosen. A chosen empty file has a name and is kept, so it is refused. */
function pickedFile(form: FormData, name: string) {
  const file = form.get(name);
  return file instanceof File && file.name !== "" ? file : null;
}

/** A message for a field the browser can check before any upload, or undefined. */
export function checkDetails(details: { title: string; label: string; bpm: string; musicalKey: string; genreIds: string[] }) {
  if (!details.title.trim()) return "Enter a title.";
  if (details.title.trim().length > 120) return "Keep the title to 120 characters or fewer.";
  if (details.label.trim().length > 60) return "Keep the label to 60 characters or fewer.";
  if (details.musicalKey.trim().length > 20) return "Keep the key to 20 characters or fewer.";
  const bpm = details.bpm.trim();
  if (bpm && (!/^\d+$/.test(bpm) || Number(bpm) < 20 || Number(bpm) > 300)) {
    return "Enter the BPM as a whole number from 20 to 300, or leave it empty.";
  }
  if (details.genreIds.length > 3) return "Choose up to 3 genres.";
  return undefined;
}

/** `canUpload` is false for a producer without a verified email: the cover input is replaced by a note (the server refuses it too). */
export function TrackForm({
  genres,
  track,
  canUpload = true,
}: {
  genres: { id: string; name: string }[];
  track?: TrackRecord;
  canUpload?: boolean;
}) {
  const router = useRouter();
  // Files already sent to storage. A retry reuses them, so a second try does not upload the same file again.
  const sent = useRef<{ audio?: SentAudio; cover?: SentCover }>({});
  const [error, setError] = useState<string>();
  const [progress, setProgress] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function sendFile(file: File, kind: FileKind, label: string, trackId?: string) {
    setProgress(`Preparing the ${label}...`);
    const extension = extensionOf(file.name);
    const start = await startUpload({ kind, extension, size: file.size, trackId });
    if ("error" in start) throw new ShownError(start.error);
    try {
      await uploadFile(start.url, file, RULES[kind].types[extension], (percent) =>
        setProgress(`Uploading the ${label}... ${percent}%`),
      );
    } catch {
      // The file may be stored but unchecked; the next try reuses it only if the same file is picked.
      throw new ShownError("The upload failed. Try again.");
    }
    return { trackId: start.trackId, path: start.path };
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const details = {
      title: String(form.get("title") ?? ""),
      label: String(form.get("label") ?? ""),
      bpm: String(form.get("bpm") ?? ""),
      musicalKey: String(form.get("musicalKey") ?? ""),
      isExclusive: form.get("isExclusive") === "on",
      genreIds: form.getAll("genreIds").map(String),
    };
    const audioFile = track ? null : pickedFile(form, "audio");
    const coverFile = canUpload ? pickedFile(form, "cover") : null;
    const problem =
      checkDetails(details) ??
      (!track && !audioFile ? "Choose an MP3, WAV or FLAC file of up to 50 MB." : undefined) ??
      fileProblem(audioFile, "audio") ??
      fileProblem(coverFile, "cover");
    if (problem) {
      setError(problem);
      return;
    }

    setBusy(true);
    setError(undefined);
    try {
      let audio: SentAudio | undefined;
      if (audioFile) {
        if (sent.current.audio?.file !== audioFile) {
          const up = await sendFile(audioFile, "audio", "track");
          sent.current.audio = { file: audioFile, ...up };
        }
        audio = sent.current.audio;
      }

      const trackId = track?.id ?? audio?.trackId;
      let cover: SentCover | undefined;
      if (coverFile && trackId) {
        const previous = sent.current.cover;
        if (previous?.file === coverFile && previous.trackId === trackId) {
          cover = previous;
        } else {
          const up = await sendFile(coverFile, "cover", "cover", trackId);
          cover = { file: coverFile, trackId, path: up.path };
          sent.current.cover = cover;
        }
      }

      setProgress("Saving the track...");
      const coverPath = cover?.path;
      if (!track && !audio) throw new ShownError(FILE_MESSAGE.audio);
      const result = track
        ? await updateTrack({ ...details, trackId: track.id, coverPath })
        : await createTrack({ ...details, audioPath: audio?.path ?? "", coverPath });

      if (result.error === ALREADY_SAVED) {
        router.push("/studio");
      } else if (result.error) {
        // After a check failure the files are still stored, so they are kept. Any other refusal forgets them. A refused edit
        // (track removed or not yours) can still leave the new cover file in storage (D-009).
        if (result.error !== CHECK_FAILED) sent.current = {};
        setError(result.error);
      } else {
        router.push("/studio");
      }
    } catch (caught) {
      // A thrown error may have left the files either way, so they are kept and the next try reuses them.
      setError(caught instanceof ShownError ? caught.message : "Could not save the track. Try again.");
    } finally {
      setBusy(false);
      setProgress(undefined);
    }
  }

  return (
    <form onSubmit={submit} className="mt-6 grid max-w-xl gap-4">
      <Field label="Title" name="title" defaultValue={track?.title} maxLength={120} required />
      <Field label="Label" name="label" defaultValue={track?.label} maxLength={60} />
      <Field
        label="BPM"
        name="bpm"
        type="number"
        inputMode="numeric"
        min={20}
        max={300}
        step={1}
        defaultValue={track?.bpm}
        hint="A whole number from 20 to 300. Leave it empty if you don't know it."
      />
      <Field label="Key" name="musicalKey" defaultValue={track?.musicalKey} maxLength={20} />
      <GenrePicker genres={genres} selected={track?.genreIds} />
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name="isExclusive" defaultChecked={track?.isExclusive} className="mt-1 size-4 accent-pink" />
        <span>
          Exclusive
          <span className="block text-xs text-dim">Released only on IndieTracks. Everyone can still play it.</span>
        </span>
      </label>
      {!track && (
        <Field
          label="Audio file"
          name="audio"
          type="file"
          accept=".mp3,.wav,.flac,audio/mpeg,audio/wav,audio/flac"
          required
          hint="MP3, WAV or FLAC, up to 50 MB."
        />
      )}
      {canUpload ? (
        <Field
          label="Cover (optional)"
          name="cover"
          type="file"
          accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
          hint={track ? "JPG, PNG or WebP, up to 5 MB. Leave it empty to keep the current cover." : "JPG, PNG or WebP, up to 5 MB. Without one, a generated cover is shown."}
        />
      ) : (
        <p className="text-sm text-dim">Verify your email to change the cover. The current cover stays.</p>
      )}
      {progress && (
        <p role="status" className="text-sm text-dim">
          {progress}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-400">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy}>
        {busy ? "Saving..." : track ? "Save changes" : "Upload track"}
      </Button>
    </form>
  );
}
