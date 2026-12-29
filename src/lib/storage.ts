import "server-only";
import { createReadStream } from "node:fs";
import { mkdir, open, rm, stat } from "node:fs/promises";
import { dirname, extname, resolve, sep } from "node:path";
import { ReadableStream } from "node:stream/web";
import { createClient } from "@supabase/supabase-js";
import { env } from "./env";
import { parseRange } from "./range";
import { type FileKind, RULES } from "./upload-rules";

const SIGNED_URL_SECONDS = 60 * 60;
const INSPECT_URL_SECONDS = 60;
const HEAD_BYTES = 16;
// A browser may keep a cover for five minutes. Audio is never kept, so unpublishing stops playback at once.
const CACHE: Record<FileKind, string> = { audio: "private, no-store", cover: "private, max-age=300" };

/** Sends an audio file from the configured storage. Check access before calling this. */
export function sendAudio(path: string, range: string | null): Promise<Response> {
  return sendStoredFile("audio", path, range);
}

/** Sends a cover image from the configured storage. Check access before calling this. */
export function sendCover(path: string): Promise<Response> {
  return sendStoredFile("cover", path, null);
}

/** Only sends a file whose extension belongs to the kind asked for, so one route can't serve the other's files. */
async function sendStoredFile(kind: FileKind, path: string, range: string | null) {
  const extension = extname(path).slice(1).toLowerCase();
  const { types } = RULES[kind];
  if (!Object.hasOwn(types, extension)) return new Response("Not found", { status: 404 });
  return env.STORAGE_DRIVER === "supabase"
    ? redirectToSupabase(path, CACHE[kind])
    : sendLocalFile(path, range, types[extension], CACHE[kind]);
}

