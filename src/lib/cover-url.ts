/** The version changes with the file, so a new cover shows at once. */
function versioned(address: string, coverPath: string) {
  const fileName = coverPath.slice(coverPath.lastIndexOf("/") + 1);
  const version = fileName.replace(/\.[^.]*$/, "").slice(-8);
  return `${address}?v=${encodeURIComponent(version)}`;
}

/** Where the browser loads a track's cover, or null. */
export function coverUrl({ id, coverPath }: { id: string; coverPath: string | null }) {
  return coverPath ? versioned(`/api/tracks/${encodeURIComponent(id)}/cover`, coverPath) : null;
}

/** Where the browser loads an artist's picture, or null. */
export function pictureUrl({ id, picturePath }: { id: string; picturePath: string | null }) {
  return picturePath ? versioned(`/api/artists/${encodeURIComponent(id)}/picture`, picturePath) : null;
}

/** The album's own cover, else that of the first of the given tracks that has one, else null. */
export function albumCover(
  album: { id: string; coverPath: string | null },
  tracks: { id: string; coverPath: string | null }[],
) {
  if (album.coverPath) return versioned(`/api/albums/${encodeURIComponent(album.id)}/cover`, album.coverPath);
  const track = tracks.find((each) => each.coverPath);
  return track ? coverUrl(track) : null;
}
