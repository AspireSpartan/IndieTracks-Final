import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { removeAlbumCover } from "@/actions/album-covers";
import { changeAlbum, changeAlbumTrack } from "@/actions/albums";
import { AlbumCoverForm } from "@/components/albums/album-cover-form";
import { AlbumTitleForm } from "@/components/albums/album-title-form";
import { Cover } from "@/components/tracks/cover";
import { KeepRowFocus } from "@/components/library/keep-row-focus";
import { ActionButton } from "@/components/ui/action-button";
import { Status } from "@/components/ui/table";
import { MAX_ALBUM_TRACKS } from "@/lib/album-rules";
import { albumCover } from "@/lib/cover-url";
import { prisma } from "@/lib/db";
import { canUpload } from "@/lib/permissions";
import { requireProducer } from "@/lib/session";

export const metadata: Metadata = { title: "Edit album" };

export default async function EditAlbumPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireProducer();
  const { id } = await params;
  // Another producer's album and an album an admin removed both look missing.
  const album = await prisma.album.findFirst({
    where: { id, producerId: viewer.id, status: { not: "REMOVED" } },
    include: {
      items: {
        orderBy: { position: "asc" },
        select: { track: { select: { id: true, title: true, status: true, coverPath: true } } },
      },
    },
  });
  if (!album) notFound();
  const available = await prisma.track.findMany({
    where: { producerId: viewer.id, status: { not: "REMOVED" }, albumItem: null },
    orderBy: { createdAt: "desc" },
    select: { id: true, title: true },
  });

  const tracks = album.items.map((item) => item.track);
  const publishedTracks = tracks.filter((track) => track.status === "PUBLISHED");
  const hasPublished = publishedTracks.length > 0;
  const full = tracks.length >= MAX_ALBUM_TRACKS;
  const verified = canUpload(viewer);

  return (
    <div className="space-y-6">
      <Link href="/studio/albums" className="text-sm text-dim underline-offset-4 hover:underline">
        Back to my albums
      </Link>

      <section className="rounded-lg border border-pink bg-surface p-6 shadow-md">
        <h1 className="wrap-anywhere text-2xl font-bold text-white">{album.title}</h1>
        <p className="mt-1 text-dim">
          Status <Status value={album.status} />
        </p>
        <div className="mt-6">
          <AlbumTitleForm album={{ id: album.id, title: album.title }} />
        </div>
      </section>

      <section className="grid gap-4 rounded-lg bg-surface p-6">
        <h2 className="text-lg font-semibold text-white">Cover</h2>
        <div className="flex flex-wrap items-start gap-6">
          <Cover id={album.id} src={albumCover(album, publishedTracks)} className="size-40 shrink-0 rounded" />
          <div className="grid max-w-sm gap-4">
            {verified ? (
              <AlbumCoverForm albumId={album.id} hasCover={album.coverPath !== null} />
            ) : (
              <p className="text-dim">Verify your email to publish</p>
            )}
            {album.coverPath && (
              <div>
                <ActionButton
                  action={removeAlbumCover}
                  values={{ albumId: album.id }}
                  danger
                  confirm="Remove the uploaded cover?"
                >
                  Remove uploaded cover
                </ActionButton>
              </div>
            )}
          </div>
        </div>
        <p className="text-sm text-dim">Without an upload, the album shows the cover of its first published track that has one.</p>
      </section>

      <section className="grid gap-4 rounded-lg bg-surface p-6">
        <h2 className="text-lg font-semibold text-white">Tracks on this album</h2>
        <KeepRowFocus>
          {tracks.length === 0 ? (
            <p className="text-dim">No tracks yet. Add one below.</p>
          ) : (
            <ol className="divide-y">
              {tracks.map((track, index) => {
                if (track.status === "REMOVED") {
                  return (
                    <li key={track.id} data-row={track.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <span className="wrap-anywhere text-dim">{track.title}</span>
                      <span className="text-dim">Removed by an admin</span>
                    </li>
                  );
                }
                // Removed tracks keep their places, so a move skips past them to the next live track.
                const liveBefore = tracks.slice(0, index).some((other) => other.status !== "REMOVED");
                const liveAfter = tracks.slice(index + 1).some((other) => other.status !== "REMOVED");
                return (
                  <li key={track.id} data-row={track.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <span className="flex flex-wrap items-center gap-3">
                      <span className="wrap-anywhere text-white">{track.title}</span>
                      <Status value={track.status} />
                    </span>
                    <span className="flex items-center gap-2">
                      {liveBefore && (
                        <ActionButton action={changeAlbumTrack} values={{ albumId: album.id, trackId: track.id, change: "up" }}>
                          <ArrowUp aria-hidden />
                          <span className="sr-only">{`Move ${track.title} up`}</span>
                        </ActionButton>
                      )}
                      {liveAfter && (
                        <ActionButton action={changeAlbumTrack} values={{ albumId: album.id, trackId: track.id, change: "down" }}>
                          <ArrowDown aria-hidden />
                          <span className="sr-only">{`Move ${track.title} down`}</span>
                        </ActionButton>
                      )}
                      <ActionButton action={changeAlbumTrack} values={{ albumId: album.id, trackId: track.id, change: "remove" }}>
                        <X aria-hidden />
                        <span className="sr-only">{`Remove ${track.title} from album`}</span>
                      </ActionButton>
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </KeepRowFocus>
      </section>

      <section className="grid gap-4 rounded-lg bg-surface p-6">
        <h2 className="text-lg font-semibold text-white">Add a track</h2>
        <KeepRowFocus>
          {full ? (
            <p className="text-dim">This album is full.</p>
          ) : available.length === 0 ? (
            <p className="text-dim">All your tracks are on an album, or you have none yet.</p>
          ) : (
            <ul className="divide-y">
              {available.map((track) => (
                <li key={track.id} data-row={track.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span className="wrap-anywhere text-white">{track.title}</span>
                  <ActionButton action={changeAlbumTrack} values={{ albumId: album.id, trackId: track.id, change: "add" }}>
                    <Plus aria-hidden />
                    Add<span className="sr-only">{` ${track.title}`}</span>
                  </ActionButton>
                </li>
              ))}
            </ul>
          )}
        </KeepRowFocus>
      </section>

      <section className="grid gap-4 rounded-lg bg-surface p-6">
        <h2 className="text-lg font-semibold text-white">Publish</h2>
        {album.status === "DRAFT" && (
          <div className="flex flex-wrap items-center gap-3">
            {hasPublished && !verified ? (
              <p className="text-dim">Verify your email to publish</p>
            ) : hasPublished ? (
              <ActionButton action={changeAlbum} values={{ albumId: album.id, change: "publish" }}>
                Publish
              </ActionButton>
            ) : (
              <p className="text-dim">Publish at least one of its tracks first.</p>
            )}
            <ActionButton
              action={changeAlbum}
              values={{ albumId: album.id, change: "delete" }}
              danger
              confirm="Delete this album? Its tracks stay in My tracks."
            >
              Delete
            </ActionButton>
          </div>
        )}
        {album.status === "PUBLISHED" && (
          <div className="grid gap-3">
            <div>
              <ActionButton action={changeAlbum} values={{ albumId: album.id, change: "unpublish" }}>
                Move to draft
              </ActionButton>
            </div>
            {!hasPublished && <p className="text-dim">Hidden from listeners until one of its tracks is published.</p>}
          </div>
        )}
        <p className="text-sm text-dim">
          Only published tracks appear to listeners. Publish tracks one by one in <Link href="/studio" className="underline-offset-4 hover:underline">My tracks</Link>.
        </p>
      </section>
    </div>
  );
}
