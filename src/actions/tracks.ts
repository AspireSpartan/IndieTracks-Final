"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { requireProducer } from "@/lib/session";
import { createUploadUrl, deleteFile, inspectFile } from "@/lib/storage";
import { contentMatches, type FileKind, parseUploadPath, RULES, uploadPath } from "@/lib/upload-rules";

// Each action checks the producer again and only touches that producer's own tracks and files.
// Admins moderate tracks in admin.ts. Nothing here writes to the audit log.

export type TrackDetails = {
  title: string;
  label: string;
  bpm: string;
  musicalKey: string;
  isExclusive: boolean;
  genreIds: string[];
};

const id = z.string().regex(/^[\w-]{1,64}$/);

const uploadRequest = z.object({
  kind: z.enum(["audio", "cover"]),
  extension: z.string(),
  size: z.number().int(),
  trackId: id.optional(),
});

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((text) => text || null);

// Only these fields are saved, so a request can't set the status, the owner or anything else.
const trackDetails = z.object({
  title: z.string().trim().min(1).max(120),
  label: optionalText(60),
  bpm: z
    .string()
    .trim()
    .regex(/^\d*$/)
    .transform((text) => (text ? Number(text) : null))
    .pipe(z.number().min(20).max(300).nullable()),
  musicalKey: optionalText(20),
  isExclusive: z.boolean(),
  genreIds: z
    .array(id)
    .max(3)
    .refine((ids) => new Set(ids).size === ids.length),
});

const DETAIL_ERRORS: Record<string, string> = {
  title: "Enter a title of up to 120 characters.",
  label: "Keep the label to 60 characters or fewer.",
  bpm: "Enter the BPM as a whole number from 20 to 300, or leave it empty.",
  musicalKey: "Keep the key to 20 characters or fewer.",
  isExclusive: "Choose whether the track is exclusive.",
  genreIds: "Choose up to 3 genres from the list.",
};
const detailError = (error: z.ZodError) => DETAIL_ERRORS[String(error.issues[0].path[0])];

const FILE_ERRORS: Record<FileKind, string> = {
  audio: "Choose an MP3, WAV or FLAC file of up to 50 MB.",
  cover: "Choose a JPG, PNG or WebP image of up to 5 MB.",
};
const UPLOAD_AGAIN = "Upload the file again.";
const CHECK_FAILED = "The upload could not be checked. Try again.";
const ALREADY_SAVED = "This track is already saved.";
const CANT_EDIT = "This track can't be edited.";
const NEEDS_GENRE = "A published track needs at least one genre.";

/** Thrown inside a transaction to undo it: the change would leave a published track with no genre. */
class NeedsGenre extends Error {}

/** True if every id names a genre that exists. The ids are already known not to repeat. */
const genresExist = async (ids: string[]) =>
  (await prisma.genre.count({ where: { id: { in: ids } } })) === ids.length;

/** The parts of a path, if it is this producer's upload of this kind. */
function ownUpload(path: string, kind: FileKind, ownerId: string) {
  const parts = parseUploadPath(path);
  // Some disks ignore case, so TRACK-1 would name the files of track-1. Real track ids are lower case.
  // The rest of the path is already fixed: parseUploadPath and the owner check allow one spelling only.
  const own = parts?.ownerId === ownerId && parts.kind === kind && parts.trackId === parts.trackId.toLowerCase();
  return own ? { ...parts, path } : null;
}

type Upload = NonNullable<ReturnType<typeof ownUpload>>;

/**
 * "good" if the stored file is there, within the limit and really what its name says, else "bad".
 * "unread" means storage could not be read just now, so nothing is known about the file.
 */
async function checkFile({ path, kind, extension }: Upload) {
  let file;
  try {
    file = await inspectFile(path);
  } catch (error) {
    console.error(error);
    return "unread";
  }
  const good =
    !!file && file.size >= 1 && file.size <= RULES[kind].maxBytes && contentMatches(extension, file.head);
  return good ? "good" : "bad";
}

