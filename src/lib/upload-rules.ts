// What may be uploaded, with no server code, so the browser checks files against the same rules.

export type FileKind = "audio" | "cover";

/** Size limit and allowed types (extension to MIME type) for each kind of file. */
export const RULES: Record<FileKind, { maxBytes: number; types: Record<string, string> }> = {
  audio: { maxBytes: 50 * 1024 * 1024, types: { mp3: "audio/mpeg", wav: "audio/wav", flac: "audio/flac" } },
  cover: { maxBytes: 5 * 1024 * 1024, types: { jpg: "image/jpeg", png: "image/png", webp: "image/webp" } },
};

export function extensionOf(fileName: string) {
  const dot = fileName.lastIndexOf(".");
  const extension = dot < 0 ? "" : fileName.slice(dot + 1).toLowerCase();
  return extension === "jpeg" ? "jpg" : extension;
}

/** The path names the owner and the track, so nobody can claim another user's file. */
export function uploadPath(ownerId: string, trackId: string, kind: FileKind, extension: string, unique: string) {
  return `uploads/${ownerId}/${trackId}/${kind}-${unique}.${extension}`;
}

const UPLOAD_PATH =
  /^uploads\/([\w-]{1,64})\/([\w-]{1,64})\/(audio|cover)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.([a-z0-9]+)$/;

/** Reads a path made by uploadPath. Returns null for anything else. */
export function parseUploadPath(path: string) {
  const match = UPLOAD_PATH.exec(path);
  if (!match) return null;
  const [, ownerId, trackId, kind, extension] = match;
  if (!Object.hasOwn(RULES[kind as FileKind].types, extension)) return null;
  return { ownerId, trackId, kind: kind as FileKind, extension };
}

const startsWith = (head: Uint8Array, signature: string, offset = 0) =>
  head.length >= offset + signature.length &&
  [...signature].every((char, i) => head[offset + i] === char.charCodeAt(0));

const SIGNATURES: Record<string, (head: Uint8Array) => boolean> = {
  // An ID3 tag, or the frame header of MPEG audio layer III.
  mp3: (head) =>
    startsWith(head, "ID3") || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0 && (head[1] & 0x06) === 0x02),
  wav: (head) => startsWith(head, "RIFF") && startsWith(head, "WAVE", 8),
  flac: (head) => startsWith(head, "fLaC"),
  jpg: (head) => startsWith(head, "\xff\xd8\xff"),
  png: (head) => startsWith(head, "\x89PNG\r\n\x1a\n"),
  webp: (head) => startsWith(head, "RIFF") && startsWith(head, "WEBP", 8),
};

/** Whether the first bytes of a file are what its extension says. The name alone proves nothing. */
export function contentMatches(extension: string, head: Uint8Array) {
  return Object.hasOwn(SIGNATURES, extension) && SIGNATURES[extension](head);
}
