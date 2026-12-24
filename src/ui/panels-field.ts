import { GemaModule } from '../sensors/gema';
import { MedanModule } from '../sensors/medan';
import { CahayaModule } from '../sensors/cahaya';
import { NadiModule } from '../sensors/nadi';
import { SatelitModule, packetToMeasurements, type SatelitPacket } from '../sensors/satelit';
import { record } from '../core/store';
import { measurable, unavailable } from '../core/types';
import { $, esc, measurementHtml, setStatus } from './dom';

export function gemaPanel(root: HTMLElement): () => void {
  const mod = new GemaModule();
  const meta = mod.meta;
  root.innerHTML = `
    <div class="page-title">Modul / Gema</div>
    <div class="card">
      <h2>Gema <span class="tag">speaker + mikrofon</span></h2>
      <p class="lead">${esc(meta.purpose)}. Sumber: ${esc(meta.source)}. Batasan: ${esc(meta.limitation)}.</p>
      <div class="row"><button id="e-start" class="btn primary">Aktifkan audio</button><button id="e-stop" class="btn" disabled>Matikan</button></div>
      <div class="row">
        <button id="e-measure" class="btn primary" disabled>Ukur jarak</button>
        <label class="field" style="max-width:190px">Jarak diketahui untuk kalibrasi (m)
          <input id="e-known" type="number" step="0.01" min="0.1" placeholder="mis. 1.00" />
        </label>
        <button id="e-cal" class="btn" disabled>Kalibrasi</button>
      </div>
      <div class="status info" id="e-status">Audio belum aktif. Arahkan HP ke dinding/benda, volume speaker ±70%.</div>
    </div>
    <div class="card"><h3>Hasil</h3><div id="e-result" class="empty">Belum ada pengukuran.</div><div id="e-diag" class="kv" style="margin-top:8px"></div></div>`;
  const status = $('#e-status', root);
  const startBtn = $<HTMLButtonElement>('#e-start', root);
  const stopBtn = $<HTMLButtonElement>('#e-stop', root);
  const measureBtn = $<HTMLButtonElement>('#e-measure', root);
  const calBtn = $<HTMLButtonElement>('#e-cal', root);
  const knownInput = $<HTMLInputElement>('#e-known', root);
  const resultEl = $('#e-result', root);
  const diagEl = $('#e-diag', root);

  const render = (): void => {
    const r = mod.last;
    if (!r) return;
    resultEl.innerHTML = measurementHtml(r.distance, 'Jarak ke pemantul');
    diagEl.textContent = `tof ${(r.tofS * 1000).toFixed(2)} ms · korelasi puncak ${r.peak.toFixed(3)} · SNR ${r.snr.toFixed(1)} · lag langsung ${r.directLag} · lag pantulan ${r.echoLag}`;
  };

  if (!mod.isSupported()) {
    setStatus(status, 'tidak tersedia: mikrofon atau Web Audio tidak ada di browser ini.', 'err');
    startBtn.disabled = true;
    resultEl.innerHTML = measurementHtml(unavailable('Browser tidak menyediakan mikrofon / Web Audio'));
  }
  startBtn.addEventListener('click', async () => {
    startBtn.disabled = true;
    try {
      await mod.start();
      stopBtn.disabled = false;
      measureBtn.disabled = false;
      calBtn.disabled = false;
      setStatus(status, 'Audio aktif. Tekan Ukur jarak untuk memancarkan chirp 500–6000 Hz dan merekam pantulannya.', 'ok');
    } catch (e) {
      startBtn.disabled = false;
      setStatus(status, 'Gagal memulai audio: ' + (e as Error).message, 'err');
    }
  });
  stopBtn.addEventListener('click', async () => {
    await mod.stop();
    stopBtn.disabled = true;
    measureBtn.disabled = true;
    calBtn.disabled = true;
    startBtn.disabled = false;
    setStatus(status, 'Audio dimatikan.', 'info');
  });
  measureBtn.addEventListener('click', async () => {
    measureBtn.disabled = true;
    calBtn.disabled = true;
    setStatus(status, 'Mengukur… pancarkan chirp dan dengarkan pantulan (maks ±0,4 detik).', 'info');
    try {
      const res = await mod.measure();
      render();
      if (res.valid && res.distance.value !== null) {
        record('gema', 'distance', 'Jarak (Gema)', res.distance);
        setStatus(status, `Jarak terukur: ${res.distance.value.toFixed(2)} m. Bila menyimpang dari meteran, kalibrasi pada jarak diketahui.`, 'ok');
      } else {
        setStatus(status, 'Ditolak: ' + res.distance.method, 'err');
      }
    } catch (e) {
      setStatus(status, (e as Error).message, 'err');
    } finally {
      measureBtn.disabled = false;
      calBtn.disabled = false;
    }
  });
  calBtn.addEventListener('click', async () => {
    const known = parseFloat(knownInput.value);
    if (!(known > 0.1) || known > 15) {
      setStatus(status, 'Isi jarak diketahui 0,1–15 meter (diukur dengan meteran).', 'err');
      return;
    }
    measureBtn.disabled = true;
    calBtn.disabled = true;
    setStatus(status, `Kalibrasi pada ${known} m…`, 'info');
    try {
      const res = await mod.calibrateAt(known);
      render();
      setStatus(status, res.valid ? `Kalibrasi selesai. Offset diterapkan; hasil sekarang ${res.distance.value?.toFixed(2)} m (target ${known.toFixed(2)} m).` : 'Kalibrasi gagal: ' + res.distance.method, res.valid ? 'ok' : 'err');
    } catch (e) {
      setStatus(status, (e as Error).message, 'err');
    } finally {
      measureBtn.disabled = false;
      calBtn.disabled = false;
    }
  });
  return () => {
    void mod.stop();
  };
}

