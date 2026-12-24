import { aiComplete, AIUnavailableError, extractJson, isAIEnabled } from './provider';
import { summaryLines } from './summary';
import type { Entry } from '../core/store';

export interface DetectiveAnswer {
  dugaan: string[];
  alternatif: string[];
  pengukuran_berikutnya: string[];
  source: 'ai' | 'lokal';
  note?: string;
}

export const DETECTIVE_SYSTEM =
  'Kamu "Detektif" di aplikasi INDRA. Kamu HANYA memakai angka ringkasan yang diberikan; jangan mengarang nilai. ' +
  'Balas JSON valid saja dengan bentuk {"dugaan":[string],"alternatif":[string],"pengukuran_berikutnya":[string]}. ' +
  'Setiap dugaan harus menyebut angka pendukung. Jika data tidak cukup, tulis itu di dugaan. Bahasa Indonesia. Maksimal 3 butir per daftar.';

export function localDetectiveHints(entries: Entry[]): DetectiveAnswer {
  const has = (mod: string) => entries.some((e) => e.module === mod && e.measurement.value !== null);
  const next: string[] = [];
  const dugaan: string[] = [];
  const alternatif: string[] = [];
  if (entries.some((e) => e.measurement.value === null)) dugaan.push('Ada modul yang hasilnya "tidak tersedia" — belum bisa dianalisis.');
  if (!has('getar')) next.push('Jalankan modul Getar saat mesin menyala untuk melihat frekuensi dominan.');
  if (!has('telinga')) next.push('Jalankan modul Telinga dan rekam kondisi normal untuk membandingkan spektrum.');
  if (!has('gema')) next.push('Ukur jarak pantulan dengan modul Gema untuk memeriksa ruang.');
  if (!has('cahaya')) next.push('Ukur kecerahan dan kedipan dengan modul Cahaya.');
  if (!has('medan')) next.push('Ukur medan magnet dengan modul Medan (jika tersedia di browser).');
  if (has('getar') && has('telinga')) alternatif.push('Bandingkan frekuensi dominan Getar dan Telinga: bila keduanya sama, sumber bunyi kemungkinan getaran mekanik yang sama.');
  if (next.length === 0) next.push('Ulangi pengukuran pada kondisi berbeda (mis. kecepatan kipas lain) lalu bandingkan angkanya.');
  if (dugaan.length === 0) dugaan.push('AI tidak aktif — belum ada dugaan otomatis. Baca angka ringkasan dan bandingkan sendiri.');
  if (alternatif.length === 0) alternatif.push('Aktifkan penyedia AI di panel Detektif untuk dugaan berbasis angka.');
  return { dugaan, alternatif, pengukuran_berikutnya: next, source: 'lokal', note: 'Mode lokal: tidak ada data yang dikirim ke luar perangkat.' };
}

export function parseDetectiveAnswer(text: string): DetectiveAnswer {
  const raw = extractJson(text);
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('Balasan AI bukan objek JSON');
  const o = raw as Record<string, unknown>;
  const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 8) : []);
  const dugaan = arr(o.dugaan);
  const alternatif = arr(o.alternatif);
  const pengukuran_berikutnya = arr(o.pengukuran_berikutnya);
  if (dugaan.length === 0) throw new Error('Balasan AI tidak berisi "dugaan"');
  return { dugaan, alternatif, pengukuran_berikutnya, source: 'ai' };
}

export async function runDetective(entries: Entry[]): Promise<DetectiveAnswer> {
  const valid = entries.filter((e) => e.measurement.value !== null);
  if (valid.length === 0) {
    return { dugaan: ['Belum ada angka terukur.'], alternatif: ['Jalankan minimal satu modul sensor dulu.'], pengukuran_berikutnya: ['Getar, Telinga, atau Gema'], source: 'lokal', note: 'Mode lokal: tidak ada data yang dikirim ke luar perangkat.' };
  }
  if (!isAIEnabled()) return localDetectiveHints(entries);
  try {
    const text = await aiComplete(DETECTIVE_SYSTEM, 'Ringkasan angka:\n' + summaryLines(valid).join('\n'));
    return parseDetectiveAnswer(text);
  } catch (e) {
    const local = localDetectiveHints(entries);
    const msg = e instanceof AIUnavailableError ? e.message : (e as Error).message;
    local.note = 'AI gagal (' + msg + '). Menampilkan saran lokal tanpa AI.';
    return local;
  }
}
