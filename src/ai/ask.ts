import { aiComplete, isAIEnabled } from './provider';
import { summaryLines } from './summary';
import type { Entry } from '../core/store';

export interface AskAnswer {
  answer: string;
  source: 'ai' | 'lokal';
  used: Entry[];
}

const TOPIC: [RegExp, string[]][] = [
  [/kipas|motor|mesin|getar|berisik|bising|suara|bunyi|berdengung/i, ['getar', 'telinga']],
  [/terang|cahaya|gelap|kedip|lampu|remang/i, ['cahaya']],
  [/magnet|logam|kompas/i, ['medan']],
  [/jarak|ruang|pantul|gema|echo|gaung/i, ['gema']],
  [/jantung|nadi|denyut|bpm/i, ['nadi']],
  [/suhu|lembap|gas|satelit|derajat/i, ['satelit']],
  [/panjang|luas|ukuran benda/i, ['mata']],
];

export function pickEntries(question: string, entries: Entry[]): Entry[] {
  const valid = entries.filter((e) => e.measurement.value !== null);
  const mods = new Set<string>();
  for (const [re, ms] of TOPIC) if (re.test(question)) ms.forEach((m) => mods.add(m));
  const picked = mods.size > 0 ? valid.filter((e) => mods.has(e.module)) : valid;
  return picked.length > 0 ? picked : valid;
}

export const ASK_SYSTEM =
  'Kamu asisten INDRA. Jawab HANYA berdasarkan angka ringkasan yang diberikan. Jangan mengarang angka. ' +
  'Sebut ketidakpastian dan keyakinan bila relevan. Jika angka tidak cukup untuk menjawab, katakan terus terang dan sebut pengukuran yang perlu dilakukan. ' +
  'Bahasa Indonesia, singkat, maksimal 6 kalimat.';

export async function answerRoom(question: string, entries: Entry[]): Promise<AskAnswer> {
  const used = pickEntries(question, entries);
  if (used.length === 0) {
    return {
      answer: 'Belum ada angka terukur. Jalankan modul dulu (Getar, Telinga, Gema, Cahaya, dst.), lalu tanya lagi.',
      source: 'lokal',
      used,
    };
  }
  const localText =
    'Mode lokal (AI tidak aktif). Angka yang relevan:\n' + summaryLines(used).join('\n') +
    '\n\nSaran: bandingkan dengan kondisi normal memakai Mesin Waktu, atau aktifkan AI di panel Detektif untuk jawaban bahasa biasa.';
  if (!isAIEnabled()) return { answer: localText, source: 'lokal', used };
  try {
    const text = await aiComplete(ASK_SYSTEM, `Pertanyaan: ${question}\n\nRingkasan angka:\n${summaryLines(used).join('\n')}`);
    return { answer: text, source: 'ai', used };
  } catch (e) {
    return { answer: 'AI gagal (' + (e as Error).message + ').\n\n' + localText, source: 'lokal', used };
  }
}
