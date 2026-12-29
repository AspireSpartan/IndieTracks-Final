/** Where the browser loads a track's cover, or null. The version changes with the file, so a new cover shows at once. */
export function coverUrl({ id, coverPath }: { id: string; coverPath: string | null }) {
  if (!coverPath) return null;
  const fileName = coverPath.slice(coverPath.lastIndexOf("/") + 1);
  const version = fileName.replace(/\.[^.]*$/, "").slice(-8);
  return `/api/tracks/${encodeURIComponent(id)}/cover?v=${encodeURIComponent(version)}`;
}
