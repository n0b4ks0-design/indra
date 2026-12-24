// Kalibrasi linear sederhana: y = offset + gain * x. Disimpan di localStorage perangkat.
export interface LinearCal {
  offset: number;
  gain: number;
}

const PREFIX = 'indra:cal:';

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function getCal(id: string): LinearCal {
  const raw = storage()?.getItem(PREFIX + id);
  if (raw) {
    try {
      const c = JSON.parse(raw) as Partial<LinearCal>;
      if (typeof c.offset === 'number' && typeof c.gain === 'number') return { offset: c.offset, gain: c.gain };
    } catch {
      // nilai rusak → pakai default dan timpa
    }
  }
  return { offset: 0, gain: 1 };
}

export function setCal(id: string, cal: LinearCal): void {
  const s = storage();
  if (s) s.setItem(PREFIX + id, JSON.stringify(cal));
}

export function clearCal(id: string): void {
  storage()?.removeItem(PREFIX + id);
}

export function applyCal(id: string, x: number): number {
  const c = getCal(id);
  return c.offset + c.gain * x;
}
