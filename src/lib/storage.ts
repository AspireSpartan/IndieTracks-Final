import "server-only";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { ReadableStream } from "node:stream/web";
import { createClient } from "@supabase/supabase-js";
import { env } from "./env";
import { parseRange } from "./range";

const AUDIO_TYPES: Record<string, string> = { ".mp3": "audio/mpeg", ".wav": "audio/wav", ".flac": "audio/flac" };
const SIGNED_URL_SECONDS = 60 * 60;

/** Sends an audio file from the configured storage. Check access before calling this. */
export function sendAudio(path: string, range: string | null): Promise<Response> {
  return env.STORAGE_DRIVER === "supabase" ? redirectToSupabase(path) : sendLocalFile(path, range);
}

async function redirectToSupabase(path: string) {
  const supabase = createClient(env.SUPABASE_URL!, env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
  const { data, error } = await supabase.storage.from(env.SUPABASE_BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS);
  if (error) {
    console.error("Supabase Storage could not sign a track URL:", error.message);
    return new Response("Audio not available", { status: 502 });
  }
  return new Response(null, { status: 302, headers: { Location: data.signedUrl, "Cache-Control": "private, no-store" } });
}

async function sendLocalFile(path: string, range: string | null) {
  const root = resolve(/* turbopackIgnore: true */ env.STORAGE_LOCAL_DIR);
  const file = resolve(root, path);
  const type = AUDIO_TYPES[extname(file).toLowerCase()];
  if (!file.startsWith(root + sep) || !type) return new Response("Not found", { status: 404 });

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
      "Cache-Control": "private, no-store",
      "Content-Length": String(end - start + 1),
      "Content-Type": type,
      ...(part && { "Content-Range": `bytes ${start}-${end}/${info.size}` }),
    },
  });
}
