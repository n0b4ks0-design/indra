# INDRA

**"Ukur yang terlihat, dengarkan yang tersembunyi."**

HP menjadi alat indera digital. Sensor menangkap sinyal, pemrosesan sinyal mengubahnya menjadi angka, AI menafsirkan artinya.

Alur: **Sensor → Filter → Ciri → Fusi → AI → Jawaban + keyakinan → Memori**

INDRA adalah PWA (TypeScript + Vite) yang berjalan di browser. Semua pemrosesan sinyal dan data mentah tetap di perangkat. AI bersifat opsional: aplikasi tetap berjalan tanpanya.

Sumber kebenaran proyek: [point.md](point.md).

## Modul

| Modul | Fungsi | Sumber | Batasan |
|---|---|---|---|
| Getar | frekuensi getaran, kesehatan kipas & motor | accelerometer (DeviceMotion) | frekuensi terbatas oleh laju sensor |
| Telinga | frekuensi dominan, level relatif, anomali bunyi mesin | mikrofon (Web Audio) | desibel hanya relatif tanpa kalibrasi |
| Mata | panjang dan luas benda dari foto | kamera + kartu acuan ID-1 (85,60 × 53,98 mm) | benda dan acuan harus sebidang |
| Gema | jarak, ukuran ruangan | speaker + mikrofon (chirp + korelasi silang) | eksperimental, terganggu bising |
| Medan | logam dan medan magnet | magnetometer | sering tidak tersedia di browser |
| Cahaya | terang dan kedipan | kamera | dibatasi frame rate (Nyquist = fps/2) |
| Nadi | denyut jantung sendiri | kamera + senter | **bukan alat medis** |
| Satelit | suhu, kelembapan, jarak, gas | ESP32 via Bluetooth LE atau Serial | perlu perangkat tambahan, bukan alat keselamatan |

## Fitur di luar nalar

1. **Sidik Jari Benda** — rekam contoh bunyi ketukan berlabel; k-NN di perangkat mengenali benda. Jawab "tidak yakin" bila ketukan jauh dari semua contoh. Harus dilatih pengguna.
2. **Detektif** — mengirim hanya ringkasan angka ke LLM (bila AI aktif); keluaran: dugaan, alternatif, pengukuran berikutnya. Tanpa AI: saran lokal tanpa dugaan otomatis.
3. **Mesin Waktu** — menyimpan kondisi normal (garis dasar di IndexedDB) dan memperingatkan bila angka berubah melewati toleransi.
4. **Peta Tak Kasatmata** — peta panas kebisingan, medan magnet, atau cahaya per titik ruangan (denah 8 × 6 m, interpolasi IDW — perkiraan, bukan pengukuran).
5. **Sinestesia** — getaran diubah jadi suara, suara jadi warna.
6. **Tanya Ruangan** — tanya dengan bahasa biasa; mode lokal menampilkan angka relevan, mode AI menjawab dari ringkasan angka saja.
7. **Laboratorium Saku** — ayunan untuk mengukur gravitasi (g = 4π²L/T²), resonansi nada tabung untuk cepat rambat bunyi (v = 4·f·L).
8. **Pabrik Indera** — AI hanya merangkai modul yang ada lewat konfigurasi JSON tervalidasi (daftar putih modul/aksi). Tidak ada `eval` atau kode bebas.

## Aturan proyek

- Tidak ada data palsu. Sensor yang tidak ada ditulis **"tidak tersedia"**.
- Setiap hasil berisi: nilai, satuan, ketidakpastian, keyakinan (0–100), metode.
- Data mentah (audio, foto, getaran, garis dasar, contoh ketukan, peta) tetap di perangkat.
- Tidak ada pengenalan wajah, pelacakan orang, atau penyadapan.
- Kunci API tidak ditanam di kode. Penyedia AI diatur pengguna sendiri (base URL, model, kunci) dan kunci hanya disimpan di `sessionStorage` tab tersebut.
- Saat AI aktif, hanya **ringkasan angka** (nilai, satuan, ketidakpastian, keyakinan, metode) yang dikirim ke endpoint yang kamu isi.

## Struktur repo

```
indra/
  index.html, package.json, tsconfig.json, vite.config.ts, vitest.config.ts
  public/                 manifest PWA, service worker, ikon
  src/core/               tipe, antarmuka plugin, izin, kalibrasi, penyimpanan angka terakhir
  src/dsp/                FFT, filter, korelasi silang, homografi, statistik
  src/sensors/            satu berkas per modul (analisis murni + perekat browser)
  src/fusion/             ciri, k-NN, anomali spektrum, Mesin Waktu
  src/ai/                 penyedia LLM, Detektif, Tanya Ruangan, Pabrik Indera
  src/memory/             IndexedDB
  src/features/           peta panas, sinestesia, laboratorium saku
  src/ui/                 panel modul, grafik spektrum/spektrogram, radar, tema
  firmware/esp32/         firmware ESP32 Satelit + diagram kabel
  tests/                  tes unit Vitest (DSP, sensor sintetis, fusi, AI parsing)
  README.md
  point.md
```

