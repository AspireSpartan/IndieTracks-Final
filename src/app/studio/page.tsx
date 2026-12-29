import type { Metadata } from "next";
import { ProducerApplication } from "@/components/auth/producer-application";
import { DataTable, Status } from "@/components/ui/table";
import { prisma } from "@/lib/db";
import { canPublish, isAdmin } from "@/lib/permissions";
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

  return <TrackTable tracks={await findTracks(viewer.id)} />;
}

function findTracks(producerId: string) {
  return prisma.track.findMany({ where: { producerId }, orderBy: { createdAt: "desc" } });
}

function TrackTable({ tracks, heading }: { tracks: Awaited<ReturnType<typeof findTracks>>; heading?: "h2" }) {
  return (
    <DataTable title="My tracks" heading={heading} columns={["Title", "Status", "Plays", "Added"]} empty="You have no tracks yet.">
      {tracks.map((track) => (
        <tr key={track.id}>
          <td className="text-white">{track.title}</td>
          <td><Status value={track.status} /></td>
          <td>{track.playCount.toLocaleString("en")}</td>
          <td>{track.createdAt.toLocaleDateString("en")}</td>
        </tr>
      ))}
    </DataTable>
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
