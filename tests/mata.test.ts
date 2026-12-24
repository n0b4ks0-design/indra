import { describe, it, expect } from 'vitest';
import { applyHomography, computeHomography, type Pt } from '../src/dsp/homography';
import { CARD, cardArea, cardMeasure, validateQuad, type CardQuad } from '../src/sensors/mata';

const RECT: Pt[] = [
  [0, 0],
  [CARD.widthMm, 0],
  [CARD.widthMm, CARD.heightMm],
  [0, CARD.heightMm],
];

describe('Homografi', () => {
  it('memetakan 4 titik sumber ke 4 titik tujuan dengan tepat', () => {
    const dst: Pt[] = [
      [10, 20],
      [310, 40],
      [290, 240],
      [30, 220],
    ];
    const H = computeHomography(RECT, dst);
    expect(H).not.toBeNull();
    RECT.forEach((p, i) => {
      const q = applyHomography(H!, p);
      expect(q[0]).toBeCloseTo(dst[i][0], 6);
      expect(q[1]).toBeCloseTo(dst[i][1], 6);
    });
  });

  it('null untuk kurang dari 4 titik', () => {
    expect(computeHomography([[0, 0]], [[1, 1]])).toBeNull();
  });
});

describe('Mata: validasi kartu', () => {
  it('menerima persegi panjang sejajar sumbu', () => {
    const h = (300 * CARD.heightMm) / CARD.widthMm;
    const quad: CardQuad = [
      [100, 100],
      [400, 100],
      [400, 100 + h],
      [100, 100 + h],
    ];
    expect(validateQuad(quad)).toBeNull();
  });

  it('menolak urutan sudut terbalik', () => {
    const h = (300 * CARD.heightMm) / CARD.widthMm;
    const quad: CardQuad = [
      [100, 100],
      [100, 100 + h],
      [400, 100 + h],
      [400, 100],
    ];
    expect(validateQuad(quad)).not.toBeNull();
    const res = cardMeasure(quad, [120, 120], [380, 120]);
    expect(res.valid).toBe(false);
    expect(res.distance.value).toBeNull();
  });

  it('menolak kartu terlalu kecil', () => {
    const quad: CardQuad = [
      [0, 0],
      [10, 0],
      [10, 6],
      [0, 6],
    ];
    expect(validateQuad(quad)).not.toBeNull();
  });
});

describe('Mata: pengukuran jarak', () => {
  it('mengukur 57,07 mm pada kartu lurus 300 px', () => {
    const scale = 300 / CARD.widthMm; // px per mm
    const h = CARD.heightMm * scale;
    const quad: CardQuad = [
      [100, 100],
      [400, 100],
      [400, 100 + h],
      [100, 100 + h],
    ];
    const res = cardMeasure(quad, [150, 150], [350, 150]);
    expect(res.valid).toBe(true);
    const expected = 200 / scale;
    expect(res.distance.value!).toBeCloseTo(expected, 1);
    expect(res.distance.unit).toBe('mm');
    expect(res.distance.uncertainty!).toBeGreaterThan(0);
    expect(res.distance.uncertainty!).toBeLessThan(3);
    expect(res.distance.confidence).toBeGreaterThan(50);
    expect(res.distance.method).toContain('sebidang');
  });

  it('mengoreksi perspektif: titik yang dipetakan balik menghasilkan jarak asli', () => {
    const quad: CardQuad = [
      [100, 100],
      [400, 120],
      [380, 320],
      [120, 300],
    ];
    // mm → piksel foto
    const Hinv = computeHomography(RECT, quad as unknown as Pt[]);
    expect(Hinv).not.toBeNull();
    const mmA: Pt = [10, 10];
    const mmB: Pt = [75, 45];
    const a = applyHomography(Hinv!, mmA);
    const b = applyHomography(Hinv!, mmB);
    const expected = Math.hypot(mmB[0] - mmA[0], mmB[1] - mmA[1]);
    const res = cardMeasure(quad, a, b);
    expect(res.valid).toBe(true);
    expect(res.distance.value!).toBeCloseTo(expected, 1);
    expect(res.distance.uncertainty!).toBeGreaterThan(0.1);
  });

  it('menolak dua titik yang terlalu dekat di foto', () => {
    const scale = 300 / CARD.widthMm;
    const quad: CardQuad = [
      [100, 100],
      [400, 100],
      [400, 100 + CARD.heightMm * scale],
      [100, 100 + CARD.heightMm * scale],
    ];
    const res = cardMeasure(quad, [200, 200], [201, 200]);
    expect(res.valid).toBe(false);
    expect(res.distance.value).toBeNull();
  });
});

describe('Mata: luas', () => {
  it('mengukur persegi 20 mm × 20 mm = 400 mm²', () => {
    const scale = 300 / CARD.widthMm;
    const quad: CardQuad = [
      [100, 100],
      [400, 100],
      [400, 100 + CARD.heightMm * scale],
      [100, 100 + CARD.heightMm * scale],
    ];
    const p = (mmx: number, mmy: number): Pt => [100 + mmx * scale, 100 + mmy * scale];
    const pts: Pt[] = [p(10, 10), p(30, 10), p(30, 30), p(10, 30)];
    const res = cardArea(quad, pts);
    expect(res.valid).toBe(true);
    expect(res.area.unit).toBe('mm²');
    expect(res.area.value!).toBeCloseTo(400, 0);
    expect(res.area.uncertainty!).toBeGreaterThan(0);
    expect(res.area.confidence).toBeGreaterThan(30);
  });

  it('menolak bangun dengan kurang dari 3 titik', () => {
    const quad: CardQuad = [
      [100, 100],
      [400, 100],
      [400, 290],
      [100, 290],
    ];
    const res = cardArea(quad, [
      [150, 150],
      [200, 150],
    ]);
    expect(res.valid).toBe(false);
    expect(res.area.value).toBeNull();
  });
});
