"use client";

import { useEffect, useState } from "react";
import { audioPeaks } from "@/lib/audio-waveform";

const MAX_BYTES = 25 * 1024 * 1024;
const cache = new Map<string, number[]>();

export function useAudioWaveform(src: string, active: boolean, duration: number) {
  const [state, setState] = useState<{ src: string; peaks: number[] | null }>({
    src: "",
    peaks: null
  });
  useEffect(() => {
    if (!active || !src || !Number.isFinite(duration) || duration <= 0 || duration > 15 * 60)
      return;
    const cached = cache.get(src);
    if (cached) {
      setState({ src, peaks: cached });
      return;
    }
    const controller = new AbortController();
    let mounted = true;
    void loadPeaks(src, controller.signal)
      .then((peaks) => {
        if (!mounted) return;
        if (cache.size >= 12) cache.delete(cache.keys().next().value as string);
        cache.set(src, peaks);
        setState({ src, peaks });
      })
      .catch(() => {
        if (mounted) setState({ src, peaks: null });
      });
    return () => {
      mounted = false;
      controller.abort();
    };
  }, [src, active, duration]);
  return state.src === src ? state.peaks : (cache.get(src) ?? null);
}

async function loadPeaks(src: string, signal: AbortSignal) {
  const url = new URL(src, window.location.href);
  if (!["http:", "https:", "blob:"].includes(url.protocol))
    throw new Error("Unsupported preview URL.");
  const response = await fetch(url, { signal, credentials: "omit" });
  if (!response.ok || Number(response.headers.get("content-length") ?? 0) > MAX_BYTES)
    throw new Error("Preview is too large.");
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  if (response.body) {
    const reader = response.body.getReader();
    try {
      for (;;) {
        const result = await reader.read();
        if (result.done) break;
        bytes += result.value.byteLength;
        if (bytes > MAX_BYTES) throw new Error("Preview is too large.");
        chunks.push(result.value);
      }
    } finally {
      await reader.cancel().catch(() => undefined);
    }
  } else {
    const buffer = new Uint8Array(await response.arrayBuffer());
    if (buffer.length > MAX_BYTES) throw new Error("Preview is too large.");
    chunks.push(buffer);
    bytes = buffer.length;
  }
  if (signal.aborted) throw new Error("Preview cancelled.");
  const encoded = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) {
    encoded.set(chunk, offset);
    offset += chunk.length;
  }
  // A low-rate offline decoder avoids allocating a second full-rate player.
  const decoder = new OfflineAudioContext(1, 1, 8000);
  const decoded = await decoder.decodeAudioData(encoded.buffer);
  if (signal.aborted || decoded.duration > 15 * 60)
    throw new Error("Preview cancelled or too long.");
  return audioPeaks(
    Array.from({ length: decoded.numberOfChannels }, (_, channel) =>
      decoded.getChannelData(channel)
    )
  );
}
