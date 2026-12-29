import { describe, expect, it } from "vitest";
import { contentMatches, extensionOf, parseUploadPath, RULES, uploadPath } from "@/lib/upload-rules";

const UUID = "0b6f1c2e-5d1a-4c3b-9a7e-2f4d8c9b1a10";
const bytes = (...parts: (number | string)[]) =>
  new Uint8Array(parts.flatMap((part) => (typeof part === "string" ? [...Buffer.from(part, "latin1")] : part)));

const SIGNATURES: [string, Uint8Array][] = [
  ["mp3", bytes("ID3", 4, 0, 0, 0, 0, 0, 0)],
  ["mp3", bytes(0xff, 0xfb, 0x90, 0x64)],
  ["mp3", bytes(0xff, 0xf3, 0x90, 0x64)],
  ["wav", bytes("RIFF", 36, 0, 0, 0, "WAVEfmt ")],
  ["flac", bytes("fLaC", 0, 0, 0, 0x22)],
  ["jpg", bytes(0xff, 0xd8, 0xff, 0xe0)],
  ["png", bytes(0x89, "PNG", 0x0d, 0x0a, 0x1a, 0x0a)],
  ["webp", bytes("RIFF", 36, 0, 0, 0, "WEBPVP8 ")],
];

describe("contentMatches", () => {
  it.each(SIGNATURES)("accepts a real %s", (extension, head) => {
    expect(contentMatches(extension, head)).toBe(true);
  });

  it.each(["mp3", "wav", "flac", "jpg", "png", "webp"])("refuses HTML or an empty file named .%s", (extension) => {
    expect(contentMatches(extension, bytes("<!doctype html>"))).toBe(false);
    expect(contentMatches(extension, bytes())).toBe(false);
  });

  it.each<[string, string, Uint8Array]>([
    ["WebP", "wav", bytes("RIFF", 36, 0, 0, 0, "WEBPVP8 ")],
    ["WAV", "webp", bytes("RIFF", 36, 0, 0, 0, "WAVEfmt ")],
    ["JPG", "png", bytes(0xff, 0xd8, 0xff, 0xe0)],
    ["JPG", "mp3", bytes(0xff, 0xd8, 0xff, 0xe0)],
    ["an AAC stream", "mp3", bytes(0xff, 0xf1, 0x50, 0x80)],
    ["a cut-off PNG", "png", bytes(0x89, "PNG")],
  ])("refuses %s named .%s", (_name, extension, head) => {
    expect(contentMatches(extension, head)).toBe(false);
  });

  it("refuses an extension it does not know", () => {
    expect(contentMatches("html", bytes("<!doctype html>"))).toBe(false);
    expect(contentMatches("constructor", bytes("ID3"))).toBe(false);
  });
});

describe("RULES", () => {
  it("allows the agreed types and sizes", () => {
    expect(RULES.audio).toEqual({
      maxBytes: 50 * 1024 * 1024,
      types: { mp3: "audio/mpeg", wav: "audio/wav", flac: "audio/flac" },
    });
    expect(RULES.cover).toEqual({
      maxBytes: 5 * 1024 * 1024,
      types: { jpg: "image/jpeg", png: "image/png", webp: "image/webp" },
    });
  });
});

describe("extensionOf", () => {
  it.each([
    ["Song.MP3", "mp3"],
    ["art.JPEG", "jpg"],
    ["art.jpg", "jpg"],
    ["mix.v2.flac", "flac"],
    ["noextension", ""],
    ["trailing.", ""],
  ])("reads %s as %s", (name, extension) => {
    expect(extensionOf(name)).toBe(extension);
  });
});

describe("upload paths", () => {
  it("builds a path that carries the owner, track and kind", () => {
    const path = uploadPath("owner_1", "track-1", "audio", "mp3", UUID);
    expect(path).toBe(`uploads/owner_1/track-1/audio-${UUID}.mp3`);
    expect(parseUploadPath(path)).toEqual({ ownerId: "owner_1", trackId: "track-1", kind: "audio", extension: "mp3" });
    expect(parseUploadPath(uploadPath("o", "t", "cover", "webp", UUID))?.kind).toBe("cover");
  });

  it.each([
    ["a parent folder as the owner", `uploads/../t/audio-${UUID}.mp3`],
    ["a parent folder as the track", `uploads/o/../audio-${UUID}.mp3`],
    ["a path that climbs out", `uploads/o/t/../../x/audio-${UUID}.mp3`],
    ["an extra segment", `uploads/o/t/more/audio-${UUID}.mp3`],
    ["a missing segment", `uploads/o/audio-${UUID}.mp3`],
    ["a leading slash", `/uploads/o/t/audio-${UUID}.mp3`],
    ["backslashes", `uploads\\o\\t\\audio-${UUID}.mp3`],
    ["a backslash in an id", `uploads/o/t\\..\\x/audio-${UUID}.mp3`],
    ["another top folder", `demo/o/t/audio-${UUID}.mp3`],
    ["an unknown extension", `uploads/o/t/audio-${UUID}.html`],
    ["a cover extension under audio-", `uploads/o/t/audio-${UUID}.png`],
    ["an audio extension under cover-", `uploads/o/t/cover-${UUID}.mp3`],
    ["a unique part that is not a UUID", "uploads/o/t/audio-mine.mp3"],
    ["an id that is too long", `uploads/${"o".repeat(65)}/t/audio-${UUID}.mp3`],
    ["a trailing newline", `uploads/o/t/audio-${UUID}.mp3\n`],
    ["nothing", ""],
  ])("refuses %s", (_name, path) => {
    expect(parseUploadPath(path)).toBeNull();
  });
});
