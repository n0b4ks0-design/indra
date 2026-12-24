import { describe, it, expect } from 'vitest';
import { magnitudeSpectrum, type Spectrum } from '../src/dsp/fft';
import { anomalyScore, buildBaseline } from '../src/fusion/anomaly';
import { classifyKnn, type KnnExample } from '../src/fusion/knn';
import { extractTapFeatures, tapFeatureVector } from '../src/fusion/features';
import { checkChange, type TimeBaseline } from '../src/fusion/timeMachine';
import { pendulumG, soundSpeedResonance } from '../src/features/pocketlab';
import { freqToHue, spectrumToColors, vibrationToTone } from '../src/features/synesthesia';
import { heatRgb, idw, type HeatPoint } from '../src/features/heatmap';
import { pickEntries } from '../src/ai/ask';
import { exampleFactoryConfig, runFactory, validateFactoryConfig } from '../src/ai/factory';
import { parseDetectiveAnswer } from '../src/ai/detective';
import { measurable } from '../src/core/types';
import type { Entry } from '../src/core/store';

function fakeSpectrum(peaks: [number, number][], bins = 64): Spectrum {
  const mags = new Float64Array(bins).fill(0.001);
  for (const [bin, amp] of peaks) mags[bin] = amp;
  const freqs = new Float64Array(bins);
  for (let i = 0; i < bins; i++) freqs[i] = i;
  return { freqs, mags, sampleRate: 2048, df: 1 };
}

describe('Anomali spektrum', () => {
  it('spektrum identik dengan garis dasar → skor 0', () => {
    const base = buildBaseline(Array.from({ length: 5 }, () => fakeSpectrum([[10, 0.1]])));
    const res = anomalyScore(fakeSpectrum([[10, 0.1]]), base);
    expect(res.valid).toBe(true);
    expect(res.score).toBe(0);
    expect(res.changedBins).toBe(0);
    expect(res.confidence).toBe(60);
  });

  it('puncak yang pindah terdeteksi sebagai anomali', () => {
    const base = buildBaseline(Array.from({ length: 5 }, () => fakeSpectrum([[10, 0.1]])));
    const res = anomalyScore(fakeSpectrum([[30, 0.1]]), base);
    expect(res.valid).toBe(true);
    expect(res.changedBins).toBe(2);
    expect(res.score).toBeGreaterThan(0);
    expect(res.maxZ).toBeGreaterThan(3);
  });

  it('ukuran spektrum berbeda → tidak valid', () => {
    const base = buildBaseline([fakeSpectrum([[10, 0.1]])]);
    const res = anomalyScore(fakeSpectrum([[10, 0.1]], 32), base);
    expect(res.valid).toBe(false);
    expect(res.reason).toContain('berbeda');
  });
});

describe('Ciri ketukan + k-NN', () => {
  it('ekstrak ciri dari sinusoid 1000 Hz yang meluruh', () => {
    const sr = 8000;
    const n = 4000;
    const x = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      x[i] = Math.sin(2 * Math.PI * 1000 * t) * Math.exp(-t / 0.03);
    }
    const f = extractTapFeatures(x, sr);
    expect(f).not.toBeNull();
    expect(f!.dominantHz).toBeGreaterThan(985);
    expect(f!.dominantHz).toBeLessThan(1015);
    expect(f!.decayMs).toBeGreaterThan(55);
    expect(f!.decayMs).toBeLessThan(90);
    expect(f!.centroidHz).toBeGreaterThan(800);
    expect(f!.centroidHz).toBeLessThan(2000);
    expect(f!.flatness).toBeGreaterThan(0);
    expect(f!.flatness).toBeLessThan(0.5);
    expect(tapFeatureVector(f!)).toHaveLength(4);
  });

  it('sinyal hening → null', () => {
    expect(extractTapFeatures(new Float64Array(2000), 8000)).toBeNull();
  });

  it('k-NN mengenali cluster terdekat dan menjawab tidak yakin bila jauh', () => {
    const examples: KnnExample[] = [
      { label: 'galon penuh', features: [100, 1000, 50, 0.1] },
      { label: 'galon penuh', features: [105, 1020, 52, 0.11] },
      { label: 'galon penuh', features: [95, 990, 48, 0.09] },
      { label: 'galon kosong', features: [400, 3000, 150, 0.3] },
      { label: 'galon kosong', features: [410, 3050, 160, 0.32] },
      { label: 'galon kosong', features: [390, 2950, 145, 0.29] },
    ];
    const ok = classifyKnn(examples, [102, 1010, 51, 0.1], 3, 1.5);
    expect(ok.label).toBe('galon penuh');
    expect(ok.confidence).toBeGreaterThan(50);
    const ok2 = classifyKnn(examples, [405, 3020, 155, 0.31], 3, 1.5);
    expect(ok2.label).toBe('galon kosong');
    const far = classifyKnn(examples, [5000, 9000, 900, 0.9], 3, 1.5);
    expect(far.label).toBeNull();
    expect(far.reason).toContain('Terlalu jauh');
    const empty = classifyKnn([], [1, 2, 3, 4]);
    expect(empty.label).toBeNull();
  });
});

