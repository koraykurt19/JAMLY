"use client";

import { Pause, Play } from "lucide-react";
import type { ChangeEvent, PointerEvent } from "react";
import { useRef, useState } from "react";
import { useI18n } from "@/components/language-provider";
import { useAudioWaveform } from "@/lib/use-audio-waveform";

type EmbeddedAudioWaveformProps = {
  title: string;
  seed: string;
  src?: string;
  currentTime: number;
  duration: number;
  isActive: boolean;
  isPlaying: boolean;
  disabled: boolean;
  onToggle: () => void;
  onSeek: (time: number) => void;
};

export function EmbeddedAudioWaveform({
  title,
  seed,
  src = "",
  currentTime,
  duration,
  isActive,
  isPlaying,
  disabled,
  onToggle,
  onSeek
}: EmbeddedAudioWaveformProps) {
  const { language } = useI18n();
  const bars = useAudioWaveform(src, isActive, duration);
  const scrubbingRef = useRef(false);
  const [scrubTime, setScrubTime] = useState<number | null>(null);
  const visibleTime = scrubTime ?? currentTime;
  const progress = isActive && duration > 0 ? visibleTime / duration : 0;

  function previewSeek(event: ChangeEvent<HTMLInputElement>) {
    const nextTime = Number(event.target.value);
    if (scrubbingRef.current) {
      setScrubTime(nextTime);
      return;
    }
    onSeek(nextTime);
  }

  function startScrub(event: PointerEvent<HTMLInputElement>) {
    scrubbingRef.current = true;
    setScrubTime(Number(event.currentTarget.value));
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function finishScrub(event: PointerEvent<HTMLInputElement>) {
    if (!scrubbingRef.current) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    scrubbingRef.current = false;
    setScrubTime(null);
    onSeek(Number(event.currentTarget.value));
  }

  return (
    <div className="flex min-h-14 items-center gap-3 border-t border-white/[0.08] bg-[#0d1118] px-3">
      <button
        type="button"
        onClick={onToggle}
        disabled={disabled}
        className="focus-ring flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-black transition-colors hover:bg-jam-mint disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-white/30"
        aria-label={
          disabled
            ? language === "tr"
              ? "Ses önizlemesi bulunmuyor"
              : "No audio preview"
            : isPlaying
              ? `${title} ${language === "tr" ? "duraklat" : "pause"}`
              : `${title} ${language === "tr" ? "oynat" : "play"}`
        }
      >
        {isPlaying ? <Pause size={16} /> : <Play size={16} fill="currentColor" />}
      </button>

      <div className="relative flex h-10 min-w-0 flex-1 items-center gap-[3px] overflow-hidden rounded-md">
        <div
          className="pointer-events-none flex h-full w-full items-center gap-[3px]"
          aria-hidden="true"
        >
          {bars ? (
            <svg
              viewBox="0 0 128 40"
              preserveAspectRatio="none"
              className="h-full w-full"
              data-waveform="decoded"
              aria-label={language === "tr" ? "Ses dalga biçimi" : "Audio waveform"}
            >
              {bars.map((height, index) => (
                <line
                  key={`${seed}-${index}`}
                  x1={index * 2 + 1}
                  x2={index * 2 + 1}
                  y1={20 - height * 18}
                  y2={20 + height * 18}
                  stroke={
                    index / bars.length <= progress
                      ? "rgb(var(--c-mint))"
                      : "rgba(255,255,255,0.35)"
                  }
                  strokeWidth="1"
                />
              ))}
            </svg>
          ) : (
            <div className="h-px w-full bg-white/25" data-waveform="timeline" />
          )}
        </div>
        <input
          type="range"
          min="0"
          max={duration || 0}
          step="0.01"
          value={isActive && duration > 0 ? visibleTime : 0}
          onChange={previewSeek}
          onPointerDown={startScrub}
          onPointerUp={finishScrub}
          onPointerCancel={finishScrub}
          disabled={!isActive || duration <= 0}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default"
          aria-label={`${title} ${language === "tr" ? "zaman çizelgesi" : "timeline"}`}
        />
      </div>

      <span className="w-[4.75rem] shrink-0 text-right text-[11px] font-medium tabular-nums text-content-secondary">
        {isActive && duration > 0
          ? `${formatTime(visibleTime)} / ${formatTime(duration)}`
          : language === "tr"
            ? "Önizleme"
            : "Preview"}
      </span>
    </div>
  );
}

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
  const rounded = Math.floor(seconds);
  return `${Math.floor(rounded / 60)}:${(rounded % 60).toString().padStart(2, "0")}`;
}
