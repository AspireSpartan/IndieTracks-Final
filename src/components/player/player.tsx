"use client";

import { Pause, Play, Repeat, SkipBack, SkipForward, Volume2, VolumeX } from "lucide-react";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { FavoriteButton } from "@/components/library/favorite-button";
import { Cover } from "@/components/tracks/cover";
import { playDay } from "@/lib/play-rules";
import type { TrackCardData } from "@/lib/tracks";
import { cn } from "@/lib/utils";
import { hear, type Listening, skip, startListening } from "./listening";
import { formatTime, move } from "./queue";
import { reportPlay } from "./report-play";

type Player = {
  current?: TrackCardData;
  playing: boolean;
  /** Starts a track, or pauses and resumes it when it is already loaded. */
  toggle: (track: TrackCardData, queue: TrackCardData[]) => void;
};

const PlayerContext = createContext<Player | null>(null);

export function usePlayer() {
  const player = useContext(PlayerContext);
  if (!player) throw new Error("usePlayer must be used inside PlayerProvider");
  return player;
}

export function PlayerProvider({ children }: { children: React.ReactNode }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [queue, setQueue] = useState<TrackCardData[]>([]);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(false);
  const [repeat, setRepeat] = useState(false);
  const [failed, setFailed] = useState(false);
  const current = queue[index];
  const currentId = current?.id;
  const listening = useRef<Listening | null>(null);

  useEffect(() => {
    if (!currentId || !audio.current) return;
    listening.current = startListening(currentId);
    audio.current.src = `/api/tracks/${encodeURIComponent(currentId)}/stream`;
    // Rejects when the browser blocks autoplay or another track replaces this one. The pause event updates the button.
    audio.current.play().catch(() => undefined);
  }, [currentId]);

  function playPause() {
    if (!current || !audio.current) return;
    if (audio.current.paused) audio.current.play().catch(() => undefined);
    else audio.current.pause();
  }

  function goTo(nextIndex: number, nextQueue = queue) {
    const isSameTrack = nextQueue[nextIndex]?.id === currentId;
    setQueue(nextQueue);
    setIndex(nextIndex);
    setFailed(false);
    if (isSameTrack && audio.current) {
      audio.current.currentTime = 0;
      audio.current.play().catch(() => undefined);
    } else {
      setTime(0);
      setDuration(0);
    }
  }

  function toggle(track: TrackCardData, tracks: TrackCardData[]) {
    if (track.id === currentId) playPause();
    else goTo(Math.max(0, tracks.findIndex((t) => t.id === track.id)), tracks);
  }

  const disabled = !current;
  const control = "flex size-9 items-center justify-center rounded-full text-soft hover:bg-white/10 hover:text-white disabled:opacity-40";

  return (
    <PlayerContext value={{ current, playing, toggle }}>
      {children}
      <section
        aria-label="Music player"
        className="fixed inset-x-0 bottom-0 z-50 grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-1 bg-black px-4 py-3 shadow-[0_-2px_10px_rgba(0,0,0,0.5)] md:grid-cols-[240px_1fr_auto]"
      >
        <audio
          ref={audio}
          muted={muted}
          loop={repeat}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onTimeUpdate={(e) => {
            const audioEl = e.currentTarget;
            setTime(audioEl.currentTime);
            const heard = listening.current;
            // The id comes from the ref: a late event can belong to the previous track.
            if (heard && hear(heard, { currentTime: audioEl.currentTime, duration: audioEl.duration, seeking: audioEl.seeking }, playDay(new Date()))) {
              void reportPlay(heard.trackId);
            }
          }}
          onSeeking={() => {
            if (listening.current) skip(listening.current);
          }}
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
          onEnded={() => index < queue.length - 1 && goTo(index + 1)}
          onError={() => {
            setPlaying(false);
            setFailed(true);
          }}
        />
        <div className="flex min-w-0 items-center gap-3">
          <Cover id={current?.id ?? ""} src={current?.coverUrl} className="size-12 shrink-0 rounded" />
          <div className="min-w-0">
            <p className="truncate font-bold text-brand">{current?.title ?? "Select a track"}</p>
            <p role="status" className="truncate text-sm text-dim">
              {failed ? "This track could not be played." : current?.artist}
            </p>
          </div>
          {current && <FavoriteButton track={current} />}
        </div>
        <div className="order-last col-span-2 flex items-center gap-3 text-sm text-dim md:order-0 md:col-span-1">
          <span className="tabular-nums">{formatTime(time)}</span>
          <input
            type="range"
            aria-label="Seek"
            aria-valuetext={`${formatTime(time)} of ${formatTime(duration)}`}
            min={0}
            max={duration || 1}
            step="any"
            value={time}
            disabled={disabled}
            onChange={(e) => {
              if (audio.current) audio.current.currentTime = Number(e.target.value);
            }}
            className="h-1 min-w-0 flex-1 accent-brand"
          />
          <span className="tabular-nums">{formatTime(duration)}</span>
          <span className="hidden w-32 lg:inline">
            {current?.bpm && `${current.bpm} bpm`} {current?.musicalKey}
          </span>
        </div>
        <div className="flex items-center gap-1 rounded-full bg-surface p-1">
          <button type="button" aria-label="Previous" disabled={disabled} onClick={() => goTo(move(index, -1, queue.length))} className={control}>
            <SkipBack aria-hidden className="size-5" />
          </button>
          <button
            type="button"
            aria-label={playing ? "Pause" : "Play"}
            disabled={disabled}
            onClick={playPause}
            className="flex size-11 items-center justify-center rounded-full bg-brand text-black hover:bg-brand-light disabled:opacity-40"
          >
            {playing ? <Pause aria-hidden className="size-5 fill-current" /> : <Play aria-hidden className="size-5 fill-current" />}
          </button>
          <button type="button" aria-label="Next" disabled={disabled} onClick={() => goTo(move(index, 1, queue.length))} className={control}>
            <SkipForward aria-hidden className="size-5" />
          </button>
          <button type="button" aria-label="Repeat" aria-pressed={repeat} onClick={() => setRepeat(!repeat)} className={cn(control, "hidden sm:flex", repeat && "text-brand")}>
            <Repeat aria-hidden className="size-5" />
          </button>
          <button type="button" aria-label="Mute" aria-pressed={muted} onClick={() => setMuted(!muted)} className={cn(control, "hidden sm:flex")}>
            {muted ? <VolumeX aria-hidden className="size-5" /> : <Volume2 aria-hidden className="size-5" />}
          </button>
        </div>
      </section>
    </PlayerContext>
  );
}
