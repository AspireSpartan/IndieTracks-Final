import type { Metadata } from "next";
import { ProducerApplication } from "@/components/auth/producer-application";
import { DataTable, Status } from "@/components/ui/table";
import { prisma } from "@/lib/db";
import { canApplyAsProducer, canPublish } from "@/lib/permissions";
import { requireViewer } from "@/lib/session";

export const metadata: Metadata = { title: "Studio" };

export default async function StudioPage() {
  const viewer = await requireViewer();
  const profile = viewer.producerProfile;

  if (!canPublish(viewer)) {
    // An admin account can hold an approved profile, so "approved" always reaches the table below.
    if (profile?.status === "PENDING") {
      return (
        <Notice title="Application under review">
          An admin is reviewing {profile.artistName}. You can keep listening, and the studio unlocks once you are approved.
        </Notice>
      );
    }
    if (!canApplyAsProducer(viewer)) {
      return <Notice title="Admin accounts can't apply">To publish your own tracks, use a separate account.</Notice>;
    }
    return (
      <Notice title={profile ? "Application not approved" : "Become a producer"}>
        {profile ? "You can update your artist name and apply again." : "Apply to share your own tracks. An admin reviews every application."}
        <ProducerApplication artistName={profile?.artistName} />
      </Notice>
    );
  }

  const tracks = await prisma.track.findMany({ where: { producerId: viewer.id }, orderBy: { createdAt: "desc" } });
  return (
    <DataTable title="My tracks" columns={["Title", "Status", "Plays", "Added"]} empty="You have no tracks yet.">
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