export function medanPanel(root: HTMLElement): () => void {
  const mod = new MedanModule();
  const meta = mod.meta;
  root.innerHTML = `
    <div class="page-title">Modul / Medan</div>
    <div class="card">
      <h2>Medan <span class="tag">magnetometer</span></h2>
      <p class="lead">${esc(meta.purpose)}. Sumber: ${esc(meta.source)}. Batasan: ${esc(meta.limitation)}.</p>
      <div class="row"><button id="f-start" class="btn primary">Mulai</button><button id="f-stop" class="btn" disabled>Berhenti</button><button id="f-base" class="btn" disabled>Simpan latar</button><button id="f-clearbase" class="btn danger" disabled>Hapus latar</button></div>
      <div class="status info" id="f-status">Sensor belum berjalan.</div>
    </div>
    <div class="grid2">
      <div class="card"><h3>Besaran medan</h3><div id="f-mag" class="empty">Belum ada data.</div></div>
      <div class="card"><h3>Selisih terhadap latar</h3><div id="f-delta" class="empty">Simpan latar saat tidak ada logam dekat HP, lalu dekatkan benda logam.</div></div>
    </div>`;
  const status = $('#f-status', root);
  const startBtn = $<HTMLButtonElement>('#f-start', root);
  const stopBtn = $<HTMLButtonElement>('#f-stop', root);
  const baseBtn = $<HTMLButtonElement>('#f-base', root);
  const clearBtn = $<HTMLButtonElement>('#f-clearbase', root);
  const magEl = $('#f-mag', root);
  const deltaEl = $('#f-delta', root);
  let baseline: number | null = null;
  if (!mod.isSupported()) {
    setStatus(status, 'tidak tersedia: browser ini tidak menyediakan Magnetometer (Generic Sensor API). Umumnya hanya Chrome Android; iOS Safari tidak mendukung.', 'err');
    startBtn.disabled = true;
    magEl.innerHTML = measurementHtml(unavailable('Magnetometer tidak tersedia di browser ini', 'µT'));
  }
  mod.onUpdate = (a) => {
    magEl.innerHTML = measurementHtml(a.magnitude, 'Besaran medan');
    record('medan', 'magnitude', 'Besaran medan', a.magnitude);
    baseBtn.disabled = a.magnitude.value === null;
    if (baseline !== null && a.magnitude.value !== null) {
      const delta = Math.abs(a.magnitude.value - baseline);
      const m = measurable(delta, 'µT', a.magnitude.uncertainty ?? 0.1, Math.max(10, a.magnitude.confidence - 10), 'Selisih besaran medan terhadap latar yang disimpan; logam atau magnet dekat sensor mengubah medan. Gerakkan HP perlahan; orientasi memengaruhi bacaan.');
      deltaEl.innerHTML = measurementHtml(m, 'Selisih dari latar');
    }
  };
  startBtn.addEventListener('click', async () => {
    startBtn.disabled = true;
    try {
      await mod.start();
      stopBtn.disabled = false;
      setStatus(status, 'Berjalan — bacaan diperbarui tiap ±0,4 detik.', 'ok');
    } catch (e) {
      startBtn.disabled = false;
      setStatus(status, (e as Error).message, 'err');
    }
  });
  stopBtn.addEventListener('click', async () => {
    await mod.stop();
    stopBtn.disabled = true;
    startBtn.disabled = false;
    setStatus(status, 'Dihentikan.', 'info');
  });
  baseBtn.addEventListener('click', () => {
    const v = mod.last?.magnitude.value;
    if (v == null) return;
    baseline = v;
    clearBtn.disabled = false;
    setStatus(status, `Latar disimpan: ${v.toFixed(1)} µT. Sekarang dekatkan benda logam ke HP.`, 'ok');
  });
  clearBtn.addEventListener('click', () => {
    baseline = null;
    clearBtn.disabled = true;
    deltaEl.className = 'empty';
    deltaEl.textContent = 'Latar dihapus.';
    setStatus(status, 'Latar dihapus.', 'info');
  });
  return () => {
    void mod.stop();
  };
}

