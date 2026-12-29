import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { changePlaylist, changePlaylistTrack } from "@/actions/playlists";
import { CopyLinkButton } from "@/components/library/copy-link-button";
import { PlaylistNameForm } from "@/components/library/playlist-name-form";
import { TrackList } from "@/components/library/track-list";
import { ActionButton } from "@/components/ui/action-button";
import { findPlaylist } from "@/lib/library";

// A shared playlist is for people with the link, so search engines are asked to skip it, private or not.
type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const playlist = await findPlaylist(id);
  return { title: playlist ? playlist.name : "Playlist", robots: { index: false } };
}

// Open to everyone, so no requireViewer here: findPlaylist decides what this request may see.
export default async function PlaylistPage({ params }: Props) {
  const { id } = await params;
  const playlist = await findPlaylist(id);
  if (!playlist) notFound();

  const { tracks, unavailable, isOwner } = playlist;
  const empty = isOwner ? "No tracks yet. Use Add to playlist on any track." : "No tracks yet.";

  return (
    <div className="grid grid-cols-1 gap-8">
      <header className="wrap-anywhere">
        <h1 className="text-2xl font-semibold">{playlist.name}</h1>
        <p className="mt-1 text-dim">
          By {playlist.ownerName} · {tracks.length} {tracks.length === 1 ? "track" : "tracks"}
        </p>
      </header>

      <TrackList
        tracks={tracks}
        unavailable={unavailable}
        empty={empty}
        controls={
          isOwner
            ? (track, index) => (
                <>
                  {index > 0 && (
                    <ActionButton action={changePlaylistTrack} values={{ playlistId: playlist.id, trackId: track.id, change: "up" }}>
                      <ArrowUp aria-hidden />
                      <span className="sr-only">Move {track.title} up</span>
                    </ActionButton>
                  )}
                  {index < tracks.length - 1 && (
                    <ActionButton action={changePlaylistTrack} values={{ playlistId: playlist.id, trackId: track.id, change: "down" }}>
                      <ArrowDown aria-hidden />
                      <span className="sr-only">Move {track.title} down</span>
                    </ActionButton>
                  )}
                  <ActionButton action={changePlaylistTrack} values={{ playlistId: playlist.id, trackId: track.id, change: "remove" }}>
                    <X aria-hidden />
                    <span className="sr-only">Remove {track.title} from playlist</span>
                  </ActionButton>
                </>
              )
            : undefined
        }
      />

      {isOwner && (
        <section className="grid max-w-xl gap-6 rounded-lg bg-surface p-6">
          <h2 className="text-lg font-semibold">Playlist settings</h2>
          <PlaylistNameForm playlist={{ id: playlist.id, name: playlist.name }} />

          <div className="grid gap-3">
            <p className="text-sm text-dim">
              {playlist.isPublic
                ? "Anyone with the link can open this playlist and see your account name."
                : "Only you can open this playlist."}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <ActionButton action={changePlaylist} values={{ playlistId: playlist.id, change: playlist.isPublic ? "unshare" : "share" }}>
                {playlist.isPublic ? "Make private" : "Make public"}
              </ActionButton>
              {playlist.isPublic && <CopyLinkButton />}
            </div>
          </div>

          <div>
            <ActionButton
              action={changePlaylist}
              values={{ playlistId: playlist.id, change: "delete" }}
              danger
              confirm="Delete this playlist? This can't be undone."
            >
              Delete
            </ActionButton>
          </div>
        </section>
      )}
    </div>
  );
}
