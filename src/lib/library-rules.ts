import { z } from "zod";

export const MAX_PLAYLISTS = 100;
/** Hidden tracks count too: they are still in the playlist. */
export const MAX_PLAYLIST_TRACKS = 200;
export const MAX_NAME = 60;

export const rowId = z.string().regex(/^[\w-]{1,64}$/);

/** The note for saved tracks that are not public now. It gives the number only, never a title. */
export function unavailableNote(count: number): string | null {
  if (count < 1) return null;
  return count === 1 ? "1 track is unavailable right now." : `${count} tracks are unavailable right now.`;
}
