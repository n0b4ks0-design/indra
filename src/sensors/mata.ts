import { applyHomography, computeHomography, type Pt } from '../dsp/homography';
import { clamp, measurable, unavailable, metaOf, type Measurement, type ModuleMeta } from '../core/types';
import type { SensorModule } from '../core/plugin';

/** Ukuran kartu ID-1 (ISO/IEC 7810): 85,60 × 53,98 mm. */
export const CARD = { widthMm: 85.6, heightMm: 53.98 };
/** Urutan: kiri-atas, kanan-atas, kanan-bawah, kiri-bawah. */
export type CardQuad = [Pt, Pt, Pt, Pt];
const RECT: Pt[] = [
  [0, 0],
  [CARD.widthMm, 0],
  [CARD.widthMm, CARD.heightMm],
  [0, CARD.heightMm],
];
const DIRECTIONS: Pt[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function signedArea(pts: Pt[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

/** Validasi urutan & bentuk segi empat kartu. null = valid. */
export function validateQuad(quad: CardQuad): string | null {
  for (const p of quad) {
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) return 'Titik sudut tidak valid';
  }
  if (Math.abs(signedArea(quad)) < 400) return 'Sudut kartu tidak berurutan atau terlalu kecil (butuh ≥ 400 px²)';
  if (signedArea(quad) < 0) return 'Urutan sudut terbalik — ketuk searah jarum jam mulai kiri-atas';
  for (let i = 0; i < 4; i++) {
    const a = quad[i];
    const b = quad[(i + 1) % 4];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 20) return 'Sisi kartu terlalu pendek di foto — dekati kartu';
  }
  for (let i = 0; i < 4; i++) {
    const p0 = quad[i];
    const p1 = quad[(i + 1) % 4];
    const p2 = quad[(i + 2) % 4];
    const cross = (p1[0] - p0[0]) * (p2[1] - p1[1]) - (p1[1] - p0[1]) * (p2[0] - p1[0]);
    if (cross <= 0) return 'Segi empat kartu cekung atau menyilang — ulangi keempat sudut';
  }
  return null;
}

function cardHomography(quad: CardQuad): number[] | null {
  return computeHomography(quad as unknown as Pt[], RECT);
}

function confidenceFrom(minSidePx: number, relErr: number): number {
  return clamp(Math.round(100 * Math.min(1, minSidePx / 220) * Math.exp(-4 * relErr)), 5, 95);
}

function minCardSidePx(quad: CardQuad): number {
  const w = Math.hypot(quad[1][0] - quad[0][0], quad[1][1] - quad[0][1]);
  const h = Math.hypot(quad[3][0] - quad[0][0], quad[3][1] - quad[0][1]);
  return Math.min(w, h);
}

export interface DistanceResult {
  distance: Measurement;
  valid: boolean;
  reason?: string;
}

/** Ukur jarak dua titik (piksel foto) pada bidang kartu. pxError = perkiraan galat ketuk (piksel). */
export function cardMeasure(quad: CardQuad, a: Pt, b: Pt, pxError = 2): DistanceResult {
  const err = validateQuad(quad);
  if (err) return { distance: unavailable(err, 'mm'), valid: false, reason: err };
  const H = cardHomography(quad);
  if (!H) return { distance: unavailable('Homografi gagal dihitung (kartu terlalu miring?)', 'mm'), valid: false, reason: 'homografi gagal' };
  if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 4) {
    const reason = 'Dua titik ukur terlalu dekat di foto (< 4 px) — perbesar foto atau pilih titik yang lebih berjauhan';
    return { distance: unavailable(reason, 'mm'), valid: false, reason };
  }
  const dist = (q: CardQuad, p: Pt, p2: Pt): number => {
    const h = computeHomography(q as unknown as Pt[], RECT);
    if (!h) return NaN;
    const A = applyHomography(h, p);
    const B = applyHomography(h, p2);
    return Math.hypot(A[0] - B[0], A[1] - B[1]);
  };
  const pa = applyHomography(H, a);
  const pb = applyHomography(H, b);
  const value = Math.hypot(pa[0] - pb[0], pa[1] - pb[1]);
  if (!Number.isFinite(value) || value <= 0) {
    return { distance: unavailable('Pemetaan homografi tidak valid untuk titik ini', 'mm'), valid: false, reason: 'pemetaan tidak valid' };
  }
  // Ketidakpastian: geser tiap sudut kartu dan tiap titik ukur sebesar ±pxError, ambil simpangan terbesar.
  let maxDev = 0;
  for (let c = 0; c < 4; c++) {
    for (const d of DIRECTIONS) {
      const q = quad.map((p, i) => (i === c ? [p[0] + d[0] * pxError, p[1] + d[1] * pxError] : p)) as CardQuad;
      const v = dist(q, a, b);
      if (Number.isFinite(v)) maxDev = Math.max(maxDev, Math.abs(v - value));
    }
  }
  for (const d of DIRECTIONS) {
    const va = dist(quad, [a[0] + d[0] * pxError, a[1] + d[1] * pxError], b);
    const vb = dist(quad, a, [b[0] + d[0] * pxError, b[1] + d[1] * pxError]);
    if (Number.isFinite(va)) maxDev = Math.max(maxDev, Math.abs(va - value));
    if (Number.isFinite(vb)) maxDev = Math.max(maxDev, Math.abs(vb - value));
  }
  const uncertainty = Math.max(maxDev, 0.1);
  const side = minCardSidePx(quad);
  const method = `Homografi 4 sudut kartu ID-1 (85,60 × 53,98 mm) ke bidang mm; ketidakpastian = simpangan jarak terbesar saat tiap sudut dan titik digeser ±${pxError} px; keyakinan dari sisi terpendek kartu di foto (${side.toFixed(0)} px) dan galat relatif; syarat: benda dan kartu sebidang.`;
  return {
    distance: measurable(value, 'mm', uncertainty, confidenceFrom(side, uncertainty / value), method),
    valid: true,
  };
}

