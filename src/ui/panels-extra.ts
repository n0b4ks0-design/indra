import { GetarModule } from '../sensors/getar';
import { TelingaModule, captureAudioBurst, analyzeAudio } from '../sensors/telinga';
import { getLatest } from '../core/store';
import { record } from '../core/store';
import { heatRgb, idw, loadHeatPoints, saveHeatPoints, type HeatKind, type HeatPoint } from '../features/heatmap';
import { spectrumToColors, vibrationToTone } from '../features/synesthesia';
import { pendulumG, soundSpeedResonance } from '../features/pocketlab';
import { askFactoryAI, exampleFactoryConfig, runFactory, validateFactoryConfig } from '../ai/factory';
import { isAIEnabled } from '../ai/provider';
import { $, esc, measurementHtml, setStatus } from './dom';
import { fitCanvas } from './grafik';

const ROOM_W = 8;
const ROOM_H = 6;

const HEAT_SRC: Record<HeatKind, { module: string; action: string; modName: string }> = {
  bising: { module: 'telinga', action: 'relative_level', modName: 'Telinga' },
  magnet: { module: 'medan', action: 'magnitude', modName: 'Medan' },
  cahaya: { module: 'cahaya', action: 'brightness', modName: 'Cahaya' },
};

export function petaPanel(root: HTMLElement): () => void {
  root.innerHTML = `
    <div class="page-title">Eksperimen / Peta Tak Kasatmata</div>
    <div class="card">
      <h2>Peta Tak Kasatmata <span class="tag">denah 8 × 6 m</span></h2>
      <p class="lead">Klik denah untuk menandai titik ruangan. Nilai tiap titik diambil dari angka terakhir modul: <b>bising</b> = level relatif Telinga (dBFS), <b>magnet</b> = besaran Medan (µT), <b>cahaya</b> = kecerahan Cahaya (skala 0–255). Warna di antaranya diinterpolasi (inverse-distance weighting) — itu perkiraan, bukan pengukuran.</p>
      <div class="row">
        <label class="field inline-num">Jenis peta
          <select id="h-kind"><option value="bising">Kebisingan</option><option value="magnet">Medan magnet</option><option value="cahaya">Cahaya</option></select>
        </label>
        <button id="h-clear" class="btn danger">Hapus semua titik</button>
      </div>
      <div class="status info" id="h-status">Klik denah untuk menambah titik.</div>
    </div>
    <div class="card"><canvas id="h-map" class="map"></canvas><div class="kv" id="h-info" style="margin-top:8px"></div></div>`;
  const kindSel = $<HTMLSelectElement>('#h-kind', root);
  const status = $('#h-status', root);
  const infoEl = $('#h-info', root);
  const canvas = $<HTMLCanvasElement>('#h-map', root);
  let points: HeatPoint[] = [];

  const draw = (): void => {
    const ctx = fitCanvas(canvas);
    const w = canvas.clientWidth || 640;
    const h = canvas.clientHeight || 420;
    const kind = kindSel.value as HeatKind;
    ctx.fillStyle = 'rgba(3,17,15,0.92)';
    ctx.fillRect(0, 0, w, h);
    const pts = points.filter((p) => p.kind === kind);
    if (pts.length > 0) {
      const vals = pts.map((p) => p.value);
      const lo = Math.min(...vals);
      const hi = Math.max(...vals);
      const cell = 10;
      for (let py = 0; py < h; py += cell) {
        for (let px = 0; px < w; px += cell) {
          const mx = ((px + cell / 2) / w) * ROOM_W;
          const my = ((py + cell / 2) / h) * ROOM_H;
          const v = idw(pts, mx, my);
          if (v === null) continue;
          const t = hi > lo ? (v - lo) / (hi - lo) : 0.5;
          const [r, g, b] = heatRgb(t);
          ctx.fillStyle = `rgba(${r},${g},${b},0.55)`;
          ctx.fillRect(px, py, cell, cell);
        }
      }
      infoEl.textContent = `${pts.length} titik ${kind} · rentang nilai ${lo} – ${hi} ${pts[0].unit} · warna biru = rendah, merah = tinggi`;
    } else {
      infoEl.textContent = `Belum ada titik ${kind}.`;
    }
    ctx.strokeStyle = 'rgba(57,255,182,0.18)';
    ctx.lineWidth = 1;
    ctx.fillStyle = 'rgba(160,220,200,0.7)';
    ctx.font = '10px ui-monospace, monospace';
    for (let m = 0; m <= ROOM_W; m++) {
      const x = (m / ROOM_W) * w;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
      ctx.fillText(m + ' m', Math.min(w - 26, x + 3), h - 4);
    }
    for (let m = 0; m <= ROOM_H; m++) {
      const y = (m / ROOM_H) * h;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
      if (m > 0) ctx.fillText(m + ' m', 4, Math.max(10, y - 4));
    }
    for (const p of pts) {
      const x = (p.x / ROOM_W) * w;
      const y = (p.y / ROOM_H) * h;
      ctx.fillStyle = '#03110f';
      ctx.strokeStyle = '#39ffb6';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#e9fff7';
      ctx.font = 'bold 11px ui-monospace, monospace';
      ctx.fillText(`${p.value}${p.unit === 'skala 0–255' ? '' : ' ' + p.unit}`, x + 9, y + 4);
    }
  };

  const persist = async (): Promise<void> => {
    try {
      await saveHeatPoints(points);
    } catch (e) {
      setStatus(status, 'Gagal menyimpan titik: ' + (e as Error).message, 'err');
    }
  };

  canvas.addEventListener('click', (ev: MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    const x = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * ROOM_W;
    const y = Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height)) * ROOM_H;
    const kind = kindSel.value as HeatKind;
    const src = HEAT_SRC[kind];
    const m = getLatest(src.module, src.action);
    if (!m || m.value === null) {
      setStatus(status, `Belum ada angka ${kind}. Jalankan modul ${src.modName} dulu, baru klik denah.`, 'err');
      return;
    }
    points.push({ id: Math.random().toString(36).slice(2, 10), kind, x, y, value: Number(m.value.toFixed(2)), unit: m.unit, at: Date.now() });
    void persist();
    draw();
    setStatus(status, `Titik ${kind} ditambahkan di (${x.toFixed(1)} m, ${y.toFixed(1)} m) = ${m.value} ${m.unit} (keyakinan ${m.confidence}/100).`, 'ok');
  });
  kindSel.addEventListener('change', () => {
    draw();
    setStatus(status, 'Klik denah untuk menambah titik.', 'info');
  });
  $('#h-clear', root).addEventListener('click', () => {
    points = [];
    void persist();
    draw();
    setStatus(status, 'Semua titik dihapus.', 'info');
  });
  void loadHeatPoints()
    .then((rows) => {
      points = rows;
      draw();
    })
    .catch((e: Error) => setStatus(status, 'Gagal memuat peta: ' + e.message, 'err'));
  draw();
  window.addEventListener('resize', draw);
  return () => {
    window.removeEventListener('resize', draw);
  };
}

