import { xcorr } from '../dsp/correlation';
import { getCal, setCal } from '../core/calibration';
import { clamp, measurable, unavailable, metaOf, type Measurement, type ModuleMeta } from '../core/types';
import type { SensorModule } from '../core/plugin';

/** Cepat rambat bunyi di udara ~20 °C (m/s). */
export const SPEED_OF_SOUND = 343;

export interface EchoAnalysis {
  distance: Measurement;
  valid: boolean;
  reason?: string;
  tofS: number;
  peak: number;
  snr: number;
  directLag: number;
  echoLag: number;
}

/** Chirp linear f0→f1 dengan fade 5% di kedua ujung. */
export function makeChirp(sampleRate: number, f0 = 500, f1 = 6000, durationS = 0.02): Float32Array {
  const n = Math.max(16, Math.floor(sampleRate * durationS));
  const out = new Float32Array(n);
  const slope = (f1 - f0) / (n / sampleRate);
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    out[i] = Math.sin(2 * Math.PI * (f0 * t + 0.5 * slope * t * t));
  }
  const fade = Math.floor(n * 0.05);
  for (let i = 0; i < fade; i++) {
    const w = 0.5 - 0.5 * Math.cos((Math.PI * i) / fade);
    out[i] *= w;
    out[n - 1 - i] *= w;
  }
  return out;
}

export const MIN_PEAK = 0.12;
export const MIN_SNR = 5;

/**
 * Cari jarak dari rekaman: korelasi silang terhadap chirp, puncak pertama = jalur langsung,
 * puncak kuat berikutnya (setelah jeda 1 ms) = pantulan. Tolak jika puncak lemah.
 * offsetM = koreksi kalibrasi (meter).
 */
export function analyzeEcho(recorded: Float32Array, chirp: Float32Array, sampleRate: number, offsetM = 0): EchoAnalysis {
  const reject = (reason: string): EchoAnalysis => ({
    distance: unavailable(reason, 'm'),
    valid: false,
    reason,
    tofS: 0,
    peak: 0,
    snr: 0,
    directLag: -1,
    echoLag: -1,
  });
  const N = recorded.length;
  const M = chirp.length;
  const maxLag = N - M;
  if (maxLag < 10) return reject('Rekaman terlalu pendek untuk analisis gema');
  const r = xcorr(chirp, recorded);
  if (!(r.norm > 0)) return reject('Rekaman hening — tidak ada sinyal');
  const val = (lag: number) => r.corr[lag] / r.norm;
  let directLag = -1;
  let directPeak = -Infinity;
  for (let lag = 0; lag <= maxLag; lag++) {
    const v = val(lag);
    if (v > directPeak) {
      directPeak = v;
      directLag = lag;
    }
  }
  if (directPeak < 0.05) return reject(`Puncak langsung lemah (korelasi ${directPeak.toFixed(2)}) — chirp tidak terekam; perbesar volume atau dekatkan mikrofon`);
  const guard = Math.max(8, Math.round(0.001 * sampleRate));
  let echoLag = -1;
  let echoPeak = -Infinity;
  for (let lag = directLag + guard; lag <= maxLag; lag++) {
    const v = val(lag);
    if (v > echoPeak) {
      echoPeak = v;
      echoLag = lag;
    }
  }
  if (echoLag < 0) return reject('Tidak ada puncak pantulan setelah jalur langsung');
  let sq = 0;
  let cnt = 0;
  for (let lag = directLag + guard; lag <= maxLag; lag++) {
    if (Math.abs(lag - echoLag) <= guard) continue;
    const v = val(lag);
    sq += v * v;
    cnt++;
  }
  const noise = Math.sqrt(sq / Math.max(cnt, 1));
  const snr = echoPeak / Math.max(noise, 1e-12);
  if (echoPeak < MIN_PEAK || snr < MIN_SNR) {
    const reason = `Puncak pantulan lemah (korelasi ${echoPeak.toFixed(2)}, SNR ${snr.toFixed(1)}; syarat ≥ ${MIN_PEAK} dan ≥ ${MIN_SNR}) — hasil ditolak`;
    return { ...reject(reason), peak: echoPeak, snr, directLag, echoLag };
  }
  const tofS = (echoLag - directLag) / sampleRate;
  const value = (SPEED_OF_SOUND * tofS) / 2 + offsetM;
  if (!(value >= 0.05)) {
    const reason = `Jarak terhitung ${value.toFixed(3)} m terlalu dekat/negatif — tidak valid`;
    return { ...reject(reason), tofS, peak: echoPeak, snr, directLag, echoLag };
  }
  const uncertainty = SPEED_OF_SOUND / (2 * sampleRate) + 0.003; // ±1 sampel + pembulatan kecepatan bunyi
  const conf = clamp(Math.round(100 * Math.min(1, echoPeak * 2) * (1 - 1 / Math.min(snr, 100))), 5, 95);
  const cal = getCal('gema');
  const calNote = cal.offset !== 0 ? `; offset kalibrasi ${cal.offset.toFixed(3)} m` : '; belum dikalibrasi (offset 0) — kalibrasi pada jarak diketahui';
  const method = `Chirp ${chirp.length} sampel, korelasi silang ternormalisasi; tof = ${(tofS * 1000).toFixed(2)} ms (pantulan − jalur langsung); jarak = c·tof/2 + offset, c = ${SPEED_OF_SOUND} m/s; korelasi puncak ${echoPeak.toFixed(2)}, SNR ${snr.toFixed(1)}; ketidakpastian ±1 sampel (${sampleRate} Hz) + 3 mm${calNote}.`;
  return {
    distance: measurable(value, 'm', uncertainty, conf, method),
    valid: true,
    tofS,
    peak: echoPeak,
    snr,
    directLag,
    echoLag,
  };
}

