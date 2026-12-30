import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import EditTrackPage from "@/app/studio/tracks/[id]/page";
import UploadPage from "@/app/studio/upload/page";
import { fileProblem, uploadFile } from "@/components/tracks/upload-file";

const { requireProducer, findFirst, genreFindMany, formTrack } = vi.hoisted(() => ({
  requireProducer: vi.fn(),
  findFirst: vi.fn(),
  genreFindMany: vi.fn(),
  formTrack: { track: undefined as unknown, genres: undefined as unknown, canUpload: undefined as boolean | undefined },
}));
const genres = [
  { id: "g-techno", name: "Techno" },
  { id: "g-other", name: "Other" },
];
vi.mock("server-only", () => ({}));
vi.mock("@/lib/session", () => ({ requireProducer }));
vi.mock("@/lib/db", () => ({ prisma: { track: { findFirst }, genre: { findMany: genreFindMany } } }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  },
}));
vi.mock("@/components/tracks/track-form", () => ({
  TrackForm: ({ track, genres, canUpload }: { track?: unknown; genres?: unknown; canUpload?: boolean }) => {
    formTrack.track = track;
    formTrack.genres = genres;
    formTrack.canUpload = canUpload;
    return "FORM";
  },
}));

const viewer = { id: "me", role: "PRODUCER", status: "ACTIVE", emailVerified: true, producerProfile: { status: "APPROVED", artistName: "SOF-TEST Artist" } };
const params = (id: string) => Promise.resolve({ id });

describe("UploadPage", () => {
  beforeEach(() => {
    requireProducer.mockResolvedValue(viewer);
    genreFindMany.mockReset().mockResolvedValue(genres);
  });

  it("sends a producer without a verified email back to Studio, before any form", async () => {
    requireProducer.mockResolvedValue({ ...viewer, emailVerified: false });
    await expect(UploadPage()).rejects.toThrow("NEXT_REDIRECT:/studio");
    expect(requireProducer).toHaveBeenCalledOnce();
    expect(genreFindMany).not.toHaveBeenCalled();
  });

  it("checks the producer and shows the heading, the draft note and a way back", async () => {
    const html = renderToStaticMarkup(await UploadPage());
    expect(requireProducer).toHaveBeenCalledOnce();
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain("Upload a track");
    expect(html).toContain("It is saved as a draft. Only publish music you have the rights to.");
    expect(html).toContain('href="/studio"');
    expect(html).toContain("Back to my tracks");
    expect(html).toContain("FORM");
    expect(formTrack.track).toBeUndefined();
    expect(formTrack.genres).toEqual(genres);
  });
});

