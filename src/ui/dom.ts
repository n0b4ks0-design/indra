import type { Measurement } from '../core/types';
import { fmtNum } from '../ai/summary';

export function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] ?? c));
}

export function $<T extends Element = HTMLElement>(sel: string, root: ParentNode = document): T {
  const el = root.querySelector(sel);
  if (!el) throw new Error('Elemen tidak ditemukan: ' + sel);
  return el as unknown as T;
}

export function setStatus(el: HTMLElement, text: string, kind: 'ok' | 'err' | 'info' = 'info'): void {
  el.textContent = text;
  el.className = 'status ' + kind;
}

export function confClass(c: number): string {
  return c >= 70 ? 'good' : c >= 40 ? 'mid' : 'low';
}

export function measurementHtml(m: Measurement, title?: string): string {
  const c = Math.max(0, Math.min(100, Math.round(m.confidence)));
  const t = title ? `<div class="m-t">${esc(title)}</div>` : '';
  if (m.value === null) {
    return `<div class="m bad">${t}<div class="m-v">tidak tersedia</div><div class="m-m">${esc(m.method)}</div></div>`;
  }
  const unc = m.uncertainty !== null ? ` <span class="unc">± ${esc(fmtNum(m.uncertainty))}</span>` : '';
  return `<div class="m ${confClass(c)}">${t}<div class="m-v">${esc(fmtNum(m.value))}${unc} <span class="unit">${esc(m.unit)}</span></div><div class="conf"><span>keyakinan ${c}/100</span><div class="bar"><i style="width:${c}%"></i></div></div><div class="m-m">${esc(m.method)}</div></div>`;
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
