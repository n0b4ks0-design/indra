// Penyedia LLM yang bisa diganti. Kunci API TIDAK PERNAH ditanam di kode:
// pengguna memasukkannya sendiri dan hanya disimpan di sessionStorage (hilang saat tab ditutup).

export interface AIConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
}

const KEY = 'indra:ai';

export class AIUnavailableError extends Error {}

export function getAIConfig(): AIConfig | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as Partial<AIConfig>;
    if (typeof c.baseUrl === 'string' && typeof c.model === 'string' && typeof c.apiKey === 'string' && c.baseUrl && c.model && c.apiKey) {
      return { baseUrl: c.baseUrl, model: c.model, apiKey: c.apiKey };
    }
    return null;
  } catch {
    return null;
  }
}

export function setAIConfig(c: AIConfig): void {
  sessionStorage.setItem(KEY, JSON.stringify(c));
}

export function clearAIConfig(): void {
  sessionStorage.removeItem(KEY);
}

export function isAIEnabled(): boolean {
  return getAIConfig() !== null;
}

/** Panggil endpoint OpenAI-compatible /chat/completions. */
export async function aiComplete(system: string, user: string): Promise<string> {
  const cfg = getAIConfig();
  if (!cfg) throw new AIUnavailableError('AI belum dikonfigurasi');
  const url = cfg.baseUrl.replace(/\/+$/, '') + '/chat/completions';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.apiKey },
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0.2,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error('LLM membalas status HTTP ' + res.status);
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = data.choices?.[0]?.message?.content;
    if (!text) throw new Error('Balasan LLM kosong');
    return text;
  } finally {
    clearTimeout(timer);
  }
}

/** Ambil objek JSON pertama dari teks (boleh dibungkus pagar kode). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = (fenced ? fenced[1] : text).trim();
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('JSON tidak ditemukan dalam balasan');
  return JSON.parse(body.slice(start, end + 1));
}
