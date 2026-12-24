import { clamp } from '../core/types';
import { kvGet, kvSet } from '../memory/db';

export type HeatKind = 'bising' | 'magnet' | 'cahaya';

export interface HeatPoint {
  id: string;
  kind: HeatKind;
  /** Koordinat ruangan dalam meter. */
  x: number;
  y: number;
  value: number;
  unit: string;
  at: number;
}

/** Inverse-distance weighting. null bila tidak ada titik. */
export function idw(points: HeatPoint[], x: number, y: number, power = 2): number | null {
  if (points.length === 0) return null;
  let num = 0;
  let den = 0;
  for (const p of points) {
    const d2 = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (d2 < 1e-9) return p.value;
    const w = 1 / Math.pow(d2, power / 2);
    num += w * p.value;
    den += w;
  }
  return num / den;
}

const STOPS: [number, [number, number, number]][] = [
  [0, [30, 70, 160]],
  [0.35, [0, 170, 200]],
  [0.6, [40, 200, 110]],
  [0.8, [240, 210, 40]],
  [1, [235, 70, 50]],
];

/** Skala warna biru → sian → hijau → kuning → merah untuk t 0..1. */
export function heatRgb(t: number): [number, number, number] {
  const c = clamp(t, 0, 1);
  for (let i = 0; i < STOPS.length - 1; i++) {
    const [a, ca] = STOPS[i];
    const [b, cb] = STOPS[i + 1];
    if (c <= b) {
      const u = (c - a) / (b - a);
      return [Math.round(ca[0] + (cb[0] - ca[0]) * u), Math.round(ca[1] + (cb[1] - ca[1]) * u), Math.round(ca[2] + (cb[2] - ca[2]) * u)];
    }
  }
  return STOPS[STOPS.length - 1][1];
}

const KEY = 'heatmap:points';

export async function loadHeatPoints(): Promise<HeatPoint[]> {
  return (await kvGet<HeatPoint[]>(KEY)) ?? [];
}

export async function saveHeatPoints(points: HeatPoint[]): Promise<void> {
  await kvSet(KEY, points);
}
