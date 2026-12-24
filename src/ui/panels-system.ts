import { getCapabilities, isSecure, requestMotionPermission } from '../core/permissions';
import { MODULES } from '../core/types';
import { $, esc, setStatus } from './dom';

export function izinPanel(root: HTMLElement): () => void {
  const caps = getCapabilities();
  const pill = (s: string): string => (s === 'siap' ? 'ok' : s === 'perlu izin' ? 'warn' : 'err');
  root.innerHTML = `
    <div class="page-title">Sistem / Izin &amp; Dukungan</div>
    <div class="card">
      <h2>Izin Sensor <span class="tag">perangkat ini</span></h2>
      <p class="lead">Sensor hanya aktif di konteks aman (HTTPS atau localhost). ${isSecure() ? 'Halaman ini berjalan di konteks aman.' : 'Halaman ini TIDAK berjalan di HTTPS/localhost — sensor umumnya tidak akan aktif.'}</p>
      <table class="tbl">
        <thead><tr><th>Kemampuan</th><th>Status</th><th>Catatan</th></tr></thead>
        <tbody>
          ${caps.map((c) => `<tr><td>${esc(c.name)}</td><td><span class="pill ${pill(c.status)}">${esc(c.status)}</span></td><td>${esc(c.note)}</td></tr>`).join('')}
        </tbody>
      </table>
      <div class="row"><button id="i-motion" class="btn primary">Minta izin gerak (iOS)</button></div>
      <div class="status info" id="i-status">Di iOS, izin gerak harus diminta lewat tombol (dipicu sentuhan pengguna). Di Android biasanya langsung aktif saat modul dimulai.</div>
    </div>
    <div class="card">
      <h3>Dukungan browser (ringkas)</h3>
      <ul class="clean">
        <li><b>Chrome / Edge Android & desktop</b>: paling lengkap (kamera, mikrofon, gerak, Web Bluetooth, Web Serial di desktop, Magnetometer di Chrome Android).</li>
        <li><b>Safari iOS</b>: kamera, mikrofon, gerak (wajib tombol izin) berjalan; <b>tidak mendukung Web Bluetooth dan Web Serial</b>, Magnetometer biasanya tidak tersedia. Satelit ESP32 tidak bisa dipakai di Safari iOS.</li>
        <li><b>Firefox</b>: kamera, mikrofon, gerak berjalan; Web Bluetooth/Serial terbatas atau tidak ada tergantung platform; Magnetometer tidak tersedia.</li>
        <li><b>Nadi dan Cahaya</b> dibatasi laju bingkai kamera; <b>Nadi</b> butuh dukungan senter (torch) untuk sinyal layak.</li>
      </ul>
    </div>
    <div class="card">
      <h3>Aturan data</h3>
      <ul class="clean">
        <li>Tidak ada data palsu: sensor yang tidak ada ditulis "tidak tersedia".</li>
        <li>Setiap hasil berisi nilai, satuan, ketidakpastian, keyakinan (0–100), dan metode.</li>
        <li>Data mentah (audio, foto, getaran, garis dasar, contoh ketukan, peta) tetap di perangkat (memori / IndexedDB).</li>
        <li>Hanya ringkasan angka yang dikirim ke penyedia LLM, dan hanya bila kamu mengisi konfigurasi AI sendiri.</li>
        <li>Tidak ada pengenalan wajah, pelacakan orang, atau penyadapan.</li>
        <li>Kunci API tidak ditanam di kode; kunci yang kamu masukkan hanya disimpan di sessionStorage tab ini.</li>
      </ul>
    </div>
    <div class="card">
      <h3>Daftar modul</h3>
      <table class="tbl">
        <thead><tr><th>Modul</th><th>Fungsi</th><th>Sumber</th><th>Batasan</th></tr></thead>
        <tbody>
          ${MODULES.map((m) => `<tr><td><b>${esc(m.name)}</b></td><td>${esc(m.purpose)}</td><td>${esc(m.source)}</td><td>${esc(m.limitation)}</td></tr>`).join('')}
        </tbody>
      </table>
    </div>`;
  const st = $('#i-status', root);
  $('#i-motion', root).addEventListener('click', async () => {
    const ok = await requestMotionPermission();
    if (ok) setStatus(st, 'Izin gerak diberikan (atau tidak diperlukan di browser ini).', 'ok');
    else setStatus(st, 'Izin gerak ditolak atau DeviceMotion tidak tersedia di browser ini.', 'err');
  });
  return () => undefined;
}