/** Refuses a save and removes the new files that came with it, so they don't pile up unused. */
async function refuse(error: string, files: Upload[]) {
  await Promise.all(files.map((file) => deleteFile(file.path)));
  return { error };
}

function refreshPages() {
  revalidatePath("/studio", "layout");
  revalidatePath("/home");
}

/** Gives the browser an address for one new file. Nothing is saved until createTrack or updateTrack. */
export async function startUpload(input: {
  kind: FileKind;
  extension: string;
  size: number;
  trackId?: string;
}): Promise<{ error: string } | { trackId: string; path: string; url: string }> {
  const viewer = await requireProducer();
  const parsed = uploadRequest.safeParse(input);
  if (!parsed.success) return { error: "That file can't be uploaded." };
  const { kind, extension, size } = parsed.data;
  if (!Object.hasOwn(RULES[kind].types, extension) || size < 1 || size > RULES[kind].maxBytes) {
    return { error: FILE_ERRORS[kind] };
  }

  // Audio starts a new track. A cover joins the track the caller names.
  const trackId = kind === "audio" ? randomUUID() : parsed.data.trackId;
  if (!trackId) return { error: "That file can't be uploaded." };
  const path = uploadPath(viewer.id, trackId, kind, extension, randomUUID());
  try {
    return { trackId, path, url: await createUploadUrl(path) };
  } catch (error) {
    console.error(error);
    return { error: "The upload could not start. Try again." };
  }
}

/** Saves an uploaded file as a new draft, once the stored files have been checked. */
export async function createTrack(
  input: TrackDetails & { audioPath: string; coverPath?: string },
): Promise<{ error?: string }> {
  const viewer = await requireProducer();
  const paths = z.object({ audioPath: z.string(), coverPath: z.string().optional() }).safeParse(input);
  if (!paths.success) return { error: UPLOAD_AGAIN };
  const { audioPath, coverPath } = paths.data;
  const audio = ownUpload(audioPath, "audio", viewer.id);
  const cover = coverPath === undefined ? undefined : ownUpload(coverPath, "cover", viewer.id);
  if (!audio || cover === null || (cover && cover.trackId !== audio.trackId)) return { error: UPLOAD_AGAIN };

  // This must come before anything that deletes: a saved track's files survive a second submit.
  const isSaved = () => prisma.track.findUnique({ where: { id: audio.trackId }, select: { id: true } });
  if (await isSaved()) return { error: ALREADY_SAVED };

  const files = cover ? [audio, cover] : [audio];
  // A second call for the same upload can save it while this one is checking, so look again before deleting.
  const refuseNew = async (error: string) => ((await isSaved()) ? { error: ALREADY_SAVED } : refuse(error, files));

  const details = trackDetails.safeParse(input);
  if (!details.success) return refuseNew(detailError(details.error));
  const { genreIds, ...fields } = details.data;
  if (!(await genresExist(genreIds))) return refuseNew(DETAIL_ERRORS.genreIds);
  for (const file of files) {
    const checked = await checkFile(file);
    if (checked === "unread") return { error: CHECK_FAILED };
    if (checked === "bad") return refuseNew(FILE_ERRORS[file.kind]);
  }

  try {
    await prisma.track.create({
      data: {
        ...fields,
        genres: { connect: genreIds.map((id) => ({ id })) },
        id: audio.trackId,
        status: "DRAFT",
        producerId: viewer.id,
        artist: viewer.producerProfile!.artistName,
        audioPath,
        coverPath,
      },
    });
  } catch (error) {
    // The same upload was saved in the meantime, so its files are in use.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { error: ALREADY_SAVED };
    }
    throw error;
  }
  refreshPages();
  return {};
}

