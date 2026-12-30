import "server-only";
import { deleteFile, inspectFile } from "./storage";
import { contentMatches, type FileKind, parseUploadPath, RULES } from "./upload-rules";

// What the actions that save uploaded files share: whose file a path names, and whether it is what it says.

export const FILE_ERRORS: Record<FileKind, string> = {
  audio: "Choose an MP3, WAV or FLAC file of up to 50 MB.",
  cover: "Choose a JPG, PNG or WebP image of up to 5 MB.",
};
export const UPLOAD_AGAIN = "Upload the file again.";
export const CHECK_FAILED = "The upload could not be checked. Try again.";

/** The parts of a path, if it is this producer's upload of this kind. */
export function ownUpload(path: string, kind: FileKind, ownerId: string) {
  const parts = parseUploadPath(path);
  // Some disks ignore case, so TRACK-1 would name the files of track-1. Real track ids are lower case.
  // The rest of the path is already fixed: parseUploadPath and the owner check allow one spelling only.
  const own = parts?.ownerId === ownerId && parts.kind === kind && parts.trackId === parts.trackId.toLowerCase();
  return own ? { ...parts, path } : null;
}

export type Upload = NonNullable<ReturnType<typeof ownUpload>>;

/**
 * "good" if the stored file is there, within the limit and really what its name says, else "bad".
 * "unread" means storage could not be read just now, so nothing is known about the file.
 */
export async function checkFile({ path, kind, extension }: Upload) {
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
export async function refuse(error: string, files: Upload[]) {
  await Promise.all(files.map((file) => deleteFile(file.path)));
  return { error };
}