describe('Mesin Waktu', () => {
  const base: TimeBaseline = { id: 'tm:getar:dominant_frequency', module: 'getar', action: 'dominant_frequency', label: 'Frekuensi dominan', mean: 10, unit: 'Hz', uncertainty: 0.1, createdAt: 0 };
  it('stabil bila dalam toleransi, berubah bila lewat', () => {
    const stabil = checkChange(10.4, base);
    expect(stabil.changed).toBe(false);
    expect(stabil.message).toContain('Stabil');
    expect(stabil.tolerance).toBeCloseTo(0.5, 6);
    const berubah = checkChange(10.6, base);
    expect(berubah.changed).toBe(true);
    expect(berubah.message).toContain('Berubah');
  });
});

describe('Laboratorium Saku', () => {
  it('ayunan T = 2 s, L = 1 m → g = 9,8696 m/s²', () => {
    const g = pendulumG({ lengthM: 1, oscillations: 10, durationS: 20 });
    expect(g.value!).toBeCloseTo(9.8696044, 4);
    expect(g.unit).toBe('m/s²');
    expect(g.uncertainty!).toBeGreaterThan(0);
    expect(g.confidence).toBeGreaterThan(5);
    expect(g.confidence).toBeLessThanOrEqual(95);
    expect(pendulumG({ lengthM: 0, oscillations: 10, durationS: 20 }).value).toBeNull();
  });

  it('resonansi pipa tertutup: f = 343 Hz, L = 0,25 m → v = 343 m/s', () => {
    const v = soundSpeedResonance({ freqHz: 343, lengthM: 0.25, freqUncertaintyHz: 1 });
    expect(v.value!).toBeCloseTo(343, 6);
    expect(v.unit).toBe('m/s');
    expect(v.uncertainty!).toBeGreaterThan(0);
    expect(soundSpeedResonance({ freqHz: 343, lengthM: 0 }).value).toBeNull();
  });
});

