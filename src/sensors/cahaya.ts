import { dominantFrequency, magnitudeSpectrum, type Spectrum } from '../dsp/fft';
import { detrend, resampleUniform, sampleRateFromTimes } from '../dsp/filter';
import { mean, stddev } from '../dsp/stats';
import { clamp, measurable, unavailable, metaOf, type Measurement, type ModuleMeta } from '../core/types';
import type { SensorModule } from '../core/plugin';

export interface LightSample {
  t: number; // ms
  v: number; // kecerahan 0..255
}

export interface LightAnalysis {
  brightness: Measurement;
  flicker: Measurement;
  fps: number;
  valid: boolean;
  spectrum: Spectrum | null;
}

/**
 * Analisis deret kecerahan: rata-rata (terang) dan puncak spektral (kedipan).
 * Kedipan di atas laju bingkai/2 tidak terlihat (Nyquist).
 */
export function analyzeLight(samples: LightSample[], fpsInput?: number): LightAnalysis {
  if (samples.length < 32) {
    return {
      brightness: unavailable(`Butuh minimal 32 bingkai (baru ${samples.length})`),
      flicker: unavailable('Butuh minimal 32 bingkai', 'Hz'),
      fps: 0,
      valid: false,
      spectrum: null,
    };
  }
  const times = samples.map((s) => s.t / 1000); // ms → detik
  const vals = samples.map((s) => s.v);
  const meanV = mean(vals);
  const sdV = stddev(vals);
  const brightness = measurable(
    meanV,
    'skala 0–255',
    Math.max(sdV / Math.sqrt(vals.length), 0.5),
    85,
    `Rata-rata kecerahan ${samples.length} bingkai kamera (0–255, relatif; BUKAN lux). Ketidakpastian = galat baku rata-rata + pembulatan 0,5.`
  );
  const fps = fpsInput ?? sampleRateFromTimes(times);
  if (!(fps > 1)) {
    return { brightness, flicker: unavailable('Laju bingkai tidak terukur', 'Hz'), fps, valid: false, spectrum: null };
  }
  const uniform = resampleUniform(times, vals, fps);
  const ac = detrend(uniform);
  const spec = magnitudeSpectrum(ac, fps);
  const peak = dominantFrequency(spec, 0.5, fps / 2);
  const nyquist = fps / 2;
  const ampRel = peak ? peak.magnitude / Math.max(meanV, 1e-6) : 0;
  const significant = !!peak && peak.prominence >= 3 && ampRel >= 0.01;
  let flicker: Measurement;
  if (!peak || !significant) {
    flicker = measurable(
      0,
      'Hz',
      nyquist / 2,
      35,
      `Tidak ada kedipan signifikan (ambang: amplitudo ≥ 1% kecerahan dan puncak ≥ 3× median${peak ? `; terkuat ${peak.freq.toFixed(2)} Hz, amplitudo ${(ampRel * 100).toFixed(1)}%` : ''}). Batas ukur Nyquist = ${nyquist.toFixed(1)} Hz (laju bingkai ${fps.toFixed(1)} fps).`
    );
  } else {
    const conf = clamp(Math.round(100 * (1 - 1 / Math.max(peak.prominence, 1)) * Math.min(1, ampRel / 0.05 + 0.3)), 10, 90);
    flicker = measurable(
      peak.freq,
      'Hz',
      spec.df / 2,
      conf,
      `FFT ${spec.mags.length * 2 - 2} titik dari deret kecerahan (Hann); amplitudo relatif ${(ampRel * 100).toFixed(1)}% dari kecerahan rata-rata; batas Nyquist = ${nyquist.toFixed(1)} Hz (laju bingkai ${fps.toFixed(1)} fps) — kedipan lebih cepat dari ini tidak terlihat dan bisa ter-aliasing.`
    );
  }
  return { brightness, flicker, fps, valid: true, spectrum: spec };
}

type VideoWithRVFC = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number, meta: unknown) => void) => number;
  cancelVideoFrameCallback?: (id: number) => void;
};

export class CahayaModule implements SensorModule {
  readonly meta: ModuleMeta = metaOf('cahaya');
  onUpdate?: (a: LightAnalysis) => void;
  last: LightAnalysis | null = null;
  private stream: MediaStream | null = null;
  private video: VideoWithRVFC | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private samples: LightSample[] = [];
  private stopped = true;
  private rvfcId: number | null = null;
  private rafId: number | null = null;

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
    this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 320 } }, audio: false });
    const video = document.createElement('video') as VideoWithRVFC;
    video.muted = true;
    video.playsInline = true;
    video.srcObject = this.stream;
    await video.play();
    this.video = video;
    this.canvas = document.createElement('canvas');
    this.canvas.width = 32;
    this.canvas.height = 32;
    this.stopped = false;
    if (typeof video.requestVideoFrameCallback === 'function') {
      const onFrame = (): void => {
        if (this.stopped) return;
        this.captureFrame();
        this.rvfcId = video.requestVideoFrameCallback!(onFrame);
      };
      this.rvfcId = video.requestVideoFrameCallback(onFrame);
    } else {
      const onRaf = (): void => {
        if (this.stopped) return;
        this.captureFrame();
        this.rafId = requestAnimationFrame(onRaf);
      };
      this.rafId = requestAnimationFrame(onRaf);
    }
  }

  private captureFrame(): void {
    const video = this.video;
    const canvas = this.canvas;
    if (!video || !canvas) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let sum = 0;
    const n = data.length / 4;
    for (let i = 0; i < data.length; i += 4) sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    this.samples.push({ t: performance.now(), v: sum / n });
    if (this.samples.length > 600) this.samples.shift();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.rvfcId !== null && this.video?.cancelVideoFrameCallback) this.video.cancelVideoFrameCallback(this.rvfcId);
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.rvfcId = null;
    this.rafId = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.video) {
      this.video.srcObject = null;
      this.video = null;
    }
  }

  getSampleCount(): number {
    return this.samples.length;
  }

  current(): LightAnalysis {
    const a = analyzeLight(this.samples.slice());
    if (a.valid) this.last = a;
    return a;
  }

  async read(): Promise<Measurement[]> {
    const a = this.last ?? this.current();
    if (a.fps === 0) return [a.brightness, a.flicker];
    return [a.brightness, a.flicker];
  }
}
