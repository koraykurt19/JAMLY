/** Downsample decoded audio amplitude; silence remains silence. */
export function audioPeaks(channels: ReadonlyArray<Float32Array>, count = 64): number[] {
  if (!Number.isInteger(count) || count < 1 || count > 256)
    throw new Error("Invalid waveform resolution.");
  const length = channels[0]?.length ?? 0;
  const peaks = Array.from({ length: count }, (_, index) => {
    const start = Math.floor((index * length) / count);
    const end = Math.min(length, Math.max(start + 1, Math.floor(((index + 1) * length) / count)));
    let peak = 0;
    for (const channel of channels)
      for (let sample = start; sample < end; sample += 1)
        peak = Math.max(peak, Math.abs(channel[sample] ?? 0));
    return Number.isFinite(peak) ? peak : 0;
  });
  const maximum = Math.max(...peaks, 0.001);
  return peaks.map((peak) => Math.min(1, peak / maximum));
}
