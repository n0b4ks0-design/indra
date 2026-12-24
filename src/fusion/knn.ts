import { mean, stddev } from '../dsp/stats';
import { clamp } from '../core/types';

export interface KnnExample {
  label: string;
  features: number[];
}

export interface KnnResult {
  /** null = "tidak yakin" (jarak terdekat melebihi ambang). */
  label: string | null;
  confidence: number;
  nearestDistance: number;
  votes: Record<string, number>;
  reason?: string;
}

/**
 * k-NN di perangkat dengan normalisasi z-score per ciri.
 * Jika jarak terdekat > maxDistance → "tidak yakin".
 */
export function classifyKnn(examples: KnnExample[], query: number[], k = 3, maxDistance = 1.5): KnnResult {
  if (examples.length === 0) return { label: null, confidence: 0, nearestDistance: Infinity, votes: {}, reason: 'Belum ada contoh berlabel — latih dulu' };
  const dim = query.length;
  if (dim === 0) return { label: null, confidence: 0, nearestDistance: Infinity, votes: {}, reason: 'Ciri kosong' };
  if (examples.some((e) => e.features.length !== dim)) {
    return { label: null, confidence: 0, nearestDistance: Infinity, votes: {}, reason: 'Dimensi ciri contoh tidak cocok dengan kueri' };
  }
  const mu: number[] = [];
  const sd: number[] = [];
  for (let d = 0; d < dim; d++) {
    const col = examples.map((e) => e.features[d]);
    mu.push(mean(col));
    const s = stddev(col);
    sd.push(s > 1e-9 ? s : 1);
  }
  const norm = (v: number[]): number[] => v.map((x, d) => (x - mu[d]) / sd[d]);
  const nq = norm(query);
  const dists = examples
    .map((e) => {
      const ne = norm(e.features);
      let s = 0;
      for (let d = 0; d < dim; d++) s += (ne[d] - nq[d]) ** 2;
      return { label: e.label, dist: Math.sqrt(s) };
    })
    .sort((a, b) => a.dist - b.dist);
  const nearest = dists[0];
  if (!(nearest.dist <= maxDistance)) {
    return { label: null, confidence: 20, nearestDistance: nearest.dist, votes: {}, reason: `Terlalu jauh dari semua contoh (jarak ${nearest.dist.toFixed(2)} > ambang ${maxDistance})` };
  }
  const kk = Math.min(k, dists.length);
  const votes: Record<string, number> = {};
  for (let i = 0; i < kk; i++) votes[dists[i].label] = (votes[dists[i].label] ?? 0) + 1;
  const [best, bestVotes] = Object.entries(votes).sort((a, b) => b[1] - a[1])[0];
  const confidence = clamp(Math.round(100 * (bestVotes / kk) * Math.exp(-nearest.dist / maxDistance)), 0, 95);
  return { label: best, confidence, nearestDistance: nearest.dist, votes };
}