/** Changes the details, and optionally the cover, of the producer's own track. */
export async function updateTrack(
  input: TrackDetails & { trackId: string; coverPath?: string },
): Promise<{ error?: string }> {
  const viewer = await requireProducer();
  const target = z.object({ trackId: id, coverPath: z.string().optional() }).safeParse(input);
  if (!target.success) return { error: CANT_EDIT };
  const { trackId, coverPath } = target.data;

  // A track an admin removed stays locked.
  const where = { id: trackId, producerId: viewer.id, status: { not: "REMOVED" } } as const;
  const track = await prisma.track.findFirst({ where, select: { coverPath: true } });
  if (!track) return { error: CANT_EDIT };

  // The current cover sent back is not a new one, so it is neither checked nor ever deleted here.
  let cover: Upload | null = null;
  if (coverPath !== undefined && coverPath !== track.coverPath) {
    cover = ownUpload(coverPath, "cover", viewer.id);
    if (cover?.trackId !== trackId) return { error: UPLOAD_AGAIN };
  }
  const files = cover ? [cover] : [];
  const details = trackDetails.safeParse(input);
  if (!details.success) return refuse(detailError(details.error), files);
  const { genreIds, ...fields } = details.data;
  if (!(await genresExist(genreIds))) return refuse(DETAIL_ERRORS.genreIds, files);
  const checked = cover && (await checkFile(cover));
  if (checked === "unread") return { error: CHECK_FAILED };
  if (checked === "bad") return refuse(FILE_ERRORS.cover, files);

  let saved: boolean;
  try {
    saved = await prisma.$transaction(async (tx) => {
      // This write comes first: it holds the row, so a publish can't slip in before the check below.
      // It has the same filter again, since the track can be removed while the file is checked.
      const { count } = await tx.track.updateMany({
        where,
        data: { ...fields, ...(cover && { coverPath: cover.path }) },
      });
      if (!count) return false;
      // A track published before genres were required has none, and can still be edited.
      const published = { id: trackId, status: "PUBLISHED", genres: { some: {} } } as const;
      if (!genreIds.length && (await tx.track.count({ where: published }))) throw new NeedsGenre();
      await tx.track.update({
        where: { id: trackId },
        data: { genres: { set: genreIds.map((id) => ({ id })) } },
      });
      return true;
    });
  } catch (error) {
    if (!(error instanceof NeedsGenre)) throw error;
    return refuse(NEEDS_GENRE, files);
  }
  if (!saved) return refuse(CANT_EDIT, files);
  // Only now that the change is committed, so a rolled back edit keeps its cover.
  if (cover && track.coverPath) await deleteFile(track.coverPath);
  refreshPages();
  return {};
}

/** Publishes, unpublishes or deletes the producer's own track. */
export async function changeMyTrack(form: FormData): Promise<void> {
  const viewer = await requireProducer();
  const { trackId, change } = z
    .object({ trackId: id, change: z.enum(["publish", "unpublish", "delete"]) })
    .parse(Object.fromEntries(form));
  const own = { id: trackId, producerId: viewer.id };

  // Each change names the one status it starts from, so a removed track is never touched.
  // A change that no longer applies matches no row, and the refresh shows where the track is now.
  if (change === "publish") {
    try {
      await prisma.$transaction(async (tx) => {
        const { count } = await tx.track.updateMany({
          where: { ...own, status: "DRAFT" },
          data: { status: "PUBLISHED" },
        });
        // Counted after the update, which holds the row, so an edit can't take the last genre in between.
        if (count && !(await tx.track.count({ where: { ...own, genres: { some: {} } } }))) throw new NeedsGenre();
      });
    } catch (error) {
      // The draft stays a draft. Like any change that no longer applies, the refresh shows it.
      if (!(error instanceof NeedsGenre)) throw error;
    }
  } else if (change === "unpublish") {
    await prisma.track.updateMany({
      where: { ...own, status: "PUBLISHED" },
      data: { status: "DRAFT", isFeatured: false },
    });
  } else {
    const where = { ...own, status: "DRAFT" } as const;
    const track = await prisma.track.findFirst({ where, select: { audioPath: true, coverPath: true } });
    const { count } = await prisma.track.deleteMany({ where });
    // The files go only once the row is gone.
    if (track && count) {
      await deleteFile(track.audioPath);
      if (track.coverPath) await deleteFile(track.coverPath);
    }
  }
  refreshPages();
}
