/** Parses an HTTP Range header. Returns null for "send everything" and "invalid" for a 416 reply. */
export function parseRange(header: string | null, size: number): { start: number; end: number } | null | "invalid" {
  const match = header && /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return null;
  const [, from, to] = match;
  // "bytes=-500" means the last 500 bytes.
  const start = from ? Number(from) : Math.max(0, size - Number(to));
  const end = from && to ? Math.min(Number(to), size - 1) : size - 1;
  return start >= size || start > end ? "invalid" : { start, end };
}