export function sinestesiaPanel(root: HTMLElement): () => void {
  root.innerHTML = `
    <div class="page-title">Eksperimen / Sinestesia</div>
    <div class="card">
      <h2>Sinestesia <span class="tag">getaran → suara · suara → warna</span></h2>
      <p class="lead">Getaran diubah menjadi nada terdengar (frekuensi ×16, batas 60–1200 Hz). Spektrum suara diubah menjadi warna: hue mengikuti frekuensi (skala log 50 Hz–12 kHz), terang mengikuti kekuatan pita.</p>
    </div>
    <div class="grid2">
      <div class="card">
        <h3>Getaran → Suara</h3>
        <div class="row"><button id="sy-g-start" class="btn primary">Mulai</button><button id="sy-g-stop" class="btn" disabled>Berhenti</button></div>
        <div class="status info" id="sy-g-status">Belum berjalan.</div>
        <div class="kv" id="sy-g-info" style="margin-top:8px">—</div>
      </div>
      <div class="card">
        <h3>Suara → Warna</h3>
        <div class="row"><button id="sy-t-start" class="btn primary">Mulai mikrofon</button><button id="sy-t-stop" class="btn" disabled>Berhenti</button></div>
        <div class="status info" id="sy-t-status">Belum berjalan.</div>
        <div class="colors" id="sy-colors"></div>
      </div>
    </div>`;
  const getar = new GetarModule();
  const telinga = new TelingaModule();
  const gStatus = $('#sy-g-status', root);
  const gInfo = $('#sy-g-info', root);
  const tStatus = $('#sy-t-status', root);
  const colorsEl = $('#sy-colors', root);
  const gStart = $<HTMLButtonElement>('#sy-g-start', root);
  const gStop = $<HTMLButtonElement>('#sy-g-stop', root);
  const tStart = $<HTMLButtonElement>('#sy-t-start', root);
  const tStop = $<HTMLButtonElement>('#sy-t-stop', root);
  let audio: AudioContext | null = null;
  let osc: OscillatorNode | null = null;
  let gain: GainNode | null = null;
  const bars: HTMLElement[] = [];
  for (let i = 0; i < 48; i++) {
    const b = document.createElement('i');
    b.style.background = 'rgba(57,255,182,0.15)';
    colorsEl.appendChild(b);
    bars.push(b);
  }
  const ensureAudio = (): AudioContext | null => {
    try {
      if (!audio) audio = new AudioContext();
      return audio;
    } catch (e) {
      setStatus(gStatus, 'Web Audio tidak tersedia: ' + (e as Error).message, 'err');
      return null;
    }
  };
  getar.onUpdate = (a) => {
    const tone = vibrationToTone(a.dominant.value ?? 0, a.peakAmplitude);
    gInfo.textContent = `Getar dominan ${a.dominant.value !== null ? a.dominant.value.toFixed(2) + ' Hz' : 'tidak tersedia'} · amplitudo ${a.peakAmplitude.toFixed(2)} m/s² → nada ${tone.freqHz ? tone.freqHz.toFixed(0) + ' Hz' : '—'}`;
    if (osc && gain && audio && tone.freqHz > 0) {
      osc.frequency.setTargetAtTime(tone.freqHz, audio.currentTime, 0.05);
      gain.gain.setTargetAtTime(tone.gain, audio.currentTime, 0.08);
      record('sinestesia', 'tone', 'Nada getaran (Hz)', { value: tone.freqHz, unit: 'Hz', uncertainty: 1, confidence: a.dominant.confidence, method: 'Pemetaan frekuensi getar dominan ×16 (dibatasi 60–1200 Hz) menjadi nada; pengukuran dasar dari modul Getar.' });
    }
  };
  gStart.addEventListener('click', async () => {
    gStart.disabled = true;
    try {
      await getar.start();
      const ctx = ensureAudio();
      if (ctx) {
        await ctx.resume();
        osc = ctx.createOscillator();
        gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 220;
        gain.gain.value = 0;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
      }
      gStop.disabled = false;
      setStatus(gStatus, 'Berjalan — goyangkan HP atau tempelkan ke benda bergetar. Nada mengikuti frekuensi dominan.', 'ok');
    } catch (e) {
      gStart.disabled = false;
      setStatus(gStatus, (e as Error).message, 'err');
    }
  });
  gStop.addEventListener('click', async () => {
    await getar.stop();
    if (osc) {
      try {
        osc.stop();
      } catch {
        // sudah berhenti
      }
      osc.disconnect();
      osc = null;
    }
    if (gain) {
      gain.disconnect();
      gain = null;
    }
    gStop.disabled = true;
    gStart.disabled = false;
    setStatus(gStatus, 'Dihentikan.', 'info');
  });

  telinga.onUpdate = (a) => {
    const cols = spectrumToColors(a.spectrum, 48);
    cols.forEach((c, i) => {
      if (bars[i]) bars[i].style.background = `hsl(${c.hue}, 90%, ${c.light}%)`;
    });
    const domIdx = cols.length ? Math.min(cols.length - 1, Math.max(0, Math.round(((a.dominant.value ?? 0) / 12000) * (cols.length - 1)))) : 0;
    setStatus(tStatus, `Dominan ${a.dominant.value !== null ? a.dominant.value.toFixed(0) + ' Hz' : '—'} → hue ${cols[domIdx]?.hue ?? 0}°`, 'ok');
  };
  tStart.addEventListener('click', async () => {
    tStart.disabled = true;
    try {
      await telinga.start();
      tStop.disabled = false;
      setStatus(tStatus, 'Mikrofon aktif — warna bergerak mengikuti spektrum.', 'ok');
    } catch (e) {
      tStart.disabled = false;
      setStatus(tStatus, (e as Error).message, 'err');
    }
  });
  tStop.addEventListener('click', async () => {
    await telinga.stop();
    tStop.disabled = true;
    tStart.disabled = false;
    setStatus(tStatus, 'Dihentikan.', 'info');
  });
  return () => {
    void getar.stop();
    void telinga.stop();
    if (osc) {
      try {
        osc.stop();
      } catch {
        // sudah berhenti
      }
    }
    if (audio) void audio.close().catch(() => undefined);
  };
}

