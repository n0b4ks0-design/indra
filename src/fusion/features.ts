import { dominantFrequency, magnitudeSpectrum } from '../dsp/fft';
import { rms } from '../dsp/stats';

/** Ciri akustik satu ketukan benda. */
export interface TapFeatures {
  rms: number;
  centroidHz: number;
  dominantHz: number;
  decayMs: number;
  flatness: number;
  durationMs: number;
}

/** Ekstrak ciri ketukan dari rekaman mentah. null = terlalu pelan / terlalu pendek. */
export function extractTapFeatures(samples: ArrayLike<number>, sampleRate: number): TapFeatures | null {
  if (samples.length < 32 || !(sampleRate > 0)) return null;
  let peak = 0;
  let peakI = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) {
      peak = a;
      peakI = i;
    }
  }
  if (peak < 0.005) return null;
  // awal ketukan: mundur dari puncak sampai |x| < 10% puncak
  let start = peakI;
  while (start > 0 && Math.abs(samples[start]) < 0.1 * peak) start--;
  const tail = Array.from(samples).slice(start);
  if (tail.length < 64) return null;
  // selubung RMS per 5 ms; waktu peluruhan = saat selubung turun di bawah 10% maksimum
  const frame = Math.max(8, Math.floor(sampleRate * 0.005));
  const env: number[] = [];
  for (let i = 0; i + frame <= tail.length; i += frame) {
    let s = 0;
    for (let k = 0; k < frame; k++) s += tail[i + k] * tail[i + k];
    env.push(Math.sqrt(s / frame));
  }
  const maxEnv = env.length ? Math.max(...env) : 0;
  let decayFrames = env.length;
  if (maxEnv > 0) {
    for (let i = 0; i < env.length; i++) {
      if (env[i] < 0.1 * maxEnv) {
        decayFrames = i;
        break;
      }
    }
  }
  const decayMs = (decayFrames * frame * 1000) / sampleRate;

  const spec = magnitudeSpectrum(tail, sampleRate);
  const maxHz = sampleRate / 2;
  const pk = dominantFrequency(spec, 20, maxHz);
  let num = 0;
  let den = 0;
  let linSum = 0;
  let logSum = 0;
  let cnt = 0;
  for (let k = 1; k < spec.mags.length; k++) {
    const f = spec.freqs[k];
    if (f < 50 || f > maxHz) continue;
    const m = spec.mags[k];
    num += f * m;
    den += m;
    linSum += m;
    logSum += Math.log(m + 1e-12);
    cnt++;
  }
  const centroidHz = den > 0 ? num / den : 0;
  const flatness = cnt > 0 && linSum > 0 ? Math.exp(logSum / cnt) / (linSum / cnt) : 0;
  return {
    rms: rms(tail),
    centroidHz,
    dominantHz: pk ? pk.freq : 0,
    decayMs,
    flatness,
    durationMs: (tail.length / sampleRate) * 1000,
  };
}

export function tapFeatureVector(f: TapFeatures): number[] {
  return [f.dominantHz, f.centroidHz, f.decayMs, f.flatness];
}
