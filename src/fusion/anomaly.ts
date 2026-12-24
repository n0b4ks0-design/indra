import { mean, stddev } from '../dsp/stats';
import type { Spectrum } from '../dsp/fft';
import { clamp } from '../core/types';

/** Garis dasar spektrum (rekaman kondisi normal). */
export interface SpectrumBaseline {
  freqs: number[];
  mean: number[];
  std: number[];
  df: number;
  frames: number;
  createdAt: number;
}

export function buildBaseline(specs: Spectrum[]): SpectrumBaseline {
  if (specs.length === 0) throw new Error('Butuh minimal 1 spektrum');
  const n = specs[0].mags.length;
  const meanArr: number[] = [];
  const stdArr: number[] = [];
  for (let k = 0; k < n; k++) {
    const col = specs.map((s) => s.mags[k] ?? 0);
    meanArr.push(mean(col));
    stdArr.push(stddev(col));
  }
  return {
    freqs: Array.from(specs[0].freqs),
    mean: meanArr,
    std: stdArr,
    df: specs[0].df,
    frames: specs.length,
    createdAt: Date.now(),
  };
}

export interface AnomalyResult {
  valid: boolean;
  reason?: string;
  /** 0–100: persen bin yang berubah signifikan. */
  score: number;
  confidence: number;
  changedBins: number;
  totalBins: number;
  maxZ: number;
}

/**
 * Bandingkan spektrum sekarang dengan garis dasar.
 * Bin dianggap berubah bila |m − mean| > z·std DAN > 25% mean + lantai 1e-4.
 */
export function anomalyScore(spec: Spectrum, base: SpectrumBaseline, zThreshold = 3): AnomalyResult {
  const n = Math.min(spec.mags.length, base.mean.length);
  if (n < 8 || base.mean.length !== spec.mags.length) {
    return { valid: false, reason: `Ukuran spektrum berbeda dengan garis dasar (${spec.mags.length} vs ${base.mean.length} bin) — rekam ulang dasar`, score: 0, confidence: 0, changedBins: 0, totalBins: 0, maxZ: 0 };
  }
  if (Math.abs(spec.df - base.df) > base.df * 0.01) {
    return { valid: false, reason: `Resolusi frekuensi berbeda (${spec.df.toFixed(2)} vs ${base.df.toFixed(2)} Hz) — laju sampel berubah`, score: 0, confidence: 0, changedBins: 0, totalBins: 0, maxZ: 0 };
  }
  let changed = 0;
  let total = 0;
  let maxZ = 0;
  for (let k = 1; k < n; k++) {
    total++;
    const m = spec.mags[k];
    const mu = base.mean[k];
    const sd = base.std[k];
    const dev = Math.abs(m - mu);
    const floor = 0.25 * mu + 1e-4;
    if (dev > zThreshold * sd && dev > floor) {
      changed++;
      const z = dev / Math.max(sd, 1e-9);
      if (z > maxZ) maxZ = z;
    }
  }
  const score = total > 0 ? Math.round((100 * changed) / total) : 0;
  const confidence = changed > 0 ? clamp(Math.round(40 + Math.min(maxZ, 7) * 8), 40, 95) : 60;
  return { valid: true, score, confidence, changedBins: changed, totalBins: total, maxZ };
}