export class GemaModule implements SensorModule {
  readonly meta: ModuleMeta = metaOf('gema');
  last: EchoAnalysis | null = null;
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private proc: ScriptProcessorNode | null = null;
  private chunks: Float32Array[] = [];
  private recording = false;

  isSupported(): boolean {
    return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof AudioContext !== 'undefined';
  }

  async calibrate(): Promise<void> {
    setCal('gema', { offset: 0, gain: 1 });
  }

  async start(): Promise<void> {
    if (!this.isSupported()) throw new Error('Mikrofon atau Web Audio tidak tersedia');
    if (this.ctx) return;
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    this.ctx = new AudioContext();
    const src = this.ctx.createMediaStreamSource(this.stream);
    const proc = this.ctx.createScriptProcessor(4096, 1, 1);
    proc.onaudioprocess = (ev: AudioProcessingEvent) => {
      if (this.recording) this.chunks.push(new Float32Array(ev.inputBuffer.getChannelData(0)));
    };
    const mute = this.ctx.createGain();
    mute.gain.value = 0;
    src.connect(proc);
    proc.connect(mute);
    mute.connect(this.ctx.destination);
    this.proc = proc;
  }

  private collect(): Float32Array {
    const total = this.chunks.reduce((s, c) => s + c.length, 0);
    const out = new Float32Array(total);
    let o = 0;
    for (const c of this.chunks) {
      out.set(c, o);
      o += c.length;
    }
    return out;
  }

  /** Pancarkan chirp lalu rekam pantulan. */
  async measure(): Promise<EchoAnalysis> {
    const ctx = this.ctx;
    if (!ctx || !this.proc) throw new Error('Audio belum aktif — tekan Aktifkan audio dulu');
    await ctx.resume();
    const sr = ctx.sampleRate;
    const chirp = makeChirp(sr);
    const buf = ctx.createBuffer(1, chirp.length, sr);
    buf.copyToChannel(chirp, 0);
    this.chunks = [];
    this.recording = true;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start();
    await new Promise<void>((r) => setTimeout(r, (chirp.length / sr + 0.35) * 1000));
    this.recording = false;
    const rec = this.collect();
    const res = analyzeEcho(rec, chirp, sr, getCal('gema').offset);
    this.last = res;
    return res;
  }

  /** Kalibrasi pada jarak diketahui (meter): offset = jarak diketahui − jarak mentah. */
  async calibrateAt(knownM: number): Promise<EchoAnalysis> {
    if (!(knownM > 0)) throw new Error('Jarak kalibrasi harus > 0 meter');
    const before = getCal('gema');
    setCal('gema', { offset: 0, gain: 1 });
    const raw = await this.measure();
    if (!raw.valid || raw.distance.value === null) {
      setCal('gema', before);
      throw new Error('Kalibrasi gagal: ' + raw.distance.method);
    }
    setCal('gema', { offset: knownM - raw.distance.value, gain: 1 });
    return this.measure();
  }

  async stop(): Promise<void> {
    this.recording = false;
    try {
      this.proc?.disconnect();
    } catch {
      // sudah terputus
    }
    this.proc = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx) {
      try {
        await ctx.close();
      } catch {
        // sudah tertutup
      }
    }
  }

  async read(): Promise<Measurement[]> {
    if (!this.last) return [unavailable('Belum ada pengukuran — tekan Ukur jarak')];
    return [this.last.distance];
  }
}
