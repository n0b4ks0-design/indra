import { mean, stddev } from '../dsp/stats';
import { clamp, measurable, unavailable, metaOf, type Measurement, type ModuleMeta } from '../core/types';
import type { SensorModule } from '../core/plugin';

export interface FieldAnalysis {
  magnitude: Measurement;
  valid: boolean;
  components: [number, number, number] | null;
  samples: number;
}

/** Analisis bacaan magnetometer (µT): besaran vektor rata-rata + sebaran. */
export function analyzeField(samples: [number, number, number][]): FieldAnalysis {
  if (samples.length < 5) {
    return { magnitude: unavailable(`Butuh minimal 5 bacaan magnetometer (baru ${samples.length})`, 'µT'), valid: false, components: null, samples: samples.length };
  }
  const mags = samples.map(([x, y, z]) => Math.hypot(x, y, z));
  const m = mean(mags);
  const sd = stddev(mags);
  const cx = mean(samples.map((s) => s[0]));
  const cy = mean(samples.map((s) => s[1]));
  const cz = mean(samples.map((s) => s[2]));
  const confidence = clamp(Math.round(90 - Math.min(60, (sd / Math.max(m, 0.01)) * 200)), 10, 90);
  return {
    magnitude: measurable(
      m,
      'µT',
      Math.max(sd, 0.1),
      confidence,
      `Rata-rata besaran vektor medan dari ${samples.length} bacaan magnetometer; ketidakpastian = simpangan baku bacaan; keyakinan turun bila bacaan tidak stabil. Arah sumbu mengikuti orientasi HP; nilai absolut bergantung pada kalibrasi pabrikan ponsel.`
    ),
    valid: true,
    components: [cx, cy, cz],
    samples: samples.length,
  };
}

type MagnetometerCtor = new (opts?: { frequency?: number }) => {
  x: number | null;
  y: number | null;
  z: number | null;
  start(): void;
  stop(): void;
  addEventListener(type: string, fn: () => void): void;
  removeEventListener(type: string, fn: () => void): void;
};

export class MedanModule implements SensorModule {
  readonly meta: ModuleMeta = metaOf('medan');
  onUpdate?: (a: FieldAnalysis) => void;
  last: FieldAnalysis | null = null;
  private sensor: InstanceType<MagnetometerCtor> | null = null;
  private buf: [number, number, number][] = [];
  private timer: number | null = null;

  private reading = (): void => {
    const s = this.sensor;
    if (!s || s.x == null || s.y == null || s.z == null) return;
    this.buf.push([s.x, s.y, s.z]);
    if (this.buf.length > 200) this.buf.shift();
  };

  isSupported(): boolean {
    return typeof window !== 'undefined' && 'Magnetometer' in window;
  }

  async calibrate(): Promise<void> {
    this.buf = [];
    this.last = null;
  }

  async start(): Promise<void> {
    if (!this.isSupported()) throw new Error('Magnetometer tidak tersedia di browser ini');
    const Ctor = (window as unknown as { Magnetometer?: MagnetometerCtor }).Magnetometer;
    if (!Ctor) throw new Error('Magnetometer tidak tersedia di browser ini');
    this.buf = [];
    this.last = null;
    const sensor = new Ctor({ frequency: 20 });
    sensor.addEventListener('reading', this.reading);
    try {
      sensor.start();
    } catch (e) {
      sensor.removeEventListener('reading', this.reading);
      throw new Error('Magnetometer gagal diaktifkan: ' + (e as Error).message);
    }
    this.sensor = sensor;
    if (this.timer === null) {
      this.timer = window.setInterval(() => {
        if (this.buf.length >= 5) {
          const a = analyzeField(this.buf.slice());
          this.last = a;
          this.onUpdate?.(a);
        }
      }, 400);
    }
  }

  async stop(): Promise<void> {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.sensor) {
      try {
        this.sensor.stop();
      } catch {
        // sensor sudah berhenti
      }
      this.sensor.removeEventListener('reading', this.reading);
      this.sensor = null;
    }
  }

  async read(): Promise<Measurement[]> {
    const a = this.last ?? (this.buf.length >= 5 ? analyzeField(this.buf.slice()) : null);
    if (!a) return [unavailable('Belum ada data magnetometer — mulai sensor lalu tunggu minimal 1 detik', 'µT')];
    this.last = a;
    return [a.magnitude];
  }
}