export interface AreaResult {
  area: Measurement;
  valid: boolean;
  reason?: string;
}

/** Luas poligon (piksel foto) pada bidang kartu, dalam mm². */
export function cardArea(quad: CardQuad, pts: Pt[], pxError = 2): AreaResult {
  const err = validateQuad(quad);
  if (err) return { area: unavailable(err, 'mm²'), valid: false, reason: err };
  if (pts.length < 3) return { area: unavailable('Butuh minimal 3 titik sudut bangun', 'mm²'), valid: false, reason: 'titik kurang' };
  if (pts.length > 16) return { area: unavailable('Maksimal 16 titik sudut', 'mm²'), valid: false, reason: 'titik berlebih' };
  if (Math.abs(signedArea(pts)) < 16) return { area: unavailable('Bangun terlalu kecil di foto (< 16 px²)', 'mm²'), valid: false, reason: 'terlalu kecil' };
  const areaOf = (q: CardQuad, poly: Pt[]): number => {
    const h = computeHomography(q as unknown as Pt[], RECT);
    if (!h) return NaN;
    const mapped = poly.map((p) => applyHomography(h, p));
    if (mapped.some((m) => !Number.isFinite(m[0]) || !Number.isFinite(m[1]))) return NaN;
    return Math.abs(signedArea(mapped));
  };
  const value = areaOf(quad, pts);
  if (!Number.isFinite(value) || value <= 0) return { area: unavailable('Pemetaan homografi tidak valid untuk bangun ini', 'mm²'), valid: false, reason: 'pemetaan tidak valid' };
  let maxDev = 0;
  for (let c = 0; c < 4; c++) {
    for (const d of DIRECTIONS) {
      const q = quad.map((p, i) => (i === c ? [p[0] + d[0] * pxError, p[1] + d[1] * pxError] : p)) as CardQuad;
      const v = areaOf(q, pts);
      if (Number.isFinite(v)) maxDev = Math.max(maxDev, Math.abs(v - value));
    }
  }
  pts.forEach((p, idx) => {
    for (const d of DIRECTIONS) {
      const poly = pts.map((q, i) => (i === idx ? [q[0] + d[0] * pxError, q[1] + d[1] * pxError] : q)) as Pt[];
      const v = areaOf(quad, poly);
      if (Number.isFinite(v)) maxDev = Math.max(maxDev, Math.abs(v - value));
    }
  });
  const uncertainty = Math.max(maxDev, 0.1);
  const side = minCardSidePx(quad);
  const method = `Luas poligon ${pts.length} titik lewat homografi kartu ID-1 ke bidang mm (rumus shoelace); ketidakpastian = simpangan luas terbesar saat tiap sudut kartu dan titik bangun digeser ±${pxError} px; keyakinan dari sisi terpendek kartu (${side.toFixed(0)} px) dan galat relatif; syarat: benda dan kartu sebidang.`;
  return { area: measurable(value, 'mm²', uncertainty, confidenceFrom(side, uncertainty / value), method), valid: true };
}

export class MataModule implements SensorModule {
  readonly meta: ModuleMeta = metaOf('mata');
  private last: Measurement[] = [];

  isSupported(): boolean {
    return typeof navigator !== 'undefined' && (!!navigator.mediaDevices?.getUserMedia || typeof FileReader !== 'undefined');
  }

  async calibrate(): Promise<void> {
    // Kalibrasi terjadi per pengukuran: validasi 4 sudut kartu ID-1.
  }

  async start(): Promise<void> {
    // Gambar dimuat lewat panel UI (kamera atau berkas).
  }

  async stop(): Promise<void> {
    // Tidak ada sumber daya yang ditahan.
  }

  async read(): Promise<Measurement[]> {
    return this.last;
  }

  setLast(m: Measurement[]): void {
    this.last = m;
  }
}