describe('Sinestesia, peta, tanya', () => {
  it('frekuensi → hue monoton dan terbatas', () => {
    expect(freqToHue(50)).toBe(0);
    expect(freqToHue(12000)).toBe(300);
    expect(freqToHue(1000)).toBeGreaterThan(freqToHue(100));
    expect(freqToHue(0)).toBe(0);
  });

  it('spektrum → warna dan getaran → nada', () => {
    const x = new Float64Array(256);
    for (let i = 0; i < x.length; i++) x[i] = Math.sin((2 * Math.PI * 440 * i) / 8000);
    const cols = spectrumToColors(magnitudeSpectrum(x, 8000), 8);
    expect(cols).toHaveLength(8);
    expect(cols.every((c) => c.light >= 5 && c.light <= 65)).toBe(true);
    expect(vibrationToTone(10, 1)).toEqual({ freqHz: 160, gain: 0.2 });
    expect(vibrationToTone(0, 0)).toEqual({ freqHz: 0, gain: 0 });
  });

  it('IDW dan warna peta', () => {
    const pts: HeatPoint[] = [
      { id: 'a', kind: 'bising', x: 0, y: 0, value: 0, unit: 'dBFS', at: 0 },
      { id: 'b', kind: 'bising', x: 2, y: 0, value: 10, unit: 'dBFS', at: 0 },
    ];
    expect(idw(pts, 1, 0)).toBeCloseTo(5, 6);
    expect(idw(pts, 0, 0)).toBe(0);
    expect(idw([], 1, 1)).toBeNull();
    expect(heatRgb(0)).toEqual([30, 70, 160]);
    expect(heatRgb(1)).toEqual([235, 70, 50]);
  });

  it('Tanya Ruangan memilih modul relevan', () => {
    const entries: Entry[] = [
      { module: 'getar', action: 'dominant_frequency', label: 'Frekuensi dominan', measurement: measurable(12, 'Hz', 0.1, 80, 'x'), at: 0 },
      { module: 'cahaya', action: 'brightness', label: 'Kecerahan', measurement: measurable(90, 'skala 0–255', 1, 80, 'x'), at: 0 },
    ];
    const picked = pickEntries('Kenapa kipas ini berisik?', entries);
    expect(picked.map((e) => e.module)).toEqual(['getar']);
    const all = pickEntries('Bagaimana kondisi ruangan?', entries);
    expect(all).toHaveLength(2);
  });
});

describe('Pabrik Indera', () => {
  it('menerima konfigurasi contoh', () => {
    const v = validateFactoryConfig(exampleFactoryConfig());
    expect(v.ok).toBe(true);
  });

  it('menolak modul/aksi asing dan steps kosong', () => {
    const v1 = validateFactoryConfig({ name: 'x', steps: [{ module: 'kode', action: 'eval' }] });
    expect(v1.ok).toBe(false);
    if (!v1.ok) expect(v1.errors.join(' ')).toContain('tidak ada');
    const v2 = validateFactoryConfig({ name: 'x', steps: [{ module: 'getar', action: 'hack' }] });
    expect(v2.ok).toBe(false);
    const v3 = validateFactoryConfig({ name: 'x', steps: [] });
    expect(v3.ok).toBe(false);
    const v4 = validateFactoryConfig('bukan objek');
    expect(v4.ok).toBe(false);
  });

  it('mengabaikan field asing dan hanya mengambil modul/aksi dari daftar putih', () => {
    const v = validateFactoryConfig({ name: ' Uji ', steps: [{ module: 'getar', action: 'dominant_frequency', label: 'Getaran', code: 'alert(1)' }] });
    expect(v.ok).toBe(true);
    if (v.ok) {
      expect(v.config.name).toBe('Uji');
      expect(v.config.steps).toEqual([{ module: 'getar', action: 'dominant_frequency', label: 'Getaran' }]);
    }
  });

  it('runFactory memakai angka dari lookup atau menulis tidak tersedia', async () => {
    const out = await runFactory(exampleFactoryConfig(), (mod, act) => (mod === 'getar' ? measurable(12.5, 'Hz', 0.2, 80, 'uji') : undefined));
    expect(out.results).toHaveLength(3);
    expect(out.results[0].measurement.value).toBe(12.5);
    expect(out.results[1].measurement.value).toBeNull();
    expect(out.results[1].measurement.method).toContain('Belum ada pengukuran');
  });
});

describe('Detektif: parsing balasan', () => {
  it('mengurai JSON di dalam pagar kode', () => {
    const ans = parseDetectiveAnswer('Berikut:\n```json\n{"dugaan":["Frekuensi 12 Hz menonjol"],"alternatif":["kelereng"],"pengukuran_berikutnya":["Telinga"]}\n```');
    expect(ans.source).toBe('ai');
    expect(ans.dugaan).toHaveLength(1);
    expect(ans.pengukuran_berikutnya).toEqual(['Telinga']);
  });

  it('menolak balasan tanpa dugaan', () => {
    expect(() => parseDetectiveAnswer('{"alternatif":[]}')).toThrow();
    expect(() => parseDetectiveAnswer('bukan json')).not.toThrow; // placeholder tidak dipakai
  });
});
