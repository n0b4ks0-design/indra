import { dominantFrequency, magnitudeSpectrum, type Spectrum } from '../dsp/fft';
import { rms } from '../dsp/stats';
import { clamp, measurable, unavailable, metaOf, type Measurement, type ModuleMeta } from '../core/types';
import type { SensorModule } from '../core/plugin';

export const TELINGA_FFT = 2048;
const EMPTY_SPECTRUM: Spectrum = { freqs: new Float64Array(0), mags: new Float64Array(0), sampleRate: 0, df: 0 };

export interface AudioAnalysis {
  dominant: Measurement;
  level: Measurement;
  spectrum: Spectrum;
  db: number;
  valid: boolean;
}

/** Analisis satu jendela audio: frekuensi dominan + level relatif dBFS. */
export function analyzeAudio(samples: ArrayLike<number>, sampleRate: number): AudioAnalysis {
  if (samples.length < 64 || !(sampleRate > 0)) {
    return {
      dominant: unavailable('Butuh minimal 64 sampel audio'),
      level: unavailable('Butuh minimal 64 sampel audio', 'dBFS'),
      spectrum: EMPTY_SPECTRUM,
      db: -Infinity,
      valid: false,
    };
  }
  const spec = magnitudeSpectrum(samples, sampleRate);
  const maxHz = Math.min(20000, sampleRate / 2);
  const peak = dominantFrequency(spec, 40, maxHz);
  const levelDb = 20 * Math.log10(Math.max(rms(samples), 1e-9));
  const level = measurable(
    Math.round(levelDb * 10) / 10,
    'dBFS',
    1,
    70,
    'Level relatif RMS dalam dBFS (0 dBFS = skala digital penuh). BUKAN dB SPL — tanpa kalibrasi mikrofon, nilai hanya bisa dibandingkan dengan pengukuran lain di perangkat yang sama.'
  );
  if (!peak) {
    return {
      dominant: measurable(0, 'Hz', spec.df / 2, 10, `Tidak ada puncak di atas 40 Hz (FFT ${spec.mags.length * 2 - 2} titik, laju ${sampleRate} Hz)`),
      level,
      spectrum: spec,
      db: levelDb,
      valid: false,
    };
  }
  const conf = peak.magnitude < 1e-6 ? 5 : clamp(Math.round(100 * (1 - 1 / Math.max(peak.prominence, 1))), 5, 95);
  const dominant = measurable(
    peak.freq,
    'Hz',
    spec.df / 2,
    conf,
    `FFT ${spec.mags.length * 2 - 2} titik (Hann) pada ${sampleRate} Hz, puncak dominan 40–${maxHz.toFixed(0)} Hz dengan interpolasi parabolik; resolusi ${spec.df.toFixed(1)} Hz, ketidakpastian = setengah lebar bin; keyakinan dari rasio puncak/median (${peak.prominence.toFixed(1)}×).`
  );
  return { dominant, level, spectrum: spec, db: levelDb, valid: conf >= 30 };
}

export class TelingaModule implements SensorModule {
  readonly meta: ModuleMeta = metaOf('telinga');
  onUpdate?: (a: AudioAnalysis) => void;
  last: AudioAnalysis | null = null;
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private analyser: AnalyserNode | null = null;
  private timer: number | null = null;
  private buf: Float32Array = new Float32Array(TELINGA_FFT);

  isSupported(): boolean {
    return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof AudioContext !== 'undefined';
  }

  /** Tidak ada kalibrasi absolut yang mungkin tanpa sumber acuan. */
  async calibrate(): Promise<void> {
    this.last = null;
  }

  async start(): Promise<void> {
    if (!this.isSupported()) throw new Error('Mikrofon (getUserMedia / Web Audio) tidak tersedia di browser ini');
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    this.ctx = new AudioContext();
    const src = this.ctx.createMediaStreamSource(this.stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = TELINGA_FFT;
    this.analyser.smoothingTimeConstant = 0;
    src.connect(this.analyser);
    this.buf = new Float32Array(TELINGA_FFT);
    this.timer = window.setInterval(() => {
      const a = this.sample();
      this.last = a;
      this.onUpdate?.(a);
    }, 150);
  }

  sample(): AudioAnalysis {
    const sr = this.ctx?.sampleRate ?? 48000;
    if (!this.analyser) return analyzeAudio([], sr);
    this.analyser.getFloatTimeDomainData(this.buf);
    return analyzeAudio(this.buf, sr);
  }

  async stop(): Promise<void> {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.analyser = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx) {
      try {
        await ctx.close();
      } catch {
        // konteks sudah tertutup
      }
    }
  }

  async read(): Promise<Measurement[]> {
    const a = this.last ?? this.sample();
    this.last = a;
    return [a.dominant, a.level];
  }
}

export interface AudioBurst {
  samples: Float32Array;
  sampleRate: number;
}

/** Rekam mikrofon mentah selama durasi tertentu lalu tutup lagi. */
export async function captureAudioBurst(durationMs: number): Promise<AudioBurst> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  const ctx = new AudioContext();
  const sr = ctx.sampleRate;
  const src = ctx.createMediaStreamSource(stream);
  const chunks: Float32Array[] = [];
  const proc = ctx.createScriptProcessor(4096, 1, 1);
  proc.onaudioprocess = (ev: AudioProcessingEvent) => {
    chunks.push(new Float32Array(ev.inputBuffer.getChannelData(0)));
  };
  const mute = ctx.createGain();
  mute.gain.value = 0;
  src.connect(proc);
  proc.connect(mute);
  mute.connect(ctx.destination);
  await new Promise<void>((r) => setTimeout(r, durationMs));
  try {
    proc.disconnect();
    src.disconnect();
  } catch {
    // sudah terputus
  }
  stream.getTracks().forEach((t) => t.stop());
  try {
    await ctx.close();
  } catch {
    // sudah tertutup
  }
  const total = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Float32Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return { samples: out, sampleRate: sr };
}
