import { unavailable, type Measurement } from '../core/types';
import { aiComplete, extractJson, isAIEnabled } from './provider';

/**
 * Pabrik Indera: AI HANYA merangkai modul yang ada lewat konfigurasi JSON tervalidasi.
 * Tidak ada eval, tidak ada kode bebas, tidak ada modul/aksi di luar daftar putih.
 */
export const FACTORY_MODULES: Record<string, string[]> = {
  getar: ['dominant_frequency'],
  telinga: ['dominant_frequency', 'relative_level'],
  medan: ['magnitude'],
  cahaya: ['brightness', 'flicker'],
  gema: ['distance'],
  nadi: ['bpm'],
  satelit: ['suhu', 'kelembapan', 'jarak', 'gas'],
  mata: ['jarak', 'luas'],
};

export interface FactoryStep {
  module: string;
  action: string;
  label?: string;
}

export interface FactoryConfig {
  name: string;
  steps: FactoryStep[];
}

export type FactoryValidation = { ok: true; config: FactoryConfig } | { ok: false; errors: string[] };

export function validateFactoryConfig(raw: unknown): FactoryValidation {
  const errors: string[] = [];
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, errors: ['Konfigurasi harus objek JSON'] };
  const o = raw as Record<string, unknown>;
  if (typeof o.name !== 'string' || !o.name.trim() || o.name.length > 80) errors.push('name harus teks 1–80 karakter');
  const steps: FactoryStep[] = [];
  if (!Array.isArray(o.steps) || o.steps.length === 0) {
    errors.push('steps harus array berisi 1–8 langkah');
  } else if (o.steps.length > 8) {
    errors.push('steps maksimal 8 langkah');
  } else {
    o.steps.forEach((s, i) => {
      const n = i + 1;
      if (typeof s !== 'object' || s === null || Array.isArray(s)) {
        errors.push(`langkah ${n}: harus objek`);
        return;
      }
      const st = s as Record<string, unknown>;
      const mod = st.module;
      const act = st.action;
      if (typeof mod !== 'string' || !Object.prototype.hasOwnProperty.call(FACTORY_MODULES, mod)) {
        errors.push(`langkah ${n}: modul "${String(mod)}" tidak ada di daftar modul`);
        return;
      }
      if (typeof act !== 'string' || !FACTORY_MODULES[mod].includes(act)) {
        errors.push(`langkah ${n}: aksi "${String(act)}" tidak tersedia untuk modul ${mod} (pilihan: ${FACTORY_MODULES[mod].join(', ')})`);
        return;
      }
      if (st.label !== undefined && (typeof st.label !== 'string' || st.label.length > 60)) {
        errors.push(`langkah ${n}: label harus teks maksimal 60 karakter`);
        return;
      }
      steps.push({ module: mod, action: act, label: typeof st.label === 'string' ? st.label.trim() || undefined : undefined });
    });
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, config: { name: (o.name as string).trim(), steps } };
}

export interface FactoryResult {
  name: string;
  results: { label: string; measurement: Measurement }[];
}

/** Jalankan konfigurasi tervalidasi memakai angka terakhir tiap modul. */
export async function runFactory(config: FactoryConfig, lookup: (module: string, action: string) => Measurement | undefined): Promise<FactoryResult> {
  const results = config.steps.map((s) => {
    const label = s.label ?? `${s.module}/${s.action}`;
    const m = lookup(s.module, s.action);
    return {
      label,
      measurement: m ?? unavailable(`Belum ada pengukuran ${s.module} / ${s.action} — jalankan modulnya dulu`),
    };
  });
  return { name: config.name, results };
}

export function factorySystemPrompt(): string {
  const lines = Object.entries(FACTORY_MODULES).map(([mod, actions]) => `- ${mod}: ${actions.join(', ')}`);
  return (
    'Kamu perakit "Pabrik Indera" di INDRA. Kamu HANYA boleh membuat konfigurasi JSON, bukan kode. ' +
    'Modul dan aksi yang tersedia:\n' + lines.join('\n') + '\n' +
    'Balas JSON valid saja dengan bentuk {"name": string, "steps": [{"module": string, "action": string, "label": string}]}. ' +
    'Maksimal 8 langkah. Jangan menambah modul atau aksi lain. Jangan menulis kode atau perintah.'
  );
}

export function exampleFactoryConfig(): FactoryConfig {
  return {
    name: 'Pemeriksaan kipas',
    steps: [
      { module: 'getar', action: 'dominant_frequency', label: 'Frekuensi getaran kipas' },
      { module: 'telinga', action: 'dominant_frequency', label: 'Frekuensi bunyi kipas' },
      { module: 'telinga', action: 'relative_level', label: 'Level bunyi relatif' },
    ],
  };
}

/** Minta AI merakit konfigurasi, lalu validasi. Melempar error bila AI nonaktif atau JSON tidak valid. */
export async function askFactoryAI(request: string): Promise<FactoryValidation> {
  if (!isAIEnabled()) throw new Error('AI belum dikonfigurasi');
  const text = await aiComplete(factorySystemPrompt(), 'Permintaan pengguna: ' + request);
  const raw = extractJson(text);
  return validateFactoryConfig(raw);
}
