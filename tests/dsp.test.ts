import { describe, it, expect } from 'vitest';
import { dominantFrequency, fft, ifft, magnitudeSpectrum, nextPow2 } from '../src/dsp/fft';
import { bandpass, detrend, resampleUniform, sampleRateFromTimes } from '../src/dsp/filter';
import { findPeak, xcorr } from '../src/dsp/correlation';
import { mean, median, quantile, rms, stddev } from '../src/dsp/stats';

function sine(n: number, sr: number, f: number, amp = 1): Float64Array {
  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) x[i] = amp * Math.sin((2 * Math.PI * f * i) / sr);
  return x;
}

describe('FFT', () => {
  it('fft lalu ifft mengembalikan sinyal semula', () => {
    const n = 256;
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    const src = new Float64Array(n);
    for (let i = 0; i < n; i++) src[i] = Math.sin(i * 0.37) + 0.3 * Math.cos(i * 1.91);
    re.set(src);
    fft(re, im);
    ifft(re, im);
    let maxErr = 0;
    for (let i = 0; i < n; i++) maxErr = Math.max(maxErr, Math.abs(re[i] - src[i]));
    expect(maxErr).toBeLessThan(1e-9);
  });

  it('puncak spektrum sinusoid 1000 Hz di sr 8000 akurat', () => {
    const spec = magnitudeSpectrum(sine(1024, 8000, 1000, 1), 8000);
    const peak = dominantFrequency(spec, 10, 4000);
    expect(peak).not.toBeNull();
    expect(peak!.freq).toBeCloseTo(1000, 1);
    expect(peak!.magnitude).toBeGreaterThan(0.95);
    expect(peak!.magnitude).toBeLessThan(1.05);
    expect(peak!.prominence).toBeGreaterThan(10);
  });

  it('dominantFrequency mengembalikan null untuk sinyal nol', () => {
    const spec = magnitudeSpectrum(new Float64Array(256), 8000);
    expect(dominantFrequency(spec, 10, 4000)).toBeNull();
  });

  it('nextPow2', () => {
    expect(nextPow2(1)).toBe(1);
    expect(nextPow2(300)).toBe(512);
    expect(nextPow2(512)).toBe(512);
  });
});

describe('Filter & statistik', () => {
  it('detrend menghilangkan rata-rata', () => {
    const d = detrend([5, 6, 7, 8, 9]);
    expect(mean(d)).toBeCloseTo(0, 12);
  });

  it('sampleRateFromTimes dan resampleUniform', () => {
    const times = [0, 10, 20, 30, 40];
    expect(sampleRateFromTimes(times)).toBeCloseTo(0.1, 12);
    const u = resampleUniform(times, [0, 10, 20, 30, 40], 0.1);
    expect(u.length).toBe(5);
    expect(u[4]).toBeCloseTo(40, 6);
  });

  it('bandpass meloloskan 1,2 Hz dan meredam DC serta 8 Hz', () => {
    const sr = 30;
    const n = 300;
    const x = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      x[i] = 5 + 2 * Math.sin(2 * Math.PI * 1.2 * t) + 1.5 * Math.sin(2 * Math.PI * 8 * t);
    }
    const y = bandpass(x, sr, 0.7, 3.5);
    const mid = y.slice(30, n - 30);
    const spec = magnitudeSpectrum(mid, sr);
    const peak = dominantFrequency(spec, 0.5, 3.5);
    expect(peak).not.toBeNull();
    expect(peak!.freq).toBeCloseTo(1.2, 1);
    expect(Math.abs(mean(y))).toBeLessThan(0.05);
  });

  it('statistik dasar', () => {
    expect(mean([1, 2, 3, 4])).toBe(2.5);
    expect(median([3, 1, 2])).toBe(2);
    expect(quantile([1, 2, 3, 4, 5], 0.5)).toBe(3);
    expect(stddev([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(2, 6);
    expect(rms([3, 4])).toBeCloseTo(Math.sqrt(12.5), 9);
  });
});

describe('Korelasi silang', () => {
  it('puncak di lag yang benar untuk sinyal tertunda', () => {
    const n = 128;
    const a = new Float64Array(n);
    for (let i = 0; i < n; i++) a[i] = Math.sin(i * 0.21) + 0.5 * Math.sin(i * 0.77);
    const b = new Float64Array(400);
    const delay = 120;
    for (let i = 0; i < n; i++) b[i + delay] = 0.7 * a[i];
    const r = xcorr(a, b);
    const pk = findPeak(r, 0, b.length - n);
    expect(pk).not.toBeNull();
    expect(pk!.lag).toBe(delay);
    expect(pk!.peak).toBeCloseTo(1, 5);
    // SNR = puncak / RMS sisi lain di jendela; sidelobe autokorelasi ikut terhitung
    expect(pk!.snr).toBeGreaterThan(2.5);
  });
});
