import { fft, ifft, nextPow2 } from './fft';

export interface XCorrResult {
  /** corr[lag] = Σ a[n] * b[n + lag], lag = 0 .. b.length-1. */
  corr: Float64Array;
  /** sqrt(Σa² * Σb²); korelasi ternormalisasi = corr[lag] / norm. */
  norm: number;
}

/** Korelasi silang via FFT. Jika b[n] = a[n - d], puncak ada di lag = d. */
export function xcorr(a: ArrayLike<number>, b: ArrayLike<number>): XCorrResult {
  const n = nextPow2(a.length + b.length);
  const ar = new Float64Array(n);
  const ai = new Float64Array(n);
  const br = new Float64Array(n);
  const bi = new Float64Array(n);
  let ea = 0;
  let eb = 0;
  for (let i = 0; i < a.length; i++) {
    ar[i] = a[i];
    ea += a[i] * a[i];
  }
  for (let i = 0; i < b.length; i++) {
    br[i] = b[i];
    eb += b[i] * b[i];
  }
  fft(ar, ai);
  fft(br, bi);
  const rr = new Float64Array(n);
  const ri = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    // conj(A) * B
    rr[k] = ar[k] * br[k] + ai[k] * bi[k];
    ri[k] = ar[k] * bi[k] - ai[k] * br[k];
  }
  ifft(rr, ri);
  const corr = rr.slice(0, b.length);
  return { corr, norm: Math.sqrt(ea * eb) };
}

export interface CorrPeak {
  lag: number;
  /** Korelasi ternormalisasi 0..1. */
  peak: number;
  /** Puncak dibagi RMS korelasi di sekitar puncak (di luar ±guard). */
  snr: number;
}

export function findPeak(r: XCorrResult, lo: number, hi: number, guard = 3): CorrPeak | null {
  const { corr, norm } = r;
  if (norm <= 0) return null;
  const start = Math.max(0, Math.floor(lo));
  const end = Math.min(corr.length - 1, Math.floor(hi));
  if (end < start) return null;
  let best = -Infinity;
  let bestLag = -1;
  for (let lag = start; lag <= end; lag++) {
    const v = corr[lag] / norm;
    if (v > best) {
      best = v;
      bestLag = lag;
    }
  }
  if (bestLag < 0) return null;
  let sq = 0;
  let cnt = 0;
  for (let lag = start; lag <= end; lag++) {
    if (Math.abs(lag - bestLag) <= guard) continue;
    const v = corr[lag] / norm;
    sq += v * v;
    cnt++;
  }
  const noise = Math.sqrt(sq / Math.max(cnt, 1));
  return { lag: bestLag, peak: best, snr: best / Math.max(noise, 1e-12) };
}