## Menjalankan

Butuh Node.js 18+.

```bash
npm install
npm run dev       # server pengembangan (http://localhost:5173)
npm run build     # typecheck + build produksi ke dist/
npm run preview   # menyajikan dist/
npm test          # tes unit Vitest
```

### HTTPS untuk HP

Sensor (kamera, mikrofon, gerak, magnetometer, Bluetooth, Serial) umumnya **hanya aktif di HTTPS** (atau `localhost`). Untuk uji di HP:

1. `npm run build` → unggah folder `dist/` ke hosting statis HTTPS (GitHub Pages, Cloudflare Pages, Netlify, dsb.). `vite.config.ts` memakai `base: './'` sehingga bisa diletakkan di subpath.
2. Buka URL HTTPS itu di Chrome Android / Safari iOS.
3. Atau di jaringan lokal, pakai terowongan HTTPS ke `npm run preview` (port 4173).

## Cara uji di HP

- **Getar**: buka di Chrome Android (atau Safari iOS lewat HTTPS). Tekan Mulai, pegang HP dan tempelkan ke kipas/motor. Catat frekuensi dominan pada tiap tingkat kecepatan kipas.
- **Telinga**: tekan Mulai, dekatkan mikrofon ke mesin. Tekan "Rekam kondisi normal (3 detik)" saat mesin sehat, lalu ubah kondisi untuk melihat skor anomali.
- **Mata**: letakkan kartu ID-1 (KTP/SIM/kartu bank) di bidang yang sama dengan benda, foto dari atas. Ketuk 4 sudut kartu searah jarum jam mulai kiri-atas, lalu ukur benda yang panjangnya sudah diketahui (meteran/penggaris).
- **Gema**: tekan Aktifkan audio, arahkan ke dinding, tekan Ukur jarak. Kalibrasi pada jarak diketahui (mis. 1,00 m dari meteran), lalu bandingkan dengan meteran di 0,5 m, 1 m, 2 m.
- **Medan**: kalau tombol Mulai tidak tersedia, browser tidak menyediakan Magnetometer — tulis "tidak tersedia".
- **Cahaya**: arahkan kamera ke lampu. Bandingkan kedipan lampu dengan lampu lain.
- **Nadi**: tutup lensa belakang dengan ujung jari, senter menyala, tahan diam 15 detik. Hasil buruk akan ditolak.
- **Satelit**: ikuti [firmware/esp32/README.md](firmware/esp32/README.md).
- **Sidik Jari Benda**: rekam minimal 2 label (mis. "galon penuh", "galon kosong"), 2–3 contoh per label, lalu tekan Kenali ketukan.
- **Detektif / Tanya / Pabrik**: isi konfigurasi AI di panel Detektif (base URL OpenAI-compatible, model, kunci API) atau biarkan AI nonaktif.

Catat hasil, merek HP, dan browser di bagian Status pada [point.md](point.md). Jangan mengarang angka akurasi.

## Dukungan browser (ringkas)

| Fitur | Chrome/Edge Android | Chrome/Edge desktop | Safari iOS | Firefox |
|---|---|---|---|---|
| Kamera & mikrofon | ya | ya | ya | ya |
| Gerak (DeviceMotion) | ya | terbatas | ya (tombol izin) | terbatas |
| Magnetometer | Chrome Android (Generic Sensor) | tidak | tidak | tidak |
| Web Bluetooth (Satelit) | ya | ya | **tidak** | tidak/terbatas |
| Web Serial (Satelit) | sebagian | ya | **tidak** | tidak |
| Senter (torch) untuk Nadi | ya | jarang | tidak | jarang |

PWA dapat dipasang ke layar utama. Service worker hanya meng-cache aset aplikasi dari origin sendiri; permintaan ke penyedia LLM tidak pernah di-cache.

## Tes

```bash
npm test
```

Tes unit memakai sinyal sintetis (sinusoid, chirp + pantulan sintetis, kartu ID-1 buatan, deret denyut buatan, JSON ESP32) di Node. Tes ini memverifikasi matematika dan logika penolakan; **bukan** pengganti pengukuran nyata di HP. Lihat tabel akurasi di `point.md` — diisi hanya dari hasil uji nyata pengguna.

## Privasi & keamanan

- Tidak ada backend. Tidak ada analitik. Tidak ada pelacakan.
- Semua data mentah dan memori (IndexedDB `indra`) tetap di perangkat.
- Satu-satunya koneksi keluar adalah ke endpoint LLM yang kamu isi sendiri, dan hanya saat kamu menekan tombol AI, berisi ringkasan angka.
- Kunci API tidak ada di repo; tidak disimpan di IndexedDB/localStorage.
- Tidak ada fitur pengenalan wajah, pelacakan orang, atau penyadapan. Kamera hanya dipakai untuk mengukur objek/foto, kecerahan, dan denyut lewat jari.
