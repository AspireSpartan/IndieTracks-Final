import { Music } from "lucide-react";
import { cn } from "@/lib/utils";

/** Stand-in artwork: the same track always gets the same color. Replace it once cover uploads exist. */
export function Cover({ id, className }: { id: string; className?: string }) {
  // Multiplying by 137 spreads out ids that differ by one character.
  const hue = ([...id].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 360, 7) * 137) % 360;
  return (
    <div
      aria-hidden
      className={cn("flex items-center justify-center", className)}
      style={{ background: `linear-gradient(135deg, hsl(${hue} 55% 38%), hsl(${(hue + 50) % 360} 60% 14%))` }}
    >
      <Music className="size-1/4 text-white/60" />
    </div>
  );
}
