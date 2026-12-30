import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { TrackForm } from "@/components/tracks/track-form";
import { getGenres } from "@/lib/genres";
import { canUpload } from "@/lib/permissions";
import { requireProducer } from "@/lib/session";

export const metadata: Metadata = { title: "Upload a track" };

export default async function UploadPage() {
  const viewer = await requireProducer();
  if (!canUpload(viewer)) redirect("/studio");
  const genres = await getGenres();
  return (
    <div className="space-y-6">
      <Link href="/studio" className="text-sm text-dim underline-offset-4 hover:underline">
        Back to my tracks
      </Link>
      <section className="rounded-lg border border-pink bg-surface p-6 shadow-md">
        <h1 className="text-2xl font-bold text-white">Upload a track</h1>
        <p className="mt-3 text-dim">It is saved as a draft. Only publish music you have the rights to.</p>
        <TrackForm genres={genres} />
      </section>
    </div>
  );
}
