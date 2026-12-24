import { GetarModule } from '../sensors/getar';
import { TelingaModule, type AudioAnalysis } from '../sensors/telinga';
import { CARD, MataModule, cardArea, cardMeasure, validateQuad, type CardQuad } from '../sensors/mata';
import type { Pt } from '../dsp/homography';
import type { Spectrum } from '../dsp/fft';
import { record } from '../core/store';
import { unavailable, type Measurement } from '../core/types';
import { anomalyScore, buildBaseline, type SpectrumBaseline } from '../fusion/anomaly';
import { kvGet, kvSet } from '../memory/db';
import { $, esc, measurementHtml, setStatus, sleep } from './dom';
import { drawSpectrogram, drawSpectrum } from './grafik';

export function getarPanel(root: HTMLElement): () => void {
  const mod = new GetarModule();
  const meta = mod.meta;
  root.innerHTML = `
    <div class="page-title">Modul / Getar</div>
    <div class="card">
      <h2>Getar <span class="tag">accelerometer</span></h2>
      <p class="lead">${esc(meta.purpose)}. Sumber: ${esc(meta.source)}. Batasan: ${esc(meta.limitation)}.</p>
      <div class="row"><button id="g-start" class="btn primary">Mulai</button><button id="g-stop" class="btn" disabled>Berhenti</button></div>
      <div class="status info" id="g-status">Sensor belum berjalan.</div>
    </div>
    <div class="grid2">
      <div class="card"><h3>Frekuensi dominan</h3><div id="g-dom" class="empty">Belum ada data. Tekan Mulai lalu goyangkan atau tempelkan HP ke mesin.</div></div>
      <div class="card"><h3>Laju sampel</h3><div id="g-rate" class="empty">Belum ada data.</div></div>
    </div>
    <div class="card"><h3>Spektrum besaran vektor (0–Nyquist)</h3><canvas id="g-spec" class="chart"></canvas></div>`;
  const status = $('#g-status', root);
  const startBtn = $<HTMLButtonElement>('#g-start', root);
  const stopBtn = $<HTMLButtonElement>('#g-stop', root);
  const domEl = $('#g-dom', root);
  const rateEl = $('#g-rate', root);
  const canvas = $<HTMLCanvasElement>('#g-spec', root);
  const supported = mod.isSupported();
  if (!supported) {
    setStatus(status, 'tidak tersedia: DeviceMotion tidak ada di browser ini. Coba Chrome Android atau Safari iOS lewat HTTPS.', 'err');
    startBtn.disabled = true;
    domEl.innerHTML = measurementHtml(unavailable('DeviceMotion tidak tersedia di browser ini'));
  } else {
    setStatus(status, 'Siap. Sensor gerak akan diminta saat Mulai ditekan.', 'info');
  }
  mod.onUpdate = (a) => {
    domEl.innerHTML = measurementHtml(a.dominant, 'Frekuensi dominan');
    rateEl.innerHTML = measurementHtml(a.rate, 'Laju sampel');
    drawSpectrum(canvas, a.spectrum, { markHz: a.dominant.value ?? undefined });
    record('getar', 'dominant_frequency', 'Frekuensi dominan', a.dominant);
  };
  startBtn.addEventListener('click', async () => {
    startBtn.disabled = true;
    try {
      await mod.start();
      stopBtn.disabled = false;
      setStatus(status, 'Berjalan — pegang HP dan tempelkan ke benda yang bergetar. Data tiba tiap ±0,4 detik.', 'ok');
    } catch (e) {
      startBtn.disabled = false;
      setStatus(status, (e as Error).message, 'err');
    }
  });
  stopBtn.addEventListener('click', async () => {
    await mod.stop();
    stopBtn.disabled = true;
    startBtn.disabled = false;
    setStatus(status, 'Dihentikan. Hasil terakhir tetap tampil.', 'info');
  });
  drawSpectrum(canvas, null, { label: 'menunggu data getaran…' });
  return () => {
    void mod.stop();
  };
}

const TELINGA_BASE_KEY = 'telinga:baseline';