export function labSakuPanel(root: HTMLElement): () => void {
  root.innerHTML = `
    <div class="page-title">Eksperimen / Laboratorium Saku</div>
    <div class="card">
      <h2>Laboratorium Saku <span class="tag">fisika di saku</span></h2>
      <p class="lead">Dua eksperimen: ayunan untuk mengukur gravitasi (g = 4π²L/T²), dan resonansi nada pada tabung tertutup satu ujung untuk mengukur cepat rambat bunyi (v = 4·f·L).</p>
    </div>
    <div class="grid2">
      <div class="card">
        <h3>Ayunan → gravitasi</h3>
        <div class="row">
          <label class="field inline-num">Panjang tali (m)<input id="l-len" type="number" step="0.01" min="0.05" value="0.50" /></label>
          <label class="field inline-num">Jumlah ayunan<input id="l-n" type="number" step="1" min="1" max="100" value="10" /></label>
        </div>
        <div class="row"><button id="l-start" class="btn primary">Mulai hitung waktu</button></div>
        <div class="status info" id="l-status">Atur panjang tali, lalu tekan Mulai tepat saat bandul dilepas. Tekan Hentikan setelah jumlah ayunan selesai.</div>
        <div id="l-result" class="empty" style="margin-top:8px">Belum ada hasil.</div>
      </div>
      <div class="card">
        <h3>Resonansi nada → cepat rambat bunyi</h3>
        <div class="row">
          <label class="field inline-num">Panjang kolom udara (m)<input id="l-tube" type="number" step="0.005" min="0.02" value="0.25" /></label>
        </div>
        <div class="row"><button id="l-nada" class="btn primary">Ukur nada (2,5 detik)</button></div>
        <div class="status info" id="l-nada-status">Dekatkan mikrofon ke mulut tabung (botol/gelas dengan penggaris di dalamnya) sambil bersuara "uuu" pelan; cari frekuensi yang paling menguat.</div>
        <div id="l-nada-result" class="empty" style="margin-top:8px">Belum ada hasil.</div>
      </div>
    </div>`;
  const lStatus = $('#l-status', root);
  const lResult = $('#l-result', root);
  const startBtn = $<HTMLButtonElement>('#l-start', root);
  let t0: number | null = null;
  startBtn.addEventListener('click', () => {
    if (t0 === null) {
      t0 = performance.now();
      startBtn.textContent = 'Hentikan & hitung';
      setStatus(lStatus, 'Menghitung… ayunkan bandul dan tekan Hentikan setelah ayunan selesai.', 'ok');
      return;
    }
    const dur = (performance.now() - t0) / 1000;
    t0 = null;
    startBtn.textContent = 'Mulai hitung waktu';
    const lengthM = parseFloat($<HTMLInputElement>('#l-len', root).value);
    const oscillations = parseFloat($<HTMLInputElement>('#l-n', root).value);
    const m = pendulumG({ lengthM, oscillations, durationS: dur, timeUncertaintyS: 0.2 });
    lResult.innerHTML = measurementHtml(m, `Gravitasi g (durasi ${dur.toFixed(2)} s)`);
    if (m.value !== null) record('lab', 'gravitasi', 'Gravitasi g', m);
    setStatus(lStatus, m.value === null ? 'Hasil tidak tersedia: ' + m.method : 'Selesai. Bandingkan dengan 9,78 m/s² (khatulistiwa) – 9,83 m/s² (kutub).', m.value === null ? 'err' : 'ok');
  });
  const nStatus = $('#l-nada-status', root);
  const nResult = $('#l-nada-result', root);
  const nadaBtn = $<HTMLButtonElement>('#l-nada', root);
  nadaBtn.addEventListener('click', async () => {
    const lengthM = parseFloat($<HTMLInputElement>('#l-tube', root).value);
    if (!(lengthM > 0)) {
      setStatus(nStatus, 'Isi panjang kolom udara dalam meter yang valid.', 'err');
      return;
    }
    nadaBtn.disabled = true;
    setStatus(nStatus, 'Merekam 2,5 detik… cari nada yang paling menguat.', 'info');
    try {
      const burst = await captureAudioBurst(2500);
      const a = analyzeAudio(burst.samples, burst.sampleRate);
      if (a.dominant.value === null || !a.valid) {
        setStatus(nStatus, 'Nada tidak jelas: ' + a.dominant.method, 'err');
        return;
      }
      const m = soundSpeedResonance({ freqHz: a.dominant.value, freqUncertaintyHz: Math.max(1, a.dominant.uncertainty ?? 2), lengthM });
      nResult.innerHTML = measurementHtml(m, `Cepat rambat bunyi (f = ${a.dominant.value.toFixed(1)} Hz)`);
      record('lab', 'kecepatan_bunyi', 'Cepat rambat bunyi', m);
      setStatus(nStatus, 'Selesai. Nilai acuan udara ~343 m/s pada 20 °C; selisih bisa berasal dari ujung tabung yang tidak sempurna tertutup (koreksi ujung).', 'ok');
    } catch (e) {
      setStatus(nStatus, 'Rekaman gagal: ' + (e as Error).message, 'err');
    } finally {
      nadaBtn.disabled = false;
    }
  });
  return () => undefined;
}

