import type { Metadata } from "next";
import Link from "next/link";
import { changeMyTrack } from "@/actions/tracks";
import { ProducerApplication } from "@/components/auth/producer-application";
import { ActionButton } from "@/components/ui/action-button";
import { Button } from "@/components/ui/button";
import { DataTable, Status } from "@/components/ui/table";
import { prisma } from "@/lib/db";
import { canPublish, canUpload, isAdmin } from "@/lib/permissions";
import { requireViewer } from "@/lib/session";

export const metadata: Metadata = { title: "Studio" };

export default async function StudioPage() {
  const viewer = await requireViewer();
  const profile = viewer.producerProfile;

  if (isAdmin(viewer)) {
    // Admins can't publish, but tracks an admin added earlier stay public, so they are still listed.
    const tracks = await findTracks(viewer.id);
    return (
      <div className="space-y-6">
        <Notice title="Admin accounts can't publish">To publish your own tracks, use a separate account.</Notice>
        {tracks.length > 0 && <TrackTable tracks={tracks} heading="h2" />}
      </div>
    );
  }

  if (!canPublish(viewer)) {
    if (profile?.status === "PENDING") {
      return (
        <Notice title="Application under review">
          An admin is reviewing {profile.artistName}. You can keep listening, and the studio unlocks once you are approved.
        </Notice>
      );
    }
    return (
      <Notice title={profile ? "Application not approved" : "Become a producer"}>
        {profile ? "You can update your artist name and apply again." : "Apply to share your own tracks. An admin reviews every application."}
        <ProducerApplication artistName={profile?.artistName} />
      </Notice>
    );
  }

  const verified = canUpload(viewer);
  return (
    <div className="space-y-6">
      {verified && (
        <Button asChild>
          <Link href="/studio/upload">Upload a track</Link>
        </Button>
      )}
      <TrackTable tracks={await findTracks(viewer.id)} manage verified={verified} />
    </div>
  );
}

function findTracks(producerId: string) {
  return prisma.track.findMany({
    where: { producerId },
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { genres: true } } },
  });
}

function TrackTable({
  tracks,
  heading,
  manage,
  verified,
}: {
  tracks: Awaited<ReturnType<typeof findTracks>>;
  heading?: "h2";
  manage?: boolean;
  verified?: boolean;
}) {
  const columns = ["Title", "Status", "Plays", "Added", ...(manage ? ["Actions"] : [])];
  return (
    <DataTable title="My tracks" heading={heading} columns={columns} empty="You have no tracks yet.">
      {tracks.map((track) => (
        <tr key={track.id}>
          <td className="text-white">{track.title}</td>
          <td><Status value={track.status} /></td>
          <td>{track.playCount.toLocaleString("en")}</td>
          <td>{track.createdAt.toLocaleDateString("en")}</td>
          {manage && <td><TrackActions track={track} verified={verified} /></td>}
        </tr>
      ))}
    </DataTable>
  );
}

/** What a producer can do with one of their own tracks, by its status. The server checks the same rules. */
function TrackActions({
  track,
  verified,
}: {
  track: { id: string; title: string; status: string; _count: { genres: number } };
  verified?: boolean;
}) {
  if (track.status === "REMOVED") return <span className="text-dim">Removed by an admin</span>;
  const hasGenre = track._count.genres > 0;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button asChild size="sm" variant="secondary">
        <Link href={`/studio/tracks/${track.id}`} aria-label={`Edit ${track.title}`}>Edit</Link>
      </Button>
      {track.status === "DRAFT" && hasGenre && verified && (
        <ActionButton action={changeMyTrack} values={{ trackId: track.id, change: "publish" }}>
          Publish
        </ActionButton>
      )}
      {track.status === "DRAFT" && hasGenre && !verified && <span className="text-dim">Verify your email to publish</span>}
      {track.status === "DRAFT" && !hasGenre && <span className="text-dim">Add a genre to publish</span>}
      {track.status === "PUBLISHED" && (
        <ActionButton action={changeMyTrack} values={{ trackId: track.id, change: "unpublish" }}>
          Move to draft
        </ActionButton>
      )}
      {track.status === "DRAFT" && (
        <ActionButton
          action={changeMyTrack}
          values={{ trackId: track.id, change: "delete" }}
          danger
          confirm="Delete this draft? This can't be undone."
        >
          Delete
        </ActionButton>
      )}
    </div>
  );
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-pink bg-surface p-6 shadow-md">
      <h1 className="mb-3 text-2xl font-bold text-white">{title}</h1>
      <div>{children}</div>
    </section>
  );
}
