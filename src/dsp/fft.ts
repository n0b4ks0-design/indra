import { quantile } from './stats';

export interface Spectrum {
  freqs: Float64Array;
  /** Amplitudo (satuan sama dengan sinyal) setelah kompensasi jendela. */
  mags: Float64Array;
  sampleRate: number;
  /** Lebar satu bin dalam Hz. */
  df: number;
}

export function nextPow2(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

/** FFT radix-2 di tempat. Panjang re/im harus pangkat dua. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i];
      re[i] = re[j];
      re[j] = t;
      t = im[i];
      im[i] = im[j];
      im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k];
        const ui = im[i + k];
        const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr;
        im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr;
        im[i + k + len / 2] = ui - vi;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

/** IFFT dengan normalisasi 1/N. */
export function ifft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 0; i < n; i++) im[i] = -im[i];
  fft(re, im);
  for (let i = 0; i < n; i++) {
    re[i] /= n;
    im[i] = -im[i] / n;
  }
}

export function hann(n: number): Float64Array {
  const w = new Float64Array(n);
  if (n === 1) {
    w[0] = 1;
    return w;
  }
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
  return w;
}

/** Spektrum amplitudo satu sisi. Sinyal lebih pendek dari pangkat dua terdekat di-zero-pad. */
export function magnitudeSpectrum(samples: ArrayLike<number>, sampleRate: number, useWindow = true): Spectrum {
  const nRaw = samples.length;
  const n = nextPow2(Math.max(2, nRaw));
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  const w = useWindow ? hann(nRaw) : null;
  let sumW = 0;
  for (let i = 0; i < nRaw; i++) {
    re[i] = w ? samples[i] * w[i] : samples[i];
    sumW += w ? w[i] : 1;
  }
  fft(re, im);
  const half = n / 2;
  const mags = new Float64Array(half + 1);
  const freqs = new Float64Array(half + 1);
  const df = sampleRate / n;
  for (let k = 0; k <= half; k++) {
    freqs[k] = k * df;
    mags[k] = (2 * Math.hypot(re[k], im[k])) / sumW;
  }
  return { freqs, mags, sampleRate, df };
}

export interface Peak {
  freq: number;
  magnitude: number;
  /** Rasio puncak terhadap median spektrum di rentang yang sama. */
  prominence: number;
  df: number;
}

export function dominantFrequency(spec: Spectrum, minHz = 1e-6, maxHz = Infinity): Peak | null {
  const { freqs, mags, df } = spec;
  let best = -1;
  let bestI = -1;
  for (let i = 1; i < mags.length; i++) {
    const f = freqs[i];
    if (f < minHz || f > maxHz) continue;
    if (mags[i] > best) {
      best = mags[i];
      bestI = i;
    }
  }
  if (bestI < 0 || best <= 0) return null;
  let delta = 0;
  if (bestI > 0 && bestI < mags.length - 1) {
    const a = mags[bestI - 1];
    const b = mags[bestI];
    const c = mags[bestI + 1];
    const denom = a - 2 * b + c;
    if (denom !== 0) delta = 0.5 * (a - c) / denom;
    delta = Math.max(-0.5, Math.min(0.5, delta));
  }
  const freq = freqs[bestI] + delta * df;
  const vals: number[] = [];
  for (let i = 1; i < mags.length; i++) {
    const f = freqs[i];
    if (f < minHz || f > maxHz) continue;
    if (Math.abs(i - bestI) <= 2) continue;
    vals.push(mags[i]);
  }
  const med = vals.length ? quantile(vals, 0.5) : 0;
  const prominence = best / Math.max(med, 1e-12);
  return { freq, magnitude: best, prominence, df };
}
