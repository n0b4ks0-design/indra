import type { Spectrum } from '../dsp/fft';
import { heatRgb } from '../features/heatmap';

export function fitCanvas(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth || 640;
  const h = canvas.clientHeight || 200;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D tidak tersedia');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return ctx;
}

export function drawSpectrum(canvas: HTMLCanvasElement, spec: Spectrum | null, opts: { maxHz?: number; markHz?: number; color?: string; label?: string } = {}): void {
  const ctx = fitCanvas(canvas);
  const w = canvas.clientWidth || 640;
  const h = canvas.clientHeight || 200;
  ctx.fillStyle = 'rgba(3,17,15,0.85)';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(57,255,182,0.12)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(0, (h * i) / 4);
    ctx.lineTo(w, (h * i) / 4);
    ctx.stroke();
  }
  if (!spec || spec.mags.length < 2 || !(spec.sampleRate > 0)) {
    ctx.fillStyle = 'rgba(160,220,200,0.6)';
    ctx.font = '12px ui-monospace, monospace';
    ctx.fillText(opts.label ?? 'menunggu data…', 10, 20);
    return;
  }
  const maxHz = opts.maxHz ?? spec.sampleRate / 2;
  const n = spec.mags.length;
  const vals: number[] = [];
  const freqs: number[] = [];
  let top = -Infinity;
  for (let i = 0; i < n; i++) {
    if (spec.freqs[i] > maxHz) break;
    const db = 20 * Math.log10(spec.mags[i] + 1e-9);
    freqs.push(spec.freqs[i]);
    vals.push(db);
    if (db > top) top = db;
  }
  if (!Number.isFinite(top)) top = 0;
  const bottom = top - 80;
  ctx.beginPath();
  ctx.strokeStyle = opts.color ?? '#39ffb6';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < vals.length; i++) {
    const x = (freqs[i] / maxHz) * w;
    const y = h - ((Math.max(vals[i], bottom) - bottom) / (top - bottom || 1)) * (h - 14) - 6;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.fillStyle = 'rgba(160,220,200,0.65)';
  ctx.font = '10px ui-monospace, monospace';
  for (let i = 0; i <= 4; i++) {
    const hz = (maxHz * i) / 4;
    ctx.fillText(hz >= 1000 ? (hz / 1000).toFixed(1) + ' kHz' : hz.toFixed(0) + ' Hz', Math.min(w - 46, (w * i) / 4 + 3), h - 4);
  }
  if (opts.markHz && opts.markHz > 0 && opts.markHz <= maxHz) {
    const x = (opts.markHz / maxHz) * w;
    ctx.strokeStyle = 'rgba(255,196,0,0.8)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

/** Spektrogram air terjun: tiap kolom = satu bingkai spektrum. */
export function drawSpectrogram(canvas: HTMLCanvasElement, frames: Float64Array[], sampleRate: number, maxHz = 6000): void {
  const ctx = fitCanvas(canvas);
  const w = canvas.clientWidth || 640;
  const h = canvas.clientHeight || 200;
  ctx.fillStyle = 'rgba(3,17,15,0.9)';
  ctx.fillRect(0, 0, w, h);
  if (frames.length === 0 || !(sampleRate > 0)) {
    ctx.fillStyle = 'rgba(160,220,200,0.6)';
    ctx.font = '12px ui-monospace, monospace';
    ctx.fillText('menunggu data…', 10, 20);
    return;
  }
  const n = frames[0].length;
  const rows = 96;
  const capHz = Math.min(maxHz, sampleRate / 2);
  const binMax = Math.max(2, Math.min(n - 1, Math.round((capHz / (sampleRate / 2)) * (n - 1))));
  const off = document.createElement('canvas');
  off.width = frames.length;
  off.height = rows;
  const octx = off.getContext('2d');
  if (!octx) return;
  const img = octx.createImageData(frames.length, rows);
  for (let x = 0; x < frames.length; x++) {
    const fr = frames[x];
    for (let y = 0; y < rows; y++) {
      const bin = Math.min(binMax, Math.max(0, Math.round(((rows - 1 - y) / (rows - 1)) * binMax)));
      const db = 20 * Math.log10((fr[bin] ?? 0) + 1e-9);
      const t = Math.max(0, Math.min(1, (db + 100) / 80));
      const [r, g, b] = heatRgb(t);
      const i = (y * frames.length + x) * 4;
      img.data[i] = r;
      img.data[i + 1] = g;
      img.data[i + 2] = b;
      img.data[i + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(off, 0, 0, w, h);
  ctx.fillStyle = 'rgba(235,255,245,0.8)';
  ctx.font = '10px ui-monospace, monospace';
  ctx.fillText(capHz >= 1000 ? capHz / 1000 + ' kHz' : capHz.toFixed(0) + ' Hz', 6, 12);
  ctx.fillText('0 Hz', 6, h - 4);
}