describe("EditTrackPage", () => {
  beforeEach(() => {
    requireProducer.mockResolvedValue(viewer);
    findFirst.mockReset();
    genreFindMany.mockReset().mockResolvedValue(genres);
  });

  it("looks up only the producer's own track that is not removed, with its genre ids", async () => {
    findFirst.mockResolvedValue(null);
    await expect(EditTrackPage({ params: params("t1") })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(requireProducer).toHaveBeenCalledOnce();
    expect(findFirst).toHaveBeenCalledWith({
      where: { id: "t1", producerId: "me", status: { not: "REMOVED" } },
      include: { genres: { select: { id: true } } },
    });
    expect(genreFindMany).not.toHaveBeenCalled();
  });

  it("gives the form text values, the saved genre ids and the genre list", async () => {
    findFirst.mockResolvedValue({
      id: "t1",
      title: "SOF-TEST Song",
      label: null,
      bpm: 120,
      musicalKey: null,
      isExclusive: true,
      genres: [{ id: "g-techno" }],
    });
    const html = renderToStaticMarkup(await EditTrackPage({ params: params("t1") }));
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain("Edit track");
    expect(html).toContain("Back to my tracks");
    expect(formTrack.track).toEqual({
      id: "t1",
      title: "SOF-TEST Song",
      label: "",
      bpm: "120",
      musicalKey: "",
      isExclusive: true,
      genreIds: ["g-techno"],
    });
    expect(formTrack.genres).toEqual(genres);
  });

  it("tells the form the producer can upload a cover when the email is verified", async () => {
    findFirst.mockResolvedValue({ id: "t1", title: "SOF-TEST Song", label: null, bpm: null, musicalKey: null, isExclusive: false, genres: [] });
    renderToStaticMarkup(await EditTrackPage({ params: params("t1") }));
    expect(formTrack.canUpload).toBe(true);
  });

  it("tells the form an unverified producer cannot upload a cover", async () => {
    requireProducer.mockResolvedValue({ ...viewer, emailVerified: false });
    findFirst.mockResolvedValue({ id: "t1", title: "SOF-TEST Song", label: null, bpm: null, musicalKey: null, isExclusive: false, genres: [] });
    renderToStaticMarkup(await EditTrackPage({ params: params("t1") }));
    expect(formTrack.canUpload).toBe(false);
  });
});

describe("uploadFile", () => {
  class FakeXhr {
    static last: FakeXhr;
    method = "";
    url = "";
    headers: Record<string, string> = {};
    body: unknown;
    status = 0;
    upload: { onprogress?: (event: { loaded: number; total: number }) => void } = {};
    onload?: () => void;
    onerror?: () => void;
    open(method: string, url: string) {
      this.method = method;
      this.url = url;
    }
    setRequestHeader(name: string, value: string) {
      this.headers[name] = value;
    }
    send(body: unknown) {
      this.body = body;
      FakeXhr.last = this;
    }
  }

  beforeEach(() => vi.stubGlobal("XMLHttpRequest", FakeXhr));
  afterEach(() => vi.unstubAllGlobals());

  it("PUTs the raw file with its content type and reports progress", async () => {
    const file = new File(["SOF-TEST"], "song.mp3");
    const progress: number[] = [];
    const sent = uploadFile("https://storage.invalid/up", file, "audio/mpeg", (percent) => progress.push(percent));
    const xhr = FakeXhr.last;
    xhr.upload.onprogress?.({ loaded: 4, total: 8 });
    xhr.status = 201;
    xhr.onload?.();
    await expect(sent).resolves.toBeUndefined();
    expect(xhr.method).toBe("PUT");
    expect(xhr.url).toBe("https://storage.invalid/up");
    expect(xhr.headers["Content-Type"]).toBe("audio/mpeg");
    expect(xhr.body).toBe(file);
    expect(progress).toEqual([50]);
  });

  it.each([403, 500])("rejects on status %s", async (status) => {
    const sent = uploadFile("https://storage.invalid/up", new File(["x"], "a.png"), "image/png", () => {});
    FakeXhr.last.status = status;
    FakeXhr.last.onload?.();
    await expect(sent).rejects.toThrow();
  });

  it("rejects on a network error", async () => {
    const sent = uploadFile("https://storage.invalid/up", new File(["x"], "a.png"), "image/png", () => {});
    FakeXhr.last.onerror?.();
    await expect(sent).rejects.toThrow();
  });
});

describe("fileProblem", () => {
  it("accepts no file, and an allowed type and size", () => {
    expect(fileProblem(null, "audio")).toBeUndefined();
    expect(fileProblem(new File(["ID3"], "a.mp3"), "audio")).toBeUndefined();
    expect(fileProblem(new File(["x"], "c.JPEG"), "cover")).toBeUndefined();
  });

  it("refuses a chosen 0-byte file, for audio and for a cover", () => {
    expect(fileProblem(new File([], "empty.mp3"), "audio")).toBe("Choose an MP3, WAV or FLAC file of up to 50 MB.");
    expect(fileProblem(new File([], "empty.png"), "cover")).toBe("Choose a JPG, PNG or WebP image of up to 5 MB.");
  });

  it("refuses a wrong type or a file over the limit", () => {
    expect(fileProblem(new File(["x"], "notes.txt"), "audio")).toBe("Choose an MP3, WAV or FLAC file of up to 50 MB.");
    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], "big.png", { type: "image/png" });
    expect(fileProblem(big, "cover")).toBe("Choose a JPG, PNG or WebP image of up to 5 MB.");
  });
});
