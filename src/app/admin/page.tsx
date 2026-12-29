import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";

export default async function AdminDashboard() {
  await requireAdmin();
  const [users, pending, tracks, activity] = await Promise.all([
    prisma.user.count(),
    prisma.producerProfile.count({ where: { status: "PENDING" } }),
    prisma.track.count({ where: { status: "PUBLISHED" } }),
    prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 8, include: { actor: { select: { name: true } } } }),
  ]);
  const cards = [
    { label: "Total users", value: users, href: "/admin/users" },
    { label: "Producers to review", value: pending, href: "/admin/producers" },
    { label: "Published tracks", value: tracks, href: "/admin/tracks" },
  ];

  return (
    <>
      <h1 className="mb-6 text-2xl font-bold text-white sm:text-3xl">Dashboard</h1>
      <div className="grid gap-6 md:grid-cols-3">
        {cards.map((card) => (
          <Link key={card.href} href={card.href} className="rounded-lg border border-pink bg-surface p-6 shadow-md hover:bg-white/5">
            <h2 className="mb-4 text-xl font-semibold text-white">{card.label}</h2>
            <p className="text-5xl font-bold text-brand">{card.value.toLocaleString("en")}</p>
          </Link>
        ))}
        <section className="rounded-lg border border-pink bg-surface p-6 shadow-md md:col-span-3">
          <h2 className="mb-4 text-xl font-semibold text-white">Recent admin activity</h2>
          {activity.length === 0 && <p className="text-dim">Nothing yet. Approvals, suspensions and track changes appear here.</p>}
          <ul className="space-y-2">
            {activity.map((entry) => (
              <li key={entry.id}>
                <span className="text-brand">{entry.action}</span> by {entry.actor?.name ?? "command line"} on{" "}
                {entry.createdAt.toLocaleString("en", { dateStyle: "medium", timeStyle: "short" })}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
