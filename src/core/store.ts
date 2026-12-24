import type { Measurement } from './types';

/** Penyimpanan angka terakhir per modul (di memori, hanya di perangkat). */
export interface Entry {
  module: string;
  action: string;
  label: string;
  measurement: Measurement;
  at: number;
}

const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();

export function record(module: string, action: string, label: string, measurement: Measurement): void {
  entries.set(module + ':' + action, { module, action, label, measurement, at: Date.now() });
  listeners.forEach((fn) => fn());
}

export function getLatest(module: string, action: string): Measurement | undefined {
  return entries.get(module + ':' + action)?.measurement;
}

export function listLatest(): Entry[] {
  return [...entries.values()];
}

/** Ringkasan angka valid saja — inilah yang boleh dikirim ke LLM. */
export function summary(): Entry[] {
  return [...entries.values()].filter((e) => e.measurement.value !== null);
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
