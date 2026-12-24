import type { Spectrum } from '../dsp/fft';
import { clamp } from '../core/types';

/** Frekuensi → hue (0–300 derajat): 50 Hz ungu, 12 kHz merah. Skala logaritmik. */
export function freqToHue(hz: number): number {
  if (!(hz > 0)) return 0;
  const lo = Math.log2(50);
  const hi = Math.log2(12000);
  return clamp(Math.round(((Math.log2(clamp(hz, 50, 12000)) - lo) / (hi - lo)) * 300), 0, 300);
}

/** Spektrum → deretan warna (hue + terang) untuk tiap kelompok bin hingga 12 kHz. */
export function spectrumToColors(spec: Spectrum, bins = 48): { hue: number; light: number }[] {
  const out: { hue: number; light: number }[] = [];
  if (spec.mags.length < 2 || bins < 1) return out;
  const maxHz = Math.min(12000, spec.sampleRate / 2);
  const n = spec.mags.length;
  let maxDb = -Infinity;
  for (let k = 1; k < n; k++) {
    if (spec.freqs[k] > maxHz) break;
    maxDb = Math.max(maxDb, 20 * Math.log10(spec.mags[k] + 1e-9));
  }
  if (!Number.isFinite(maxDb)) maxDb = -100;
  for (let b = 0; b < bins; b++) {
    const f0 = (maxHz * b) / bins;
    const f1 = (maxHz * (b + 1)) / bins;
    const k0 = Math.max(1, Math.round(f0 / spec.df));
    const k1 = Math.min(n - 1, Math.max(k0, Math.round(f1 / spec.df)));
    let sum = 0;
    let cnt = 0;
    for (let k = k0; k <= k1; k++) {
      sum += spec.mags[k] * spec.mags[k];
      cnt++;
    }
    const mag = Math.sqrt(sum / Math.max(cnt, 1));
    const db = 20 * Math.log10(mag + 1e-9);
    const light = clamp(Math.round(((db - (maxDb - 60)) / 60) * 55 + 5), 5, 65);
    out.push({ hue: freqToHue(Math.sqrt(f0 * f1) || 50), light });
  }
  return out;
}

/** Getaran → nada terdengar: geser 4 oktaf ke atas (×16), dibatasi 60–1200 Hz. */
export function vibrationToTone(dominantHz: number, amplitude: number): { freqHz: number; gain: number } {
  if (!(dominantHz > 0)) return { freqHz: 0, gain: 0 };
  const freqHz = clamp(dominantHz * 16, 60, 1200);
  const gain = clamp(0.05 + Math.max(0, amplitude) * 0.15, 0.03, 0.5);
  return { freqHz, gain };
}