export function pabrikPanel(root: HTMLElement): () => void {
  root.innerHTML = `
    <div class="page-title">AI / Pabrik Indera</div>
    <div class="card">
      <h2>Pabrik Indera <span class="tag">konfigurasi JSON tervalidasi</span></h2>
      <p class="lead">Jelaskan alat ukur yang kamu inginkan. AI hanya boleh merangkai modul yang SUDAH ADA lewat konfigurasi JSON. INDRA memvalidasi JSON terhadap daftar putih modul/aksi lalu menjalankannya memakai angka terakhir — tidak ada kode bebas yang dijalankan. Kamu juga bisa menulis JSON sendiri.</p>
      <label class="field">Permintaan<textarea id="fa-req" maxlength="400" placeholder="mis. Saya ingin membandingkan frekuensi getaran dan bunyi kipas"></textarea></label>
      <div class="row"><button id="fa-ai" class="btn primary">Rakit dengan AI</button><button id="fa-example" class="btn">Isi contoh konfigurasi</button></div>
      <label class="field">Konfigurasi JSON<textarea id="fa-json" style="min-height:150px" placeholder='{"name":"...","steps":[{"module":"getar","action":"dominant_frequency"}]}'></textarea></label>
      <div class="row"><button id="fa-run" class="btn primary">Validasi &amp; jalankan</button></div>
      <div class="status info" id="fa-status">Modul tersedia: getar, telinga, medan, cahaya, gema, nadi, satelit, mata. AI dapat diatur di panel Detektif; tanpa AI, tulis JSON sendiri.</div>
    </div>
    <div class="card"><h3>Hasil</h3><div id="fa-result" class="empty">Belum dijalankan.</div></div>`;
  const reqInput = $<HTMLTextAreaElement>('#fa-req', root);
  const jsonInput = $<HTMLTextAreaElement>('#fa-json', root);
  const status = $('#fa-status', root);
  const resultEl = $('#fa-result', root);
  const runBtn = $<HTMLButtonElement>('#fa-run', root);

  const runJson = async (text: string): Promise<void> => {
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch (e) {
      setStatus(status, 'JSON tidak valid: ' + (e as Error).message, 'err');
      return;
    }
    const v = validateFactoryConfig(raw);
    if (!v.ok) {
      setStatus(status, 'Validasi gagal: ' + v.errors.join('; '), 'err');
      resultEl.innerHTML = `<div class="m bad"><div class="m-t">Validasi gagal</div><div class="m-m">${v.errors.map(esc).join('<br/>')}</div></div>`;
      return;
    }
    const out = await runFactory(v.config, (module, action) => getLatest(module, action));
    resultEl.innerHTML = `<div class="kv" style="margin-bottom:6px">Alat: ${esc(out.name)} · ${out.results.length} langkah · konfigurasi lolos validasi daftar putih</div>` + out.results.map((r) => measurementHtml(r.measurement, r.label)).join('');
    setStatus(status, `"${out.name}" dijalankan.`, 'ok');
  };

  $('#fa-ai', root).addEventListener('click', async () => {
    const req = reqInput.value.trim();
    if (!req) {
      setStatus(status, 'Tulis permintaan dulu.', 'err');
      return;
    }
    if (!isAIEnabled()) {
      setStatus(status, 'AI nonaktif. Aktifkan penyedia AI di panel Detektif, atau tulis konfigurasi JSON sendiri di kotak bawah.', 'err');
      return;
    }
    const btn = $<HTMLButtonElement>('#fa-ai', root);
    btn.disabled = true;
    setStatus(status, 'Meminta AI merakit konfigurasi…', 'info');
    try {
      const v = await askFactoryAI(req);
      if (!v.ok) {
        setStatus(status, 'Usulan AI ditolak validasi: ' + v.errors.join('; '), 'err');
        return;
      }
      jsonInput.value = JSON.stringify(v.config, null, 2);
      setStatus(status, 'Usulan AI lolos validasi. Menjalankan…', 'ok');
      await runJson(jsonInput.value);
    } catch (e) {
      setStatus(status, 'Gagal: ' + (e as Error).message, 'err');
    } finally {
      btn.disabled = false;
    }
  });
  $('#fa-example', root).addEventListener('click', () => {
    jsonInput.value = JSON.stringify(exampleFactoryConfig(), null, 2);
    setStatus(status, 'Contoh konfigurasi diisi. Tekan Validasi & jalankan.', 'info');
  });
  runBtn.addEventListener('click', () => void runJson(jsonInput.value));
  return () => undefined;
}
