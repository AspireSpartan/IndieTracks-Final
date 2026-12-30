import { ArtistLink } from "@/components/artists/artist-link";
import { AddToPlaylistButton } from "@/components/library/add-to-playlist-button";
import { FavoriteButton } from "@/components/library/favorite-button";
import { PlayButton } from "@/components/player/play-button";
import type { TrackCardData } from "@/lib/tracks";
import { Cover } from "./cover";

/** One track in a grid. `heading` is the level of the title: h3 under a page heading, h2 when the card is the page's main content. */
export function TrackCard({ track, queue, heading = "h3" }: { track: TrackCardData; queue: TrackCardData[]; heading?: "h2" | "h3" }) {
  const Heading = heading;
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
        <Heading className="truncate text-sm font-semibold">{track.title}</Heading>
        <p className="truncate text-sm text-dim">
          <ArtistLink id={track.artistId} name={track.artist} />
        </p>
        <div className="mt-2 flex items-center gap-1">
          <FavoriteButton track={track} />
          <AddToPlaylistButton track={track} />
        </div>
        {track.label && <p className="mt-1 truncate text-xs text-dim">{track.label}</p>}
      </div>
    </li>
  );
}
