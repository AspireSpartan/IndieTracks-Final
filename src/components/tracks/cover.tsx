import { Music } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A track's cover. Without one, or when it fails to load, stand-in artwork shows:
 * the same track always gets the same color.
 */
export function Cover({ id, className, src }: { id: string; className?: string; src?: string | null }) {
  // Multiplying by 137 spreads out ids that differ by one character.
  const hue = ([...id].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 360, 7) * 137) % 360;
  return (
    <div
      aria-hidden
      className={cn("relative flex items-center justify-center overflow-hidden", className)}
      style={{ background: `linear-gradient(135deg, hsl(${hue} 55% 38%), hsl(${(hue + 50) % 360} 60% 14%))` }}
    >
      <Music className="size-1/4 text-white/60" />
      {src && (
        // The key drops the last track's picture at once when the player moves to another track.
        // eslint-disable-next-line @next/next/no-img-element -- the image optimizer sends no session cookie, so drafts would fail
        <img key={src} src={src} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
      )}
    </div>
  );
}
