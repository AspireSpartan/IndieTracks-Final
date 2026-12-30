/**
 * Tells the server that a listen counted. A 202 means the listener cookie was just set,
 * so one more request makes the play count. Failures are silent: the listener hears nothing.
 */
export async function reportPlay(trackId: string): Promise<void> {
  const url = `/api/tracks/${encodeURIComponent(trackId)}/play`;
  try {
    const first = await fetch(url, { method: "POST", keepalive: true });
    if (first.status === 202) await fetch(url, { method: "POST", keepalive: true });
  } catch {
    // Offline or blocked: this listen is simply not counted.
  }
}
