"use client";

import { setAlbumCover } from "@/actions/album-covers";
import { ImageUploadForm } from "@/components/tracks/image-upload-form";

/** Uploads a cover for the album, or replaces it. `hasCover` says whether the album has an uploaded cover now. */
export function AlbumCoverForm({ albumId, hasCover }: { albumId: string; hasCover: boolean }) {
  return (
    <ImageUploadForm
      id={albumId}
      hasImage={hasCover}
      label="Album cover (optional)"
      noun="cover"
      save={(coverPath) => setAlbumCover({ albumId, coverPath })}
    />
  );
}