export function telingaPanel(root: HTMLElement): () => void {
  const mod = new TelingaModule();
  const meta = mod.meta;
  root.innerHTML = `
    <div class="page-title">Modul / Telinga</div>
    <div class="card">
      <h2>Telinga <span class="tag">mikrofon</span></h2>
      <p class="lead">${esc(meta.purpose)}. Sumber: ${esc(meta.source)}. Batasan: ${esc(meta.limitation)}.</p>
      <div class="row"><button id="t-start" class="btn primary">Mulai</button><button id="t-stop" class="btn" disabled>Berhenti</button></div>
      <div class="status info" id="t-status">Mikrofon belum berjalan.</div>
    </div>
    <div class="grid2">
      <div class="card"><h3>Frekuensi dominan</h3><div id="t-dom" class="empty">Belum ada data.</div></div>
      <div class="card"><h3>Level relatif</h3><div id="t-lvl" class="empty">Belum ada data.</div></div>
    </div>
    <div class="card"><h3>Spektrogram (imbas spektrum 2048 titik, 0–6 kHz)</h3><canvas id="t-spec" class="chart"></canvas></div>
    <div class="card">
      <h3>Deteksi anomali dibanding rekaman normal</h3>
      <div class="row"><button id="t-base" class="btn">Rekam kondisi normal (3 detik)</button><button id="t-clearbase" class="btn danger">Hapus dasar</button></div>
      <div id="t-anom" class="empty">Rekam kondisi normal saat mesin sehat, lalu biarkan berjalan.</div>
      <div class="status info" id="t-bstatus">Belum ada garis dasar.</div>
    </div>`;
  const status = $('#t-status', root);
  const startBtn = $<HTMLButtonElement>('#t-start', root);
  const stopBtn = $<HTMLButtonElement>('#t-stop', root);
  const domEl = $('#t-dom', root);
  const lvlEl = $('#t-lvl', root);
  const anomEl = $('#t-anom', root);
  const bStatus = $('#t-bstatus', root);
  const canvas = $<HTMLCanvasElement>('#t-spec', root);
  const baseBtn = $<HTMLButtonElement>('#t-base', root);
  const clearBtn = $<HTMLButtonElement>('#t-clearbase', root);
  const frames: Float64Array[] = [];
  let baseline: SpectrumBaseline | null = null;
  let collecting: Spectrum[] | null = null;
  let lastSpectrum: Spectrum | null = null;

  const renderAnomaly = (a: AudioAnalysis): void => {
    if (collecting) {
      collecting.push(a.spectrum);
      anomEl.className = 'empty';
      anomEl.textContent = `Merekam kondisi normal… ${collecting.length} bingkai`;
      return;
    }
    if (!baseline) {
      anomEl.className = 'empty';
      anomEl.textContent = 'Rekam kondisi normal saat mesin sehat, lalu biarkan berjalan.';
      return;
    }
    const res = anomalyScore(a.spectrum, baseline);
    if (!res.valid) {
      anomEl.innerHTML = `<div class="m bad"><div class="m-v">tidak tersedia</div><div class="m-m">${esc(res.reason ?? 'Garis dasar tidak cocok')}</div></div>`;
      return;
    }
    const changed = res.score >= 3;
    anomEl.innerHTML = `<div class="m ${changed ? 'low' : 'good'}"><div class="m-t">Skor anomali (0–100)</div><div class="m-v">${res.score}<span class="unit">/100</span></div><div class="conf"><span>keyakinan ${res.confidence}/100</span><div class="bar"><i style="width:${res.confidence}%"></i></div></div><div class="m-m">${changed ? 'Berubah dari kondisi normal' : 'Mirip kondisi normal'} — ${res.changedBins} dari ${res.totalBins} bin berubah signifikan (z maks ${res.maxZ.toFixed(1)}; syarat |selisih| &gt; 3σ dan &gt; 25% rata-rata dasar). Garis dasar ${baseline.frames} bingkai.</div></div>`;
  };

  mod.onUpdate = (a) => {
    lastSpectrum = a.spectrum;
    domEl.innerHTML = measurementHtml(a.dominant, 'Frekuensi dominan');
    lvlEl.innerHTML = measurementHtml(a.level, 'Level relatif');
    if (a.spectrum.mags.length > 0) {
      frames.push(a.spectrum.mags.slice());
      if (frames.length > 180) frames.shift();
      drawSpectrogram(canvas, frames, a.spectrum.sampleRate, 6000);
    }
    renderAnomaly(a);
    record('telinga', 'dominant_frequency', 'Frekuensi dominan', a.dominant);
    record('telinga', 'relative_level', 'Level relatif', a.level);
  };

  const supported = mod.isSupported();
  if (!supported) {
    setStatus(status, 'tidak tersedia: mikrofon (getUserMedia / Web Audio) tidak ada di browser ini.', 'err');
    startBtn.disabled = true;
    baseBtn.disabled = true;
  }
  void kvGet<SpectrumBaseline>(TELINGA_BASE_KEY)
    .then((b) => {
      if (b && Array.isArray(b.mean) && b.mean.length > 8) {
        baseline = b;
        setStatus(bStatus, `Garis dasar dimuat: ${b.frames} bingkai, disimpan ${new Date(b.createdAt).toLocaleString('id-ID')}.`, 'ok');
      }
    })
    .catch((e: Error) => setStatus(bStatus, 'Gagal memuat garis dasar: ' + e.message, 'err'));

  startBtn.addEventListener('click', async () => {
    startBtn.disabled = true;
    try {
      await mod.start();
      stopBtn.disabled = false;
      setStatus(status, 'Mendengarkan…', 'ok');
    } catch (e) {
      startBtn.disabled = false;
      setStatus(status, 'Mikrofon gagal dimulai: ' + (e as Error).message, 'err');
    }
  });
  stopBtn.addEventListener('click', async () => {
    await mod.stop();
    stopBtn.disabled = true;
    startBtn.disabled = false;
    setStatus(status, 'Dihentikan.', 'info');
  });
  baseBtn.addEventListener('click', async () => {
    if (!mod.last) {
      setStatus(bStatus, 'Mulai mikrofon dulu sebelum merekam kondisi normal.', 'err');
      return;
    }
    collecting = [];
    baseBtn.disabled = true;
    setStatus(bStatus, 'Merekam kondisi normal selama 3 detik — biarkan mesin berjalan seperti biasa.', 'info');
    await sleep(3000);
    const framesOut = collecting;
    collecting = null;
    baseBtn.disabled = false;
    if (!framesOut || framesOut.length < 5) {
      setStatus(bStatus, 'Gagal: terlalu sedikit bingkai terekam. Pastikan mikrofon berjalan.', 'err');
      return;
    }
    baseline = buildBaseline(framesOut);
    try {
      await kvSet(TELINGA_BASE_KEY, baseline);
      setStatus(bStatus, `Garis dasar tersimpan: ${baseline.frames} bingkai.`, 'ok');
    } catch (e) {
      setStatus(bStatus, 'Garis dasar aktif di memori, tetapi gagal disimpan: ' + (e as Error).message, 'err');
    }
    if (lastSpectrum) renderAnomaly({ dominant: unavailable(''), level: unavailable(''), spectrum: lastSpectrum, db: -Infinity, valid: false });
  });
  clearBtn.addEventListener('click', async () => {
    baseline = null;
    setStatus(bStatus, 'Garis dasar dihapus dari sesi ini.', 'info');
    anomEl.className = 'empty';
    anomEl.textContent = 'Rekam kondisi normal saat mesin sehat, lalu biarkan berjalan.';
    try {
      await kvSet(TELINGA_BASE_KEY, null);
    } catch (e) {
      setStatus(bStatus, 'Garis dasar dihapus dari memori, tetapi gagal di IndexedDB: ' + (e as Error).message, 'err');
    }
  });
  drawSpectrogram(canvas, [], 48000, 6000);
  return () => {
    void mod.stop();
  };
}

