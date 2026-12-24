import { clamp, measurable, unavailable, type Measurement } from '../core/types';

export interface PendulumParams {
  lengthM: number;
  lengthUncertaintyM?: number;
  oscillations: number;
  durationS: number;
  timeUncertaintyS?: number;
}

/** Ayunan: g = 4π²L/T², T = durasi / jumlah ayunan. Asumsi ayunan kecil (< 15°). */
export function pendulumG(params: PendulumParams): Measurement {
  const { lengthM, lengthUncertaintyM = 0.005, oscillations, durationS, timeUncertaintyS = 0.2 } = params;
  if (!(lengthM > 0) || !(oscillations >= 1) || !(durationS > 0)) {
    return unavailable('Masukkan panjang tali, jumlah ayunan, dan durasi yang valid');
  }
  const T = durationS / oscillations;
  const sigmaT = timeUncertaintyS / oscillations;
  const g = (4 * Math.PI ** 2 * lengthM) / (T * T);
  const rel = Math.sqrt((lengthUncertaintyM / lengthM) ** 2 + (2 * sigmaT / T) ** 2);
  return measurable(
    g,
    'm/s²',
    g * rel,
    clamp(100 * (1 - 5 * rel), 5, 95),
    `g = 4π²L/T²; L = ${lengthM} m (± ${lengthUncertaintyM} m), ${oscillations} ayunan dalam ${durationS.toFixed(2)} s (± ${timeUncertaintyS} s reaksi), T = ${T.toFixed(3)} s; ketidakpastian dari perambatan galat; asumsi ayunan kecil (< 15°) dan tali ringan.`
  );
}

export interface ResonanceParams {
  freqHz: number;
  freqUncertaintyHz?: number;
  lengthM: number;
  lengthUncertaintyM?: number;
}

/** Resonansi pipa tertutup satu ujung: v = 4·f·L (nada dasar). */
export function soundSpeedResonance(params: ResonanceParams): Measurement {
  const { freqHz, freqUncertaintyHz = 2, lengthM, lengthUncertaintyM = 0.005 } = params;
  if (!(freqHz > 0) || !(lengthM > 0)) return unavailable('Masukkan frekuensi dan panjang kolom udara yang valid');
  const v = 4 * freqHz * lengthM;
  const rel = Math.sqrt((freqUncertaintyHz / freqHz) ** 2 + (lengthUncertaintyM / lengthM) ** 2);
  return measurable(
    v,
    'm/s',
    v * rel,
    clamp(100 * (1 - 4 * rel), 5, 90),
    `v = 4·f·L untuk pipa tertutup satu ujung (nada dasar); f = ${freqHz.toFixed(1)} Hz (± ${freqUncertaintyHz} Hz), L = ${lengthM} m (± ${lengthUncertaintyM} m); ketidakpastian dari perambatan galat; asumsi tabung lurus, suhu ruang.`
  );
}
