import { dominantFrequency, magnitudeSpectrum, nextPow2, type Spectrum } from '../dsp/fft';
import { detrend, resampleUniform, sampleRateFromTimes } from '../dsp/filter';
import { clamp, measurable, unavailable, metaOf, type Measurement, type ModuleMeta } from '../core/types';
import type { SensorModule } from '../core/plugin';
import { requestMotionPermission } from '../core/permissions';

const EMPTY_SPECTRUM: Spectrum = { freqs: new Float64Array(0), mags: new Float64Array(0), sampleRate: 0, df: 0 };

export interface VibeSample {
  t: number; // ms
  x: number;
  y: number;
  z: number;
}

export interface VibrationAnalysis {
  dominant: Measurement;
  rate: Measurement;
  spectrum: Spectrum;
  sampleRateHz: number;
  samples: number;
  peakAmplitude: number;
  valid: boolean;
  reason?: string;
}

export const GETAR_MIN_SAMPLES = 64;
export const GETAR_WINDOW = 512;
/** Di bawah ini dianggap tidak ada getaran (sisa derau numerik / sensor). */
export const GETAR_MIN_AMPLITUDE = 0.01; // m/s²

/**
 * Analisis getaran: laju sampel sebenarnya, resampling, hapus gravitasi (rata-rata tiap sumbu),
 * FFT tiap sumbu, gabung besaran vektor, cari puncak dominan.
 */
export function analyzeVibration(samples: VibeSample[], windowSize = GETAR_WINDOW): VibrationAnalysis {
  if (samples.length < GETAR_MIN_SAMPLES) {
    return {
      dominant: unavailable(`Butuh minimal ${GETAR_MIN_SAMPLES} sampel getaran (baru ${samples.length})`),
      rate: unavailable('Laju sampel belum dapat dihitung'),
      spectrum: EMPTY_SPECTRUM,
      sampleRateHz: 0,
      samples: samples.length,
      peakAmplitude: 0,
      valid: false,
      reason: 'sampel kurang',
    };
  }
  const take = samples.slice(-Math.max(windowSize, 256));
  // cap waktu dalam ms → detik, supaya laju dalam Hz
  const times = take.map((s) => s.t / 1000);
  const rate = sampleRateFromTimes(times);
  if (!(rate > 1)) {
    return {
      dominant: unavailable('Cap waktu sensor tidak valid (laju sampel 0)'),
      rate: unavailable('Laju sampel tidak valid'),
      spectrum: EMPTY_SPECTRUM,
      sampleRateHz: 0,
      samples: samples.length,
      peakAmplitude: 0,
      valid: false,
      reason: 'laju sampel tidak valid',
    };
  }
  const ux = resampleUniform(times, take.map((s) => s.x), rate);
  const uy = resampleUniform(times, take.map((s) => s.y), rate);
  const uz = resampleUniform(times, take.map((s) => s.z), rate);
  const count = Math.min(ux.length, uy.length, uz.length);
  if (count < GETAR_MIN_SAMPLES) {
    return {
      dominant: unavailable('Data getaran terlalu pendek setelah resampling'),
      rate: measurable(rate, 'Hz', rate * 0.01, 70, 'Laju sampel sebenarnya = (n-1)/(t_akhir − t_awal)'),
      spectrum: EMPTY_SPECTRUM,
      sampleRateHz: rate,
      samples: count,
      peakAmplitude: 0,
      valid: false,
      reason: 'data terlalu pendek',
    };
  }
  const nUse = Math.min(count, nextPow2(windowSize));
  const seg = (u: Float64Array) => detrend(u.subarray(0, nUse));
  const sx = magnitudeSpectrum(seg(ux), rate);
  const sy = magnitudeSpectrum(seg(uy), rate);
  const sz = magnitudeSpectrum(seg(uz), rate);
  const n = Math.min(sx.mags.length, sy.mags.length, sz.mags.length);
  const combined: Spectrum = {
    freqs: sx.freqs.slice(0, n),
    mags: new Float64Array(n),
    sampleRate: rate,
    df: sx.df,
  };
  for (let k = 0; k < n; k++) combined.mags[k] = Math.hypot(sx.mags[k], sy.mags[k], sz.mags[k]);

  const nyquist = rate / 2;
  const peak = dominantFrequency(combined, 1, nyquist);
  const rateM = measurable(rate, 'Hz', rate * 0.02, 80, `Laju sampel sebenarnya = (n-1)/(t_akhir − t_awal) dari cap waktu DeviceMotion; ${count} sampel; Nyquist = ${nyquist.toFixed(1)} Hz — getaran di atas ini tidak terlihat (aliasing mungkin terjadi).`);
  if (!peak) {
    return {
      dominant: measurable(0, 'Hz', combined.df / 2, 10, 'Tidak ada puncak di atas 1 Hz'),
      rate: rateM,
      spectrum: combined,
      sampleRateHz: rate,
      samples: count,
      peakAmplitude: 0,
      valid: false,
      reason: 'tidak ada puncak',
    };
  }
  if (peak.magnitude < GETAR_MIN_AMPLITUDE) {
    return {
      dominant: measurable(0, 'Hz', combined.df / 2, 10, `Tidak ada puncak getaran ≥ ${GETAR_MIN_AMPLITUDE} m/s² (amplitudo terkuat ${peak.magnitude.toFixed(4)} m/s² di ${peak.freq.toFixed(2)} Hz) — hanya sisa derau atau gravitasi.`),
      rate: rateM,
      spectrum: combined,
      sampleRateHz: rate,
      samples: count,
      peakAmplitude: peak.magnitude,
      valid: false,
      reason: 'amplitudo di bawah ambang',
    };
  }
  const conf = clamp(Math.round(100 * (1 - 1 / Math.max(peak.prominence, 1))), 5, 95);
  const dominant = measurable(
    peak.freq,
    'Hz',
    combined.df / 2,
    conf,
    `FFT ${nUse} titik per sumbu (Hann) setelah resampling ke ${rate.toFixed(1)} Hz dan penghapusan gravitasi (rata-rata tiap sumbu); puncak besaran vektor; resolusi ${combined.df.toFixed(2)} Hz, ketidakpastian = setengah lebar bin; keyakinan dari rasio puncak/median (${peak.prominence.toFixed(1)}×); batas Nyquist ${nyquist.toFixed(1)} Hz.`
  );
  return {
    dominant,
    rate: rateM,
    spectrum: combined,
    sampleRateHz: rate,
    samples: count,
    peakAmplitude: peak.magnitude,
    valid: conf >= 30,
  };
}

