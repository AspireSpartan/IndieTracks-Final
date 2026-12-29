import type { Metadata } from "next";
import { connection } from "next/server";
import { AddToPlaylistButton } from "@/components/library/add-to-playlist-button";
import { FavoriteButton } from "@/components/library/favorite-button";
import { LibraryNav } from "@/components/library/library-nav";
import { Cover } from "@/components/tracks/cover";
import { PlayButton } from "@/components/player/play-button";
import { getHomeTracks, type TrackCardData } from "@/lib/tracks";

export const metadata: Metadata = { title: "Home" };

export default async function HomePage() {
  await connection(); // Always read current tracks, never a copy saved at build time.
  const { featured, releases, top } = await getHomeTracks();

  return (
    <div className="relative">
      <div aria-hidden className="pointer-events-none fixed left-1/2 top-1/2 h-72 w-md max-w-[80vw] -translate-x-1/2 -translate-y-1/2">
        <div className="absolute -left-12 -top-24 size-60 animate-float rounded-full bg-linear-to-br from-orb-from to-orb-to opacity-80" />
        <div className="absolute -bottom-10 -right-24 size-48 animate-float rounded-full bg-linear-to-br from-orb-from to-orb-to opacity-80 [animation-delay:2s]" />
      </div>

      <div className="relative mx-auto grid max-w-350 gap-8 p-4 sm:p-8 lg:grid-cols-[200px_1fr_250px]">
        <aside className="order-last h-fit rounded-lg bg-surface p-4 shadow-lg lg:order-0">
          <h2 className="mb-4 text-lg font-bold uppercase text-brand">Indie Tracks</h2>
          <LibraryNav />
        </aside>

        <main className="min-w-0">
          <h1 className="mb-4 text-2xl font-semibold">New on Indie Tracks</h1>
          {releases.length === 0 && (
            <p className="rounded-lg bg-surface p-6 text-dim">No tracks yet. New releases will show up here.</p>
          )}
          {featured.length > 0 && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[2fr_1fr] sm:grid-rows-3">
              {featured.map((track, index) => (
                <div
                  key={track.id}
                  className={`relative overflow-hidden rounded-lg ${index === 0 ? "aspect-square sm:row-span-3 sm:aspect-auto sm:min-h-96" : "min-h-32"}`}
                >
                  <Cover id={track.id} src={track.coverUrl} className="absolute inset-0" />
                  <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-linear-to-t from-black/80 to-transparent p-4 pt-10">
                    <div className="min-w-0">
                      <p className="truncate font-bold">{track.title}</p>
                      <p className="truncate text-sm text-soft">{track.artist}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <FavoriteButton track={track} />
                      <AddToPlaylistButton track={track} />
                      <PlayButton track={track} queue={featured} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          {releases.length > 0 && (
            <>
              <h2 className="mb-4 mt-10 text-2xl font-semibold">More Releases</h2>
              <ul className="grid grid-cols-2 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))]">
                {releases.map((track) => (
                  <TrackCard key={track.id} track={track} queue={releases} />
                ))}
              </ul>
            </>
          )}
        </main>

        <aside className="h-fit min-w-0 rounded-lg bg-surface p-4 shadow-lg">
          <h2 className="mb-4 text-2xl font-semibold">Indie Tracks Top 10</h2>
          <ol className="space-y-3">
            {top.map((track, index) => (
              <li key={track.id} className="flex items-center gap-3">
                <span className="w-5 shrink-0 text-dim">{index + 1}.</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-brand">{track.title}</p>
                  <p className="truncate text-sm text-dim">{track.artist}</p>
                  <div className="mt-1 flex items-center gap-1">
                    <FavoriteButton track={track} />
                    <AddToPlaylistButton track={track} />
                  </div>
                </div>
                <PlayButton track={track} queue={top} small />
              </li>
            ))}
          </ol>
        </aside>
      </div>
    </div>
  );
}

function TrackCard({ track, queue }: { track: TrackCardData; queue: TrackCardData[] }) {
  return (
    <li className="overflow-hidden rounded-lg bg-surface shadow-lg transition-transform hover:-translate-y-1">
      <div className="relative aspect-square">
        <Cover id={track.id} src={track.coverUrl} className="absolute inset-0" />
        {track.isExclusive && (
          <span className="absolute left-0 top-2 rounded-r bg-brand px-2 py-1 text-xs font-bold uppercase text-black">Exclusive</span>
        )}
        <div className="absolute bottom-2 right-2">
          <PlayButton track={track} queue={queue} />
        </div>
      </div>
      <div className="p-3">
        <h3 className="truncate text-sm font-semibold">{track.title}</h3>
        <p className="truncate text-sm text-dim">{track.artist}</p>
        <div className="mt-2 flex items-center gap-1">
          <FavoriteButton track={track} />
          <AddToPlaylistButton track={track} />
        </div>
        {track.label && <p className="mt-1 truncate text-xs text-dim">{track.label}</p>}
      </div>
    </li>
  );
}
