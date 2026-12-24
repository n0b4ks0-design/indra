// Tipe dasar INDRA. Setiap hasil wajib: nilai, satuan, ketidakpastian, keyakinan 0–100, metode.
export type ModuleId = 'getar' | 'telinga' | 'mata' | 'gema' | 'medan' | 'cahaya' | 'nadi' | 'satelit';

export interface Measurement {
  /** null = tidak tersedia / tidak terukur. Jangan pernah diisi angka karangan. */
  value: number | null;
  unit: string;
  uncertainty: number | null;
  /** 0–100 */
  confidence: number;
  method: string;
}

export function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

export function unavailable(method: string, unit = ''): Measurement {
  return { value: null, unit, uncertainty: null, confidence: 0, method };
}

export function measurable(value: number, unit: string, uncertainty: number, confidence: number, method: string): Measurement {
  return {
    value,
    unit,
    uncertainty,
    confidence: clamp(Math.round(confidence), 0, 100),
    method,
  };
}

export interface ModuleMeta {
  id: ModuleId;
  name: string;
  purpose: string;
  source: string;
  limitation: string;
}

export const MODULES: ModuleMeta[] = [
  { id: 'getar', name: 'Getar', purpose: 'Kesehatan kipas dan motor: frekuensi dominan getaran', source: 'accelerometer (DeviceMotion)', limitation: 'Frekuensi terbatas oleh laju sensor' },
  { id: 'telinga', name: 'Telinga', purpose: 'Frekuensi dominan, level relatif, anomali bunyi mesin', source: 'mikrofon (Web Audio)', limitation: 'Desibel hanya relatif tanpa kalibrasi' },
  { id: 'mata', name: 'Mata', purpose: 'Panjang dan luas benda dari foto', source: 'kamera + kartu acuan ID-1 (85,60 × 53,98 mm)', limitation: 'Benda dan kartu harus sebidang' },
  { id: 'gema', name: 'Gema', purpose: 'Jarak dan ukuran ruangan', source: 'speaker + mikrofon', limitation: 'Eksperimental, terganggu bising' },
  { id: 'medan', name: 'Medan', purpose: 'Logam dan medan magnet', source: 'magnetometer', limitation: 'Sering tidak tersedia di browser' },
  { id: 'cahaya', name: 'Cahaya', purpose: 'Terang dan kedipan', source: 'kamera', limitation: 'Dibatasi frame rate kamera' },
  { id: 'nadi', name: 'Nadi', purpose: 'Denyut jantung sendiri (bukan alat medis)', source: 'kamera + senter', limitation: 'Bukan alat medis' },
  { id: 'satelit', name: 'Satelit', purpose: 'Suhu, kelembapan, jarak, gas', source: 'ESP32 via Bluetooth LE atau Serial', limitation: 'Perlu perangkat tambahan, bukan alat keselamatan' },
];

export function metaOf(id: ModuleId): ModuleMeta {
  const m = MODULES.find((x) => x.id === id);
  if (!m) throw new Error('Modul tidak dikenal: ' + id);
  return m;
}
