import { kvDel, kvGetPrefix, kvSet } from '../memory/db';
import type { Entry } from '../core/store';

/** Garis dasar "kondisi normal" untuk Mesin Waktu. */
export interface TimeBaseline {
  id: string;
  module: string;
  action: string;
  label: string;
  mean: number;
  unit: string;
  uncertainty: number;
  createdAt: number;
}

export interface ChangeResult {
  changed: boolean;
  diff: number;
  tolerance: number;
  message: string;
}

/** Bandingkan angka sekarang dengan garis dasar. Toleransi = max(3×ketidakpastian, 5% |mean|). */
export function checkChange(current: number, base: TimeBaseline): ChangeResult {
  const tolerance = Math.max(3 * base.uncertainty, 0.05 * Math.abs(base.mean), 1e-9);
  const diff = current - base.mean;
  const changed = Math.abs(diff) > tolerance;
  return {
    changed,
    diff,
    tolerance,
    message: changed
      ? `Berubah: ${base.label} sekarang ${current} ${base.unit} (dasar ${base.mean} ${base.unit} ± ${base.uncertainty}); selisih ${diff.toFixed(3)} > toleransi ${tolerance.toFixed(3)} ${base.unit}`
      : `Stabil: ${base.label} ${current} ${base.unit} masih dalam toleransi ± ${tolerance.toFixed(3)} ${base.unit} dari dasar ${base.mean} ${base.unit}`,
  };
}

const PREFIX = 'tm:';
export const TM_PREFIX = PREFIX;

export async function saveBaseline(entry: Entry): Promise<TimeBaseline> {
  const m = entry.measurement;
  if (m.value === null) throw new Error('Tidak bisa menyimpan garis dasar dari nilai "tidak tersedia"');
  const base: TimeBaseline = {
    id: PREFIX + entry.module + ':' + entry.action,
    module: entry.module,
    action: entry.action,
    label: entry.label,
    mean: m.value,
    unit: m.unit,
    uncertainty: m.uncertainty ?? 0,
    createdAt: Date.now(),
  };
  await kvSet(base.id, base);
  return base;
}

export async function listBaselines(): Promise<TimeBaseline[]> {
  const rows = await kvGetPrefix<TimeBaseline>(PREFIX);
  return rows.map((r) => r.value).sort((a, b) => b.createdAt - a.createdAt);
}

export async function deleteBaseline(id: string): Promise<void> {
  await kvDel(id);
}