type MataMode = 'card' | 'distance' | 'area';

export function mataPanel(root: HTMLElement): () => void {
  const mod = new MataModule();
  root.innerHTML = `
    <div class="page-title">Modul / Mata</div>
    <div class="card">
      <h2>Mata <span class="tag">kamera + kartu ID-1</span></h2>
      <p class="lead">Ukur panjang dan luas benda dari satu foto. Letakkan kartu ID-1 (KTP/SIM/kartu bank, ${CARD.widthMm.toFixed(2)} × ${CARD.heightMm.toFixed(2)} mm) di bidang yang sama dengan benda.</p>
      <div class="row">
        <label class="btn primary">Ambil / pilih foto<input id="m-file" type="file" accept="image/*" capture="environment" hidden /></label>
        <button id="m-mode-jarak" class="btn">Mode: Jarak</button>
        <button id="m-mode-luas" class="btn">Mode: Luas</button>
        <button id="m-hitung" class="btn" disabled>Hitung luas</button>
        <button id="m-reset" class="btn danger">Ulangi</button>
      </div>
      <div class="status info" id="m-status">Pilih foto benda bersama kartu ID-1.</div>
    </div>
    <div class="card"><h3>Foto</h3><canvas id="m-canvas" class="photo"></canvas></div>
    <div class="card"><h3>Hasil</h3><div id="m-result" class="empty">Belum ada hasil.</div></div>`;
  const status = $('#m-status', root);
  const fileInput = $<HTMLInputElement>('#m-file', root);
  const canvas = $<HTMLCanvasElement>('#m-canvas', root);
  const resultEl = $('#m-result', root);
  const hitungBtn = $<HTMLButtonElement>('#m-hitung', root);
  const jarakBtn = $('#m-mode-jarak', root);
  const luasBtn = $('#m-mode-luas', root);
  const ctx = canvas.getContext('2d');
  let img: HTMLImageElement | null = null;
  let corners: Pt[] = [];
  let pts: Pt[] = [];
  let mode: MataMode = 'card';

  const setMode = (m: MataMode): void => {
    if (corners.length < 4) {
      setStatus(status, 'Tandai 4 sudut kartu ID-1 dulu (kiri-atas, kanan-atas, kanan-bawah, kiri-bawah).', 'info');
      return;
    }
    mode = m;
    pts = [];
    hitungBtn.disabled = m !== 'area';
    setStatus(status, m === 'distance' ? 'Ketuk dua titik pada benda untuk mengukur jarak.' : 'Ketuk sudut-sudut bangun (minimal 3), lalu tekan Hitung luas.', 'info');
    draw();
  };

  const draw = (): void => {
    if (!ctx || !img) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    if (corners.length > 0) {
      ctx.strokeStyle = '#39ffb6';
      ctx.lineWidth = 2;
      ctx.beginPath();
      corners.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
      if (corners.length === 4) ctx.closePath();
      ctx.stroke();
      corners.forEach((p, i) => {
        ctx.fillStyle = '#03110f';
        ctx.beginPath();
        ctx.arc(p[0], p[1], 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#39ffb6';
        ctx.stroke();
        ctx.fillStyle = '#39ffb6';
        ctx.font = 'bold 11px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(i + 1), p[0], p[1] + 0.5);
      });
    }
    if (corners.length === 4 && pts.length > 0) {
      ctx.strokeStyle = '#ffc400';
      ctx.fillStyle = '#ffc400';
      ctx.lineWidth = 2;
      if (mode === 'distance') {
        if (pts.length === 2) {
          ctx.beginPath();
          ctx.moveTo(pts[0][0], pts[0][1]);
          ctx.lineTo(pts[1][0], pts[1][1]);
          ctx.stroke();
        }
      } else {
        ctx.beginPath();
        pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
        if (pts.length >= 3) ctx.closePath();
        ctx.stroke();
      }
      for (const p of pts) {
        ctx.beginPath();
        ctx.arc(p[0], p[1], 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    }
  };

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      img = image;
      const scale = Math.min(1, 760 / image.naturalWidth);
      canvas.width = Math.round(image.naturalWidth * scale);
      canvas.height = Math.round(image.naturalHeight * scale);
      corners = [];
      pts = [];
      mode = 'card';
      hitungBtn.disabled = true;
      resultEl.className = 'empty';
      resultEl.textContent = 'Belum ada hasil.';
      setStatus(status, 'Ketuk 4 sudut kartu ID-1 searah jarum jam: kiri-atas → kanan-atas → kanan-bawah → kiri-bawah.', 'info');
      draw();
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      setStatus(status, 'Gagal memuat gambar. Coba foto lain (JPG/PNG).', 'err');
    };
    image.src = url;
  });

  canvas.addEventListener('click', (ev: MouseEvent) => {
    if (!img) {
      setStatus(status, 'Pilih foto dulu.', 'err');
      return;
    }
    const r = canvas.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    const p: Pt = [((ev.clientX - r.left) * canvas.width) / r.width, ((ev.clientY - r.top) * canvas.height) / r.height];
    if (mode === 'card') {
      if (corners.length >= 4) return;
      corners.push(p);
      if (corners.length === 4) {
        const err = validateQuad(corners as CardQuad);
        if (err) {
          setStatus(status, err + '. Ulangi keempat sudut.', 'err');
          corners = [];
          pts = [];
          mode = 'card';
          hitungBtn.disabled = true;
        } else {
          mode = 'distance';
          pts = [];
          hitungBtn.disabled = true;
          setStatus(status, 'Kartu terbaca. Ketuk dua titik pada benda untuk mengukur jarak, atau tekan Mode: Luas.', 'ok');
        }
      } else {
        setStatus(status, `Sudut ${corners.length}/4 ditandai.`, 'info');
      }
      draw();
      return;
    }
    if (corners.length < 4) return;
    if (mode === 'distance') {
      pts.push(p);
      if (pts.length === 2) {
        const res = cardMeasure(corners as CardQuad, pts[0], pts[1]);
        resultEl.innerHTML = measurementHtml(res.distance, 'Jarak pada bidang kartu');
        if (res.valid) {
          record('mata', 'jarak', 'Jarak', res.distance);
          mod.setLast([res.distance]);
          setStatus(status, 'Jarak terukur. Ketuk dua titik lain untuk mengukur lagi.', 'ok');
        } else {
          setStatus(status, 'Ditolak: ' + (res.reason ?? 'tidak valid'), 'err');
        }
        pts = [];
      } else {
        setStatus(status, 'Titik pertama ditandai. Ketuk titik kedua.', 'info');
      }
      draw();
      return;
    }
    // mode luas
    if (pts.length >= 16) {
      setStatus(status, 'Maksimal 16 titik sudut. Tekan Hitung luas.', 'err');
      return;
    }
    pts.push(p);
    hitungBtn.disabled = pts.length < 3;
    setStatus(status, `${pts.length} titik bangun ditandai. Tekan Hitung luas bila selesai.`, 'info');
    draw();
  });

  hitungBtn.addEventListener('click', () => {
    if (corners.length < 4) return;
    const res = cardArea(corners as CardQuad, pts);
    resultEl.innerHTML = measurementHtml(res.area, 'Luas pada bidang kartu');
    if (res.valid) {
      record('mata', 'luas', 'Luas', res.area);
      mod.setLast([res.area]);
      setStatus(status, 'Luas terhitung. Tekan Ulangi untuk foto baru atau terus tambah titik.', 'ok');
    } else {
      setStatus(status, 'Ditolak: ' + (res.reason ?? 'tidak valid'), 'err');
    }
  });
  jarakBtn.addEventListener('click', () => setMode('distance'));
  luasBtn.addEventListener('click', () => setMode('area'));

  $('#m-reset', root).addEventListener('click', () => {
    corners = [];
    pts = [];
    mode = 'card';
    hitungBtn.disabled = true;
    resultEl.className = 'empty';
    resultEl.textContent = 'Belum ada hasil.';
    fileInput.value = '';
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    img = null;
    setStatus(status, 'Pilih foto benda bersama kartu ID-1.', 'info');
  });
  return () => undefined;
}

// dipakai panel lain untuk menghapus impor yang tidak terpakai
export type { Measurement };