export class GetarModule implements SensorModule {
  readonly meta: ModuleMeta = metaOf('getar');
  onUpdate?: (a: VibrationAnalysis) => void;
  last: VibrationAnalysis | null = null;
  private buf: VibeSample[] = [];
  private timer: number | null = null;
  private running = false;

  private handler = (e: DeviceMotionEvent): void => {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x == null || a.y == null || a.z == null) return;
    this.buf.push({ t: performance.now(), x: a.x, y: a.y, z: a.z });
    if (this.buf.length > 1200) this.buf.splice(0, this.buf.length - 1200);
  };

  isSupported(): boolean {
    return typeof window !== 'undefined' && 'DeviceMotionEvent' in window;
  }

  async calibrate(): Promise<void> {
    this.buf = [];
    this.last = null;
  }

  async start(): Promise<void> {
    if (!this.isSupported()) throw new Error('DeviceMotion tidak tersedia di browser ini');
    const ok = await requestMotionPermission();
    if (!ok) throw new Error('Izin gerak ditolak atau tidak didukung. Di iOS tekan tombol izin gerak dulu.');
    this.buf = [];
    this.last = null;
    if (!this.running) {
      window.addEventListener('devicemotion', this.handler);
      this.running = true;
    }
    if (this.timer === null) {
      this.timer = window.setInterval(() => {
        const a = this.compute();
        if (a) this.onUpdate?.(a);
      }, 400);
    }
  }

  private compute(): VibrationAnalysis | null {
    const a = analyzeVibration(this.buf);
    if (a.samples >= GETAR_MIN_SAMPLES) {
      this.last = a;
      return a;
    }
    return null;
  }

  async stop(): Promise<void> {
    if (this.running) {
      window.removeEventListener('devicemotion', this.handler);
      this.running = false;
    }
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async read(): Promise<Measurement[]> {
    const a = this.last ?? this.compute();
    if (!a) return [unavailable('Belum ada data getaran — mulai sensor lalu tunggu minimal 1 detik')];
    this.last = a;
    return [a.dominant, a.rate];
  }
}
