import type { Entry } from '../core/store';

export function fmtNum(v: number): string {
  if (!Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a === 0) return '0';
  if (a >= 1000) return v.toFixed(0);
  if (a >= 100) return v.toFixed(1);
  if (a >= 10) return v.toFixed(2);
  if (a >= 1) return v.toFixed(3);
  return v.toPrecision(2);
}

/** Ringkasan angka saja — tidak ada data mentah, tidak ada identitas. */
export function summaryLines(entries: Entry[]): string[] {
  return entries
    .filter((e) => e.measurement.value !== null)
    .map((e) => {
      const m = e.measurement;
      const unc = m.uncertainty !== null ? ` ± ${fmtNum(m.uncertainty)}` : '';
      return `- ${e.module}/${e.action} (${e.label}): ${fmtNum(m.value as number)}${unc} ${m.unit} | keyakinan ${m.confidence}/100 | ${m.method}`;
    });
}
