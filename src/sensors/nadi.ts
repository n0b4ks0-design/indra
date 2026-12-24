import { dominantFrequency, magnitudeSpectrum } from '../dsp/fft';
import { bandpass, resampleUniform, sampleRateFromTimes } from '../dsp/filter';
import { rms } from '../dsp/stats';
import { clamp, measurable, unavailable, metaOf, type Measurement, type ModuleMeta } from '../core/types';
import type { SensorModule } from '../core/plugin';

export interface PulseSample {
  t: number; // ms
  red: number; // rata-rata kanal merah 0..255 pada area jari
}

export interface PulseAnalysis {
  bpm: Measurement;
  valid: boolean;
  reason?: string;
  prominence: number;
  acRms: number;
  durationS: number;
  rateHz: number;
}

export const NADI_MIN_SECONDS = 8;
export const NADI_PEAK_MIN = 4;
export const NADI_MIN_AC_RMS = 0.03;

/** Analisis denyut dari deret kanal merah. Tolak sinyal yang buruk. BUKAN ALAT MEDIS. */
export function analyzePulse(samples: PulseSample[]): PulseAnalysis {
  const times = samples.map((s) => s.t / 1000); // ms → detik
  const durationS = samples.length >= 2 ? times[times.length - 1] - times[0] : 0;
  const rateHz = samples.length >= 2 ? sampleRateFromTimes(times) : 0;
  const reject = (reason: string, extra: Partial<PulseAnalysis> = {}): PulseAnalysis => ({
    bpm: unavailable(reason, 'bpm'),
    valid: false,
    reason,
    prominence: 0,
    acRms: 0,
    durationS,
    rateHz,
    ...extra,
  });
  if (samples.length < 64 || durationS < NADI_MIN_SECONDS) {
    return reject(`Data terlalu singkat — butuh minimal ${NADI_MIN_SECONDS} detik (baru ${durationS.toFixed(1)} detik)`);
  }
  if (!(rateHz >= 8)) return reject(`Laju bingkai terlalu rendah (${rateHz.toFixed(1)} fps; butuh ≥ 8 fps)`);
  const uniform = resampleUniform(times, samples.map((s) => s.red), rateHz);
  const ac = bandpass(uniform, rateHz, 0.7, 3.5);
  const acRms = rms(ac);
  if (acRms < NADI_MIN_AC_RMS) {
    return reject(`Variasi sinyal terlalu kecil (RMS ${acRms.toFixed(3)} dari 255; syarat ≥ ${NADI_MIN_AC_RMS}) — sinyal buruk, jari mungkin kurang menutup kamera/senter`, { acRms });
  }
  const spec = magnitudeSpectrum(ac, rateHz);
  const peak = dominantFrequency(spec, 0.7, 3.5);
  if (!peak || peak.prominence < NADI_PEAK_MIN) {
    return reject(
      `Tidak ada puncak denyut yang jelas di 0,7–3,5 Hz (rasio puncak/median ${peak ? peak.prominence.toFixed(1) : '0'}×; syarat ≥ ${NADI_PEAK_MIN}×) — sinyal buruk`,
      { acRms, prominence: peak?.prominence ?? 0 }
    );
  }
  const bpmValue = peak.freq * 60;
  const uncertainty = (spec.df * 60) / 2;
  const conf = clamp(Math.round(90 * (1 - 1 / Math.max(peak.prominence, 1)) * Math.min(1, acRms / 0.5 + 0.2)), 10, 90);
  const bpm = measurable(
    bpmValue,
    'bpm',
    uncertainty,
    conf,
    `Bandpass 0,7–3,5 Hz lalu FFT ${spec.mags.length * 2 - 2} titik pada deret kanal merah; laju bingkai ${rateHz.toFixed(1)} Hz; simpangan baku sinyal terfilter ${acRms.toFixed(2)} (skala 0–255); rasio puncak/median ${peak.prominence.toFixed(1)}×; resolusi ${(spec.df * 60).toFixed(1)} bpm. BUKAN ALAT MEDIS — hanya untuk eksperimen.`
  );
  return { bpm, valid: true, prominence: peak.prominence, acRms, durationS, rateHz };
}

type TrackWithTorch = MediaStreamTrack & { applyConstraints(c: unknown): Promise<void> };

export class NadiModule implements SensorModule {
  readonly meta: ModuleMeta = metaOf('nadi');
  torchOn = false;
  last: PulseAnalysis | null = null;
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private samples: PulseSample[] = [];
  private stopped = true;
  private rafId: number | null = null;
  private rvfcId: number | null = null;

  isSupported(): boolean {
    return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  }

  async calibrate(): Promise<void> {
    this.samples = [];
    this.last = null;
  }

  async start(): Promise<void> {
    if (!this.isSupported()) throw new Error('Kamera (getUserMedia) tidak tersedia di browser ini');
    this.samples = [];
    this.last = null;
    this.torchOn = false;
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment', width: { ideal: 320 }, height: { ideal: 240 } },
      audio: false,
    });
    const track = this.stream.getVideoTracks()[0] as TrackWithTorch | undefined;
    if (track) {
      try {
        await track.applyConstraints({ advanced: [{ torch: true }] });
        this.torchOn = true;
      } catch {
        this.torchOn = false;
      }
    }
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = this.stream;
    await video.play();
    this.video = video;
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    this.canvas = canvas;
    this.stopped = false;
    const loop = (): void => {
      if (this.stopped) return;
      this.captureFrame();
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  private captureFrame(): void {
    const video = this.video;
    const canvas = this.canvas;
    if (!video || !canvas) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const x0 = 16;
    const y0 = 16;
    const size = 32;
    const data = ctx.getImageData(x0, y0, size, size).data;
    let sum = 0;
    const n = data.length / 4;
    for (let i = 0; i < data.length; i += 4) sum += data[i];
    this.samples.push({ t: performance.now(), red: sum / n });
    if (this.samples.length > 1800) this.samples.shift();
  }

  sampleCount(): number {
    return this.samples.length;
  }

  durationS(): number {
    if (this.samples.length < 2) return 0;
    return (this.samples[this.samples.length - 1].t - this.samples[0].t) / 1000;
  }

  analyzeNow(): PulseAnalysis {
    const a = analyzePulse(this.samples.slice());
    this.last = a;
    return a;
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    if (this.rvfcId !== null) cancelAnimationFrame(this.rvfcId);
    this.rafId = null;
    this.rvfcId = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.video) {
      this.video.srcObject = null;
      this.video = null;
    }
  }

  async read(): Promise<Measurement[]> {
    const a = this.last ?? this.analyzeNow();
    const list: Measurement[] = [a.bpm];
    list.push(
      measurable(a.durationS, 's', 0.05, a.valid ? 80 : 50, 'Durasi rekaman kanal merah; BUKAN ALAT MEDIS')
    );
    return list;
  }
}
