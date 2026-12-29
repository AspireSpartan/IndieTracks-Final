/** Position after moving `step` places from `index`, wrapping at both ends. */
export const move = (index: number, step: number, length: number) => (length === 0 ? 0 : (index + step + length) % length);

export function formatTime(seconds: number) {
  if (!Number.isFinite(seconds)) return "00:00";
  const pad = (n: number) => String(Math.floor(n)).padStart(2, "0");
  return `${pad(seconds / 60)}:${pad(seconds % 60)}`;
}