function supabaseBucket() {
  const supabase = createClient(env.SUPABASE_URL!, env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
  return supabase.storage.from(env.SUPABASE_BUCKET);
}

/** The absolute path of a stored file, or null if it would leave the storage folder. */
function localFile(path: string) {
  const root = resolve(/* turbopackIgnore: true */ env.STORAGE_LOCAL_DIR);
  const file = resolve(root, path);
  return file.startsWith(root + sep) ? file : null;
}

async function redirectToSupabase(path: string, cache: string) {
  const { data, error } = await supabaseBucket().createSignedUrl(path, SIGNED_URL_SECONDS);
  if (error) {
    console.error("Supabase Storage could not sign a file URL:", error.message);
    return new Response("File not available", { status: 502 });
  }
  return new Response(null, { status: 302, headers: { Location: data.signedUrl, "Cache-Control": cache } });
}

async function sendLocalFile(path: string, range: string | null, type: string, cache: string) {
  const file = localFile(path);
  if (!file) return new Response("Not found", { status: 404 });

  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) return new Response("Not found", { status: 404 });

  const part = parseRange(range, info.size);
  if (part === "invalid") {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${info.size}` } });
  }
  const { start, end } = part ?? { start: 0, end: info.size - 1 };
  // Not Readable.toWeb: it throws an uncaught error when a listener skips a track mid-download.
  const body = ReadableStream.from<Uint8Array>(createReadStream(file, { start, end }));
  return new Response(body as BodyInit, {
    status: part ? 206 : 200,
    headers: {
      "Accept-Ranges": "bytes",
      "Cache-Control": cache,
      "Content-Length": String(end - start + 1),
      "Content-Type": type,
      ...(part && { "Content-Range": `bytes ${start}-${end}/${info.size}` }),
    },
  });
}

/** Where the browser should PUT a new file. Callers build the path with uploadPath. */
export async function createUploadUrl(path: string): Promise<string> {
  if (env.STORAGE_DRIVER !== "supabase") {
    if (!localFile(path)) throw new Error("The upload path is outside the storage folder");
    return `/api/uploads/${path}`;
  }
  // No upsert: the address can never replace a file that is already there.
  const { data, error } = await supabaseBucket().createSignedUploadUrl(path);
  if (error) throw new Error(`Supabase Storage could not sign an upload URL: ${error.message}`);
  return data.signedUrl;
}

/** Writes an upload to local storage. A file that is too big or cut off is removed again. */
export async function saveLocalUpload(
  path: string,
  body: globalThis.ReadableStream<Uint8Array>, // The web stream of a request, not the node:stream/web import.
  maxBytes: number,
): Promise<"saved" | "too-large" | "exists"> {
  const file = localFile(path);
  if (!file) throw new Error("The upload path is outside the storage folder");
  await mkdir(dirname(file), { recursive: true });
  // "wx" fails on an existing file, so the cleanup below only ever removes what this call created.
  const handle = await open(file, "wx").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "EEXIST") return null;
    throw error;
  });
  if (!handle) return "exists";

  let saved = false;
  try {
    let size = 0;
    for await (const chunk of body) {
      size += chunk.byteLength;
      if (size > maxBytes) return "too-large";
      await handle.writeFile(chunk);
    }
    saved = true;
    return "saved";
  } finally {
    await handle.close();
    if (!saved) await rm(file, { force: true });
  }
}

/**
 * The real size and first bytes of a stored file, or null if there is no such file.
 * Throws if storage can't be read just now, so a passing failure is not taken for a bad file.
 */
export function inspectFile(path: string): Promise<{ size: number; head: Uint8Array } | null> {
  return env.STORAGE_DRIVER === "supabase" ? inspectSupabaseFile(path) : inspectLocalFile(path);
}

async function inspectLocalFile(path: string) {
  const file = localFile(path);
  if (!file) return null;
  const handle = await open(file, "r").catch((error: NodeJS.ErrnoException) => {
    if (["ENOENT", "ENOTDIR", "EISDIR"].includes(error.code ?? "")) return null;
    throw error;
  });
  if (!handle) return null;
  try {
    const info = await handle.stat();
    if (!info.isFile()) return null;
    const head = new Uint8Array(HEAD_BYTES);
    const { bytesRead } = await handle.read(head, 0, HEAD_BYTES, 0);
    return { size: info.size, head: head.slice(0, bytesRead) };
  } finally {
    await handle.close();
  }
}

async function inspectSupabaseFile(path: string) {
  const { data, error } = await supabaseBucket().createSignedUrl(path, INSPECT_URL_SECONDS);
  if (error) {
    // A missing object comes back with status code 404.
    if ("statusCode" in error && error.statusCode === "404") return null;
    throw new Error(`Supabase Storage could not sign a file URL: ${error.message}`);
  }
  const response = await fetch(data.signedUrl, {
    headers: { Range: `bytes=0-${HEAD_BYTES - 1}` },
    cache: "no-store",
  });
  const range = response.headers.get("content-range") ?? "";
  const size = /^bytes 0-\d+\/(\d+)$/.exec(range)?.[1];
  if (response.status === 206 && size) {
    const head = new Uint8Array(await response.arrayBuffer()).slice(0, HEAD_BYTES);
    return { size: Number(size), head };
  }
  await response.body?.cancel();
  // An empty file has no first byte to send: the range is refused, or the empty file comes whole.
  const empty = range === "bytes */0" || (response.status === 200 && response.headers.get("content-length") === "0");
  if (empty) return { size: 0, head: new Uint8Array() };
  if (response.status === 404) return null;
  throw new Error(`Supabase Storage could not read a file: status ${response.status}`);
}

/** Removes a stored file. A failure is only logged: a leftover file must not undo the caller's work. */
export async function deleteFile(path: string): Promise<void> {
  try {
    if (env.STORAGE_DRIVER === "supabase") {
      const { error } = await supabaseBucket().remove([path]);
      if (error) throw error;
      return;
    }
    const file = localFile(path);
    if (!file) throw new Error("The path is outside the storage folder");
    await rm(file, { force: true });
  } catch (error) {
    console.error("Could not delete a stored file:", path, error);
  }
}
