// When a play counts. No server-only code: the player imports this too.

const LISTEN_SECONDS = 30;

/** The date in the Philippines, as YYYY-MM-DD. One play per listener and track counts each such day. */
export function playDay(now: Date): string {
  // The Canadian English date format is YYYY-MM-DD.
  return now.toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
}

/** Seconds of listening before a play counts. A short track needs 90% of its length. */
export function secondsNeeded(duration: number): number {
  // An unknown length gives NaN, which no listening time ever reaches.
  return Math.min(LISTEN_SECONDS, duration * 0.9);
}
