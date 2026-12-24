import { describe, it, expect } from 'vitest';
import { analyzeVibration, GETAR_MIN_SAMPLES, type VibeSample } from '../src/sensors/getar';
import { analyzeAudio, TELINGA_FFT } from '../src/sensors/telinga';
import { analyzeEcho, makeChirp, MIN_PEAK } from '../src/sensors/gema';
import { analyzeLight, type LightSample } from '../src/sensors/cahaya';
import { analyzePulse, type PulseSample } from '../src/sensors/nadi';
import { analyzeField } from '../src/sensors/medan';
import { packetToMeasurements, parseSatelitLine } from '../src/sensors/satelit';

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe('Getar', () => {
  it('menemukan frekuensi dominan 7 Hz dari getaran sintetis dengan laju ~60 Hz', () => {
    const samples: VibeSample[] = [];
    const dt = 1000 / 60;
    for (let i = 0; i < 300; i++) {
      const jitter = (((i * 7919) % 11) - 5) * 0.3;
      const t = i * dt + jitter;
      samples.push({ t, x: 0.4 * Math.sin(2 * Math.PI * 7 * (t / 1000)), y: 0, z: 9.81 + 0.4 * Math.cos(2 * Math.PI * 7 * (t / 1000)) });
    }
    const a = analyzeVibration(samples);
    expect(a.valid).toBe(true);
    expect(a.dominant.value).not.toBeNull();
    expect(a.dominant.value!).toBeGreaterThan(6.7);
    expect(a.dominant.value!).toBeLessThan(7.3);
    expect(a.dominant.unit).toBe('Hz');
    expect(a.dominant.uncertainty).toBeGreaterThan(0);
    expect(a.dominant.confidence).toBeGreaterThan(30);
    expect(a.sampleRateHz).toBeGreaterThan(58);
    expect(a.sampleRateHz).toBeLessThan(62);
    expect(a.rate.value).not.toBeNull();
  });

  it('gravitasi saja (tanpa getaran) tidak menghasilkan puncak', () => {
    const samples: VibeSample[] = [];
    for (let i = 0; i < 200; i++) samples.push({ t: i * 16.6, x: 0, y: 0, z: 9.81 });
    const a = analyzeVibration(samples);
    expect(a.valid).toBe(false);
    expect(a.dominant.value).toBe(0);
  });

  it('sampel kurang → tidak tersedia', () => {
    const a = analyzeVibration([{ t: 0, x: 1, y: 0, z: 9.81 }]);
    expect(a.dominant.value).toBeNull();
    expect(a.samples).toBeLessThan(GETAR_MIN_SAMPLES);
  });
});

describe('Telinga', () => {
  it('mengukur sinusoid 1007,8 Hz (bin tepat) dan level relatif', () => {
    const sr = 48000;
    const f = (43 * sr) / TELINGA_FFT;
    const x = new Float32Array(TELINGA_FFT);
    for (let i = 0; i < x.length; i++) x[i] = 0.5 * Math.sin((2 * Math.PI * f * i) / sr);
    const a = analyzeAudio(x, sr);
    expect(a.valid).toBe(true);
    expect(a.dominant.value).toBeCloseTo(f, 0);
    expect(a.dominant.unit).toBe('Hz');
    expect(a.dominant.confidence).toBeGreaterThan(60);
    // RMS sinusoid amplitudo 0.5 = 0.5/sqrt(2) → -9.03 dBFS
    expect(a.level.value!).toBeCloseTo(20 * Math.log10(0.5 / Math.SQRT2), 0);
    expect(a.level.unit).toBe('dBFS');
    expect(a.spectrum.mags.length).toBe(TELINGA_FFT / 2 + 1);
  });

  it('hening → puncak tidak valid', () => {
    const a = analyzeAudio(new Float32Array(2048), 48000);
    expect(a.valid).toBe(false);
    expect(a.dominant.confidence).toBeLessThanOrEqual(10);
  });
});

describe('Gema', () => {
  const sr = 48000;
  const chirp = makeChirp(sr);
  const rnd = lcg(42);

  function record(directAmp: number, echoAmp: number, tofSamples: number, directLag = 200): Float32Array {
    const rec = new Float32Array(4000);
    for (let i = 0; i < rec.length; i++) rec[i] = (rnd() - 0.5) * 0.004;
    for (let i = 0; i < chirp.length; i++) {
      if (directLag + i < rec.length) rec[directLag + i] += directAmp * chirp[i];
      if (directLag + tofSamples + i < rec.length) rec[directLag + tofSamples + i] += echoAmp * chirp[i];
    }
    return rec;
  }

  it('memulihkan jarak dari pantulan sintetis', () => {
    const tofSamples = 576; // 12 ms
    const expected = (343 * (tofSamples / sr)) / 2;
    const res = analyzeEcho(record(0.5, 0.15, tofSamples), chirp, sr, 0);
    expect(res.valid).toBe(true);
    expect(res.distance.value!).toBeCloseTo(expected, 2);
    expect(res.distance.uncertainty).toBeGreaterThan(0);
    expect(res.tofS).toBeCloseTo(tofSamples / sr, 5);
    expect(res.directLag).toBe(200);
    expect(res.echoLag).toBe(200 + tofSamples);
    expect(res.distance.confidence).toBeGreaterThan(10);
  });

  it('offset kalibrasi menggeser hasil', () => {
    const res = analyzeEcho(record(0.5, 0.15, 576), chirp, sr, 0.1);
    const base = (343 * (576 / sr)) / 2;
    expect(res.distance.value!).toBeCloseTo(base + 0.1, 2);
  });

  it('menolak puncak pantulan yang lemah', () => {
    const res = analyzeEcho(record(0.5, 0.02, 576), chirp, sr, 0);
    expect(res.valid).toBe(false);
    expect(res.distance.value).toBeNull();
    expect(res.peak).toBeLessThan(MIN_PEAK);
    expect(res.distance.method).toContain('lemah');
  });

  it('menolak rekaman hening', () => {
    const res = analyzeEcho(new Float32Array(4000), chirp, sr, 0);
    expect(res.valid).toBe(false);
    expect(res.distance.value).toBeNull();
  });
});

