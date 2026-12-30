import Link from "next/link";
import { ArtistLink } from "@/components/artists/artist-link";
import { Cover } from "@/components/tracks/cover";
import type { AlbumCardData } from "@/lib/albums";

export function trackCountText(count: number): string {
  return count === 1 ? "1 track" : `${count} tracks`;
}

/**
 * One album in a grid. The whole card opens the album: only the title is the album link, and its overlay covers the card.
 * The artist link sits above that overlay, so a link is never inside another link. `heading` is h3 under a section heading.
 * The title's focus ring is on the overlay: around the text it would be cut off by the truncated heading.
 */
export function AlbumCard({ album, heading = "h2" }: { album: AlbumCardData; heading?: "h2" | "h3" }) {
  const Heading = heading;
  return (
    <li className="relative overflow-hidden rounded-lg bg-surface shadow-lg transition-transform hover:-translate-y-1">
      <div className="relative aspect-square">
        <Cover id={album.id} src={album.coverUrl} className="absolute inset-0" />
      </div>
      <div className="p-3">
        <Heading className="truncate text-sm font-semibold">
          <Link
            href={`/albums/${album.id}`}
            className="after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-brand"
          >
            {album.title}
          </Link>
        </Heading>
        <p className="truncate text-sm text-dim">
          <ArtistLink id={album.artistId} name={album.artist} className="relative z-10" />
        </p>
        <p className="mt-1 text-xs text-dim">{trackCountText(album.trackCount)}</p>
      </div>
    </li>
  );
}
