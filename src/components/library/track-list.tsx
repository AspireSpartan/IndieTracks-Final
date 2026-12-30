import { ArtistLink } from "@/components/artists/artist-link";
import type { ReactNode } from "react";
import { Cover } from "@/components/tracks/cover";
import { PlayButton } from "@/components/player/play-button";
import { unavailableNote } from "@/lib/library-rules";
import type { TrackCardData } from "@/lib/tracks";
import { AddToPlaylistButton } from "./add-to-playlist-button";
import { FavoriteButton } from "./favorite-button";
import { KeepRowFocus } from "./keep-row-focus";

/**
 * Rows of tracks: saved tracks, the charts and album pages. Play queues the visible rows. Hidden tracks appear only as a count, never by title.
 * `controls` adds page-specific buttons after the shared ones. `ranked` shows a rank number before each cover.
 */
export function TrackList({
  tracks,
  unavailable,
  empty,
  controls,
  ranked = false,
}: {
  tracks: TrackCardData[];
  unavailable: number;
  empty: string;
  controls?: (track: TrackCardData, index: number) => ReactNode;
  ranked?: boolean;
}) {
  const note = unavailableNote(unavailable);
  return (
    <KeepRowFocus>
      {tracks.length === 0 && unavailable === 0 && <p className="rounded-lg bg-surface p-6 text-dim">{empty}</p>}
      {tracks.length > 0 && (
        <ol className="divide-y divide-white/10 rounded-lg bg-surface px-4">
          {tracks.map((track, index) => (
            <li key={track.id} data-row={track.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
              {ranked && <span className="w-7 shrink-0 text-right text-dim">{index + 1}.</span>}
              <div className="relative size-12 shrink-0 overflow-hidden rounded">
                <Cover id={track.id} src={track.coverUrl} className="absolute inset-0" />
              </div>
              {/* A minimum width makes the row wrap the buttons below the title on narrow screens. */}
              <div className="min-w-40 flex-1">
                <p className="truncate font-semibold">{track.title}</p>
                <p className="truncate text-sm text-dim">
                  <ArtistLink id={track.artistId} name={track.artist} />
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <PlayButton track={track} queue={tracks} small />
                <FavoriteButton track={track} />
                <AddToPlaylistButton track={track} />
                {controls?.(track, index)}
              </div>
            </li>
          ))}
        </ol>
      )}
      {note && <p className="mt-4 text-sm text-dim">{note}</p>}
    </KeepRowFocus>
  );
}
