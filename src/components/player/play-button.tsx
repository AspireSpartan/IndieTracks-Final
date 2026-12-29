"use client";

import { Pause, Play } from "lucide-react";
import type { TrackCardData } from "@/lib/tracks";
import { cn } from "@/lib/utils";
import { usePlayer } from "./player";

export function PlayButton({ track, queue, small }: { track: TrackCardData; queue: TrackCardData[]; small?: boolean }) {
  const { current, playing, toggle } = usePlayer();
  const active = playing && current?.id === track.id;
  const Icon = active ? Pause : Play;
  return (
    <button
      type="button"
      onClick={() => toggle(track, queue)}
      aria-label={`${active ? "Pause" : "Play"} ${track.title}`}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-brand text-black shadow-lg hover:bg-brand-light",
        small ? "size-8" : "size-11",
      )}
    >
      <Icon aria-hidden className={cn("fill-current", small ? "size-4" : "size-5")} />
    </button>
  );
}
