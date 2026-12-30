import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TrackForm } from "@/components/tracks/track-form";
import { prisma } from "@/lib/db";
import { getGenres } from "@/lib/genres";
import { canUpload } from "@/lib/permissions";
import { requireProducer } from "@/lib/session";

export const metadata: Metadata = { title: "Edit track" };

export default async function EditTrackPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireProducer();
  const { id } = await params;
  // Another producer's track and a track an admin removed both look missing.
  const track = await prisma.track.findFirst({
    where: { id, producerId: viewer.id, status: { not: "REMOVED" } },
    include: { genres: { select: { id: true } } },
  });
  if (!track) notFound();
  const genres = await getGenres();

  return (
    <div className="space-y-6">
      <Link href="/studio" className="text-sm text-dim underline-offset-4 hover:underline">
        Back to my tracks
      </Link>
      <section className="rounded-lg border border-pink bg-surface p-6 shadow-md">
        <h1 className="text-2xl font-bold text-white">Edit track</h1>
        <TrackForm
          genres={genres}
          canUpload={canUpload(viewer)}
          track={{
            id: track.id,
            title: track.title,
            label: track.label ?? "",
            bpm: track.bpm === null ? "" : String(track.bpm),
            musicalKey: track.musicalKey ?? "",
            isExclusive: track.isExclusive,
            genreIds: track.genres.map((genre) => genre.id),
          }}
        />
      </section>
    </div>
  );
}