describe('Cahaya', () => {
  it('mengukur kecerahan dan kedipan 5 Hz', () => {
    const fps = 30;
    const n = 128;
    const samples: LightSample[] = [];
    for (let i = 0; i < n; i++) {
      const t = i / fps;
      samples.push({ t: t * 1000, v: 100 + 10 * Math.sin(2 * Math.PI * 5 * t) });
    }
    const a = analyzeLight(samples);
    expect(a.valid).toBe(true);
    expect(a.fps).toBeCloseTo(30, 1);
    expect(a.brightness.value!).toBeCloseTo(100, 0);
    expect(a.flicker.value!).toBeCloseTo(5, 1);
    expect(a.flicker.unit).toBe('Hz');
    expect(a.flicker.method).toContain('Nyquist');
    expect(a.flicker.method).toContain('15.0 Hz');
  });

  it('kecerahan konstan → tidak ada kedipan signifikan', () => {
    const samples: LightSample[] = [];
    for (let i = 0; i < 64; i++) samples.push({ t: i * 33, v: 100 });
    const a = analyzeLight(samples);
    expect(a.flicker.value).toBe(0);
    expect(a.flicker.confidence).toBeLessThanOrEqual(35);
  });

  it('bingkai kurang → tidak tersedia', () => {
    const a = analyzeLight([{ t: 0, v: 10 }]);
    expect(a.brightness.value).toBeNull();
    expect(a.flicker.value).toBeNull();
  });
});

describe('Nadi', () => {
  const rnd = lcg(7);
  function pulse(seconds: number, bpm: number, amp: number): PulseSample[] {
    const fps = 30;
    const n = Math.floor(seconds * fps) + 1;
    const out: PulseSample[] = [];
    for (let i = 0; i < n; i++) {
      const t = i / fps;
      out.push({ t: t * 1000, red: 120 + amp * Math.sin((2 * Math.PI * (bpm / 60) * t)) + (rnd() - 0.5) * 0.05 });
    }
    return out;
  }

  it('mengukur 72 bpm dari sinyal sintetis 1,2 Hz', () => {
    const a = analyzePulse(pulse(12, 72, 2));
    expect(a.valid).toBe(true);
    expect(a.bpm.value!).toBeGreaterThan(70);
    expect(a.bpm.value!).toBeLessThan(74);
    expect(a.bpm.unit).toBe('bpm');
    expect(a.bpm.method).toContain('BUKAN ALAT MEDIS');
    expect(a.bpm.confidence).toBeLessThanOrEqual(90);
  });

  it('menolak sinyal datar (sinyal buruk)', () => {
    const samples: PulseSample[] = [];
    for (let i = 0; i <= 360; i++) samples.push({ t: (i / 30) * 1000, red: 120 });
    const a = analyzePulse(samples);
    expect(a.valid).toBe(false);
    expect(a.bpm.value).toBeNull();
    expect(a.reason).toContain('terlalu kecil');
  });

  it('menolak data yang terlalu singkat', () => {
    const a = analyzePulse(pulse(3, 72, 2));
    expect(a.valid).toBe(false);
    expect(a.reason).toContain('singkat');
  });
});

describe('Medan', () => {
  it('menghitung besaran medan dari bacaan magnetometer', () => {
    const base: [number, number, number] = [20, -10, 40];
    const mag = Math.hypot(20, -10, 40);
    const samples: [number, number, number][] = [];
    for (let i = 0; i < 20; i++) samples.push([base[0] + (i % 2 ? 0.1 : -0.1), base[1], base[2]]);
    const a = analyzeField(samples);
    expect(a.valid).toBe(true);
    expect(a.magnitude.value!).toBeCloseTo(mag, 1);
    expect(a.magnitude.unit).toBe('µT');
    expect(a.magnitude.uncertainty!).toBeGreaterThan(0);
    expect(a.components![0]).toBeCloseTo(20, 1);
  });

  it('bacaan kurang → tidak tersedia', () => {
    const a = analyzeField([[1, 2, 3]]);
    expect(a.valid).toBe(false);
    expect(a.magnitude.value).toBeNull();
  });
});

describe('Satelit (parser ESP32)', () => {
  it('mengurai baris JSON valid', () => {
    const p = parseSatelitLine('{"suhu":27.5,"kelembapan":60,"jarak":123,"gas":450}');
    expect(p).toEqual({ suhu: 27.5, kelembapan: 60, jarak: 123, gas: 450 });
    const rows = packetToMeasurements(p!);
    expect(rows.map((r) => r.key)).toEqual(['suhu', 'kelembapan', 'jarak', 'gas']);
    expect(rows[0].m.unit).toBe('°C');
    expect(rows[3].m.method).toContain('BUKAN ALAT KESELAMATAN');
  });

  it('menolak baris rusak atau tanpa field dikenal', () => {
    expect(parseSatelitLine('bukan json')).toBeNull();
    expect(parseSatelitLine('{"foo":1}')).toBeNull();
    expect(parseSatelitLine('[1,2,3]')).toBeNull();
    expect(parseSatelitLine('{"suhu":"panas"}')).toBeNull();
    expect(parseSatelitLine('')).toBeNull();
  });
});