export function cahayaPanel(root: HTMLElement): () => void {
  const mod = new CahayaModule();
  const meta = mod.meta;
  root.innerHTML = `
    <div class="page-title">Modul / Cahaya</div>
    <div class="card">
      <h2>Cahaya <span class="tag">kamera</span></h2>
      <p class="lead">${esc(meta.purpose)}. Sumber: ${esc(meta.source)}. Batasan: ${esc(meta.limitation)} (Nyquist = laju bingkai / 2).</p>
      <div class="row"><button id="c-start" class="btn primary">Mulai kamera</button><button id="c-stop" class="btn" disabled>Berhenti</button></div>
      <div class="status info" id="c-status">Kamera belum berjalan.</div>
    </div>
    <div class="grid2">
      <div class="card"><h3>Kecerahan</h3><div id="c-bright" class="empty">Belum ada data.</div></div>
      <div class="card"><h3>Kedipan</h3><div id="c-flicker" class="empty">Belum ada data.</div></div>
    </div>
    <div class="card"><p class="lead" style="margin:0">Arahkan kamera belakang ke lampu atau layar. Kamera membaca kecerahan rata-rata 32×32 piksel per bingkai. Kedipan lebih cepat dari setengah laju bingkai tidak dapat diukur dan bisa muncul sebagai frekuensi palsu (aliasing).</p></div>`;
  const status = $('#c-status', root);
  const startBtn = $<HTMLButtonElement>('#c-start', root);
  const stopBtn = $<HTMLButtonElement>('#c-stop', root);
  const brightEl = $('#c-bright', root);
  const flickerEl = $('#c-flicker', root);
  let timer: number | null = null;
  const stopTimer = (): void => {
    if (timer !== null) clearInterval(timer);
    timer = null;
  };
  if (!mod.isSupported()) {
    setStatus(status, 'tidak tersedia: kamera (getUserMedia) tidak ada di browser ini.', 'err');
    startBtn.disabled = true;
    brightEl.innerHTML = measurementHtml(unavailable('Kamera tidak tersedia di browser ini'));
  }
  startBtn.addEventListener('click', async () => {
    startBtn.disabled = true;
    try {
      await mod.start();
      stopBtn.disabled = false;
      setStatus(status, 'Kamera aktif — mengumpulkan bingkai…', 'ok');
      timer = window.setInterval(() => {
        const a = mod.current();
        if (a.fps > 0) {
          brightEl.innerHTML = measurementHtml(a.brightness, 'Kecerahan');
          flickerEl.innerHTML = measurementHtml(a.flicker, 'Kedipan dominan');
          record('cahaya', 'brightness', 'Kecerahan', a.brightness);
          record('cahaya', 'flicker', 'Kedipan', a.flicker);
          setStatus(status, `Kamera aktif — laju bingkai terukur ${a.fps.toFixed(1)} fps, ${mod.getSampleCount()} bingkai.`, 'ok');
        } else {
          setStatus(status, `Mengumpulkan bingkai… ${mod.getSampleCount()} bingkai (butuh minimal 32).`, 'info');
        }
      }, 600);
    } catch (e) {
      startBtn.disabled = false;
      setStatus(status, 'Kamera gagal dimulai: ' + (e as Error).message, 'err');
    }
  });
  stopBtn.addEventListener('click', async () => {
    stopTimer();
    await mod.stop();
    stopBtn.disabled = true;
    startBtn.disabled = false;
    setStatus(status, 'Kamera dihentikan. Hasil terakhir tetap tampil.', 'info');
  });
  return () => {
    stopTimer();
    void mod.stop();
  };
}

