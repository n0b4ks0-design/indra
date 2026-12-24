import type { Measurement, ModuleMeta } from './types';

/**
 * Antarmuka plugin sensor INDRA.
 * Semua modul (termasuk Satelit) mengikuti bentuk ini.
 */
export interface SensorModule {
  readonly meta: ModuleMeta;
  /** false → UI wajib menulis "tidak tersedia". */
  isSupported(): boolean | Promise<boolean>;
  /** Kalibrasi atau reset kondisi awal. */
  calibrate(): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
  /** Hasil terakhir sebagai daftar Measurement (nilai null = tidak tersedia). */
  read(): Promise<Measurement[]>;
}
