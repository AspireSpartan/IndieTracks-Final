import { secondsNeeded } from "@/lib/play-rules";

/** What the player has heard of one track on one day. Kept in a ref, not in state. */
export type Listening = {
  trackId: string;
  /** Seconds of real playback so far today. */
  heard: number;
  /** Last playback position seen, or null when the next position adds nothing. */
  last: number | null;
  /** The day (YYYY-MM-DD, Manila) that `heard` belongs to. */
  day: string;
  /** True once this day's play has been reported. */
  counted: boolean;
};

export type Position = { currentTime: number; duration: number; seeking: boolean };

export function startListening(trackId: string): Listening {
  return { trackId, heard: 0, last: null, day: "", counted: false };
}

/** A seek or a new track: the next position is a jump, so it adds nothing. */
export function skip(listening: Listening) {
  listening.last = null;
}

/**
 * Adds the time since the last position and returns true once, when the play becomes due.
 * Only forward steps while not seeking count; repeats and jumps add nothing.
 */
export function hear(listening: Listening, position: Position, today: string): boolean {
  if (listening.day !== today) {
    listening.day = today;
    listening.heard = 0;
    listening.counted = false;
    listening.last = null;
  }

  const previous = listening.last;
  listening.last = position.currentTime;
  if (!position.seeking && previous !== null) {
    const step = position.currentTime - previous;
    if (step > 0) listening.heard += step;
  }

  // An unknown length (0 or NaN) is never due: the track has not loaded yet.
  if (listening.counted || !(position.duration > 0)) return false;
  if (listening.heard < secondsNeeded(position.duration)) return false;
  listening.counted = true;
  return true;
}