export function nadiPanel(root: HTMLElement): () => void {
  const mod = new NadiModule();
  const meta = mod.meta;
  const DURATION = 15;
  root.innerHTML = `
    <div class="page-title">Modul / Nadi</div>
    <div class="card">
      <h2>Nadi <span class="tag">kamera + senter</span></h2>
      <p class="lead">${esc(meta.purpose)}. Sumber: ${esc(meta.source)}. Batasan: ${esc(meta.limitation)}.</p>
      <div class="banner">BUKAN ALAT MEDIS. Hasil hanya untuk eksperimen dan tidak boleh dipakai untuk diagnosis atau keputusan kesehatan.</div>
      <div class="row"><button id="p-start" class="btn primary">Mulai ukur (${DURATION} detik)</button><button id="p-stop" class="btn" disabled>Batalkan</button></div>
      <div class="status info" id="p-status">Siap. Tutup lensa belakang dengan ujung jari sampai menutup penuh.</div>
    </div>
    <div class="card"><h3>Hasil</h3><div id="p-result" class="empty">Belum ada pengukuran.</div></div>`;
  const status = $('#p-status', root);
  const startBtn = $<HTMLButtonElement>('#p-start', root);
  const stopBtn = $<HTMLButtonElement>('#p-stop', root);
  const resultEl = $('#p-result', root);
  let timer: number | null = null;
  const stopTimer = (): void => {
    if (timer !== null) clearInterval(timer);
    timer = null;
  };
  if (!mod.isSupported()) {
    setStatus(status, 'tidak tersedia: kamera (getUserMedia) tidak ada di browser ini.', 'err');
    startBtn.disabled = true;
    resultEl.innerHTML = measurementHtml(unavailable('Kamera tidak tersedia di browser ini', 'bpm'));
  }
  startBtn.addEventListener('click', async () => {
    startBtn.disabled = true;
    try {
      await mod.start();
      stopBtn.disabled = false;
      setStatus(status, mod.torchOn ? 'Merekam… senter menyala. Tahan HP diam.' : 'Merekam… tetapi senter TIDAK didukung browser ini, sinyal kemungkinan buruk dan akan ditolak.', mod.torchOn ? 'ok' : 'err');
      const t0 = performance.now();
      timer = window.setInterval(() => {
        const elapsed = (performance.now() - t0) / 1000;
        if (elapsed < DURATION) {
          setStatus(status, `Merekam… ${elapsed.toFixed(1)} / ${DURATION} detik (${mod.sampleCount()} bingkai). Tahan diam, jangan tekan terlalu keras.`, mod.torchOn ? 'ok' : 'err');
          return;
        }
        stopTimer();
        const a = mod.analyzeNow();
        resultEl.innerHTML = measurementHtml(a.bpm, 'Denyut jantung (bukan alat medis)');
        record('nadi', 'bpm', 'Denyut jantung', a.bpm);
        if (a.valid) setStatus(status, `Selesai: ${a.bpm.value?.toFixed(1)} bpm (keyakinan ${a.bpm.confidence}/100). BUKAN ALAT MEDIS.`, 'ok');
        else setStatus(status, 'Ditolak: ' + (a.reason ?? a.bpm.method), 'err');
        void mod.stop().then(() => {
          stopBtn.disabled = true;
          startBtn.disabled = false;
        });
      }, 250);
    } catch (e) {
      startBtn.disabled = false;
      setStatus(status, 'Kamera gagal dimulai: ' + (e as Error).message, 'err');
    }
  });
  stopBtn.addEventListener('click', async () => {
    stopTimer();
    await mod.stop();
    stopBtn.disabled = true;
    startBtn.disabled = false;
    setStatus(status, 'Dibatalkan.', 'info');
  });
  return () => {
    stopTimer();
    void mod.stop();
  };
}

