"use client";

import { setProfilePicture } from "@/actions/profile-picture";
import { ImageUploadForm } from "@/components/tracks/image-upload-form";

/** Uploads the producer's profile picture, or replaces it. `hasPicture` says whether one is in place now. */
export function PictureForm({ profileId, hasPicture }: { profileId: string; hasPicture: boolean }) {
  return (
    <ImageUploadForm
      id={profileId}
      hasImage={hasPicture}
      label="Profile picture (optional)"
      noun="picture"
      save={(coverPath) => setProfilePicture({ coverPath })}
    />
  );
}
