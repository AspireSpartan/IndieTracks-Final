import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { TrackList } from "@/components/library/track-list";
import { getAllTimeChart, getRecentChart } from "@/lib/charts";

export const metadata: Metadata = { title: "Top Charts" };

type Props = {
  searchParams: Promise<{ period?: string | string[] }>;
};

const TABS = [
  { label: "All time", href: "/charts", period: "all" },
  { label: "This month", href: "/charts?period=month", period: "month" },
] as const;

// Open to everyone. An unknown or repeated period shows All time.
export default async function ChartsPage({ searchParams }: Props) {
  await connection(); // Plays arrive all day, so read the chart on each request.
  const { period } = await searchParams;
  const month = period === "month";

  const tracks = month ? await getRecentChart(30) : await getAllTimeChart();
  const description = month
    ? "The 50 most played tracks of the last 30 days."
    : "The 50 most played tracks of all time.";

  return (
    <main className="mx-auto w-full max-w-350 p-4 sm:p-8">
      <h1 className="mb-4 text-2xl font-semibold">Top Charts</h1>
      <nav aria-label="Chart period" className="mb-4">
        <ul className="flex gap-6 text-soft">
          {TABS.map((tab) => {
            const current = tab.period === (month ? "month" : "all");
            return (
              <li key={tab.href}>
                <Link
                  href={tab.href}
                  aria-current={current ? "page" : undefined}
                  className="hover:text-white aria-[current=page]:font-semibold aria-[current=page]:text-brand"
                >
                  {tab.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <p className="mb-6 text-dim">{description}</p>
      <TrackList
        tracks={tracks}
        unavailable={0}
        ranked
        empty={month ? "No plays in the last 30 days." : "No plays yet."}
      />
    </main>
  );
}
