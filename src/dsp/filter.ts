import { fft, ifft, nextPow2 } from './fft';

/** Kurangi rata-rata (detrend DC). */
export function detrend(x: ArrayLike<number>): Float64Array {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i];
  const m = x.length ? s / x.length : 0;
  const out = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = x[i] - m;
  return out;
}

/** Laju sampel sebenarnya dari cap waktu naik. */
export function sampleRateFromTimes(times: ArrayLike<number>): number {
  if (times.length < 2) return 0;
  const d = times[times.length - 1] - times[0];
  return d > 0 ? (times.length - 1) / d : 0;
}

/** Interpolasi linear ke grid waktu seragam mulai t[0] dengan laju `rate`. */
export function resampleUniform(times: ArrayLike<number>, values: ArrayLike<number>, rate: number): Float64Array {
  const n = Math.min(times.length, values.length);
  if (n < 2 || !(rate > 0)) return new Float64Array(0);
  const t0 = times[0];
  const t1 = times[n - 1];
  const count = Math.max(2, Math.floor((t1 - t0) * rate) + 1);
  const out = new Float64Array(count);
  let j = 0;
  for (let i = 0; i < count; i++) {
    const t = t0 + i / rate;
    while (j < n - 2 && times[j + 1] < t) j++;
    const ta = times[j];
    const tb = times[j + 1];
    const u = tb > ta ? (t - ta) / (tb - ta) : 0;
    out[i] = values[j] + (values[j + 1] - values[j]) * Math.max(0, Math.min(1, u));
  }
  return out;
}

/** Bandpass zero-phase dengan FFT (bins di luar [loHz, hiHz] di-nol-kan). Panjang keluaran sama. */
export function bandpass(x: ArrayLike<number>, sampleRate: number, loHz: number, hiHz: number): Float64Array {
  const nRaw = x.length;
  if (nRaw < 4 || !(sampleRate > 0)) return new Float64Array(nRaw);
  const n = nextPow2(nRaw);
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  const d = detrend(x);
  re.set(d);
  fft(re, im);
  const df = sampleRate / n;
  for (let k = 0; k <= n / 2; k++) {
    const f = k * df;
    if (f < loHz || f > hiHz) {
      re[k] = 0;
      im[k] = 0;
      if (k > 0 && k < n / 2) {
        re[n - k] = 0;
        im[n - k] = 0;
      }
    }
  }
  ifft(re, im);
  return re.slice(0, nRaw);
}

/** Hilangkan gravitasi: kurangi rata-rata tiap sumbu. */
export function removeGravity<T extends { x: number; y: number; z: number }>(samples: T[]): { x: number; y: number; z: number }[] {
  if (samples.length === 0) return [];
  let mx = 0;
  let my = 0;
  let mz = 0;
  for (const s of samples) {
    mx += s.x;
    my += s.y;
    mz += s.z;
  }
  mx /= samples.length;
  my /= samples.length;
  mz /= samples.length;
  return samples.map((s) => ({ x: s.x - mx, y: s.y - my, z: s.z - mz }));
}