export function satelitPanel(root: HTMLElement): () => void {
  const mod = new SatelitModule();
  const meta = mod.meta;
  root.innerHTML = `
    <div class="page-title">Modul / Satelit (ESP32)</div>
    <div class="card">
      <h2>Satelit <span class="tag">ESP32 · BLE / Serial</span></h2>
      <p class="lead">${esc(meta.purpose)}. Sumber: ${esc(meta.source)}. Batasan: ${esc(meta.limitation)}.</p>
      <div class="row">
        <button id="s-bt" class="btn primary">Hubungkan Bluetooth LE</button>
        <button id="s-serial" class="btn">Hubungkan Serial (USB)</button>
        <button id="s-stop" class="btn danger" disabled>Putuskan</button>
      </div>
      <div class="status info" id="s-status">Belum terhubung. Nyalakan ESP32 Satelit (nama perangkat: INDRA-Satelit).</div>
      <p class="lead" style="margin-top:10px">Dukungan browser: Web Bluetooth tidak didukung iOS Safari. Web Serial tidak didukung iOS Safari dan Firefox. Pakai Chrome/Edge di Android atau desktop. Firmware dan diagram kabel ada di folder <span class="kv">firmware/esp32/</span>.</p>
    </div>
    <div class="card"><h3>Nilai terakhir dari ESP32</h3><div id="s-list" class="empty">Belum ada data.</div></div>`;
  const status = $('#s-status', root);
  const btBtn = $<HTMLButtonElement>('#s-bt', root);
  const serialBtn = $<HTMLButtonElement>('#s-serial', root);
  const stopBtn = $<HTMLButtonElement>('#s-stop', root);
  const listEl = $('#s-list', root);
  const renderPacket = (p: SatelitPacket): void => {
    const rows = packetToMeasurements(p);
    listEl.innerHTML = rows.map((r) => measurementHtml(r.m, r.label)).join('');
    for (const r of rows) record('satelit', r.key, r.label, r.m);
  };
  const poll = window.setInterval(() => {
    if (mod.last) renderPacket(mod.last.packet);
  }, 800);
  mod.onPacket = (p) => {
    renderPacket(p);
    setStatus(status, `Data diterima (${new Date().toLocaleTimeString('id-ID')}).`, 'ok');
  };
  mod.onError = (e) => setStatus(status, 'Error: ' + e.message, 'err');
  if (!mod.supportsBluetooth()) {
    btBtn.disabled = true;
    btBtn.textContent = 'Bluetooth LE tidak didukung browser ini';
  }
  if (!mod.supportsSerial()) {
    serialBtn.disabled = true;
    serialBtn.textContent = 'Serial tidak didukung browser ini';
  }
  btBtn.addEventListener('click', async () => {
    btBtn.disabled = true;
    serialBtn.disabled = true;
    try {
      await mod.connectBluetooth();
      stopBtn.disabled = false;
      setStatus(status, 'Menghubungkan Bluetooth LE… pilih "INDRA-Satelit" di dialog browser.', 'info');
    } catch (e) {
      stopBtn.disabled = true;
      btBtn.disabled = !mod.supportsBluetooth();
      serialBtn.disabled = !mod.supportsSerial();
      setStatus(status, 'Gagal Bluetooth: ' + (e as Error).message, 'err');
    }
  });
  serialBtn.addEventListener('click', async () => {
    btBtn.disabled = true;
    serialBtn.disabled = true;
    try {
      await mod.connectSerial();
      stopBtn.disabled = false;
      setStatus(status, 'Serial terbuka (115200 baud). Menunggu baris JSON dari ESP32…', 'info');
    } catch (e) {
      btBtn.disabled = !mod.supportsBluetooth();
      serialBtn.disabled = !mod.supportsSerial();
      stopBtn.disabled = true;
      setStatus(status, 'Gagal Serial: ' + (e as Error).message, 'err');
    }
  });
  stopBtn.addEventListener('click', async () => {
    await mod.stop();
    stopBtn.disabled = true;
    btBtn.disabled = !mod.supportsBluetooth();
    serialBtn.disabled = !mod.supportsSerial();
    setStatus(status, 'Terputus.', 'info');
  });
  return () => {
    clearInterval(poll);
    void mod.stop();
  };
}
