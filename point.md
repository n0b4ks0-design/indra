# INDRA — point.md

> Sumber kebenaran proyek. Setiap perubahan kode harus memperbarui berkas ini.

## 1. Konsep

INDRA: "Ukur yang terlihat, dengarkan yang tersembunyi."
HP menjadi alat indera digital. Sensor menangkap sinyal, pemrosesan sinyal mengubahnya menjadi angka, AI menafsirkan artinya.

Alur: Sensor → Filter → Ciri → Fusi → AI → Jawaban + keyakinan → Memori

## 2. Modul

| Modul | Fungsi | Sumber | Batasan |
|---|---|---|---|
| Mata | panjang, luas, sudut | kamera + kartu acuan | benda dan acuan harus sebidang |
| Gema | jarak, ukuran ruangan | speaker + mikrofon | eksperimental, terganggu bising |
| Telinga | frekuensi, anomali mesin | mikrofon | desibel hanya relatif tanpa kalibrasi |
| Getar | kesehatan kipas, motor | accelerometer | frekuensi terbatas oleh laju sensor |
| Medan | logam dan magnet | magnetometer | sering tidak tersedia di browser |
| Cahaya | terang dan kedipan | kamera | dibatasi frame rate |
| Nadi | denyut jantung sendiri | kamera + senter | bukan alat medis |
| Satelit | suhu, kelembapan, jarak, gas | ESP32 | perlu perangkat tambahan, bukan alat keselamatan |

Catatan implementasi:
- Mata: 4 sudut kartu ID-1 → homografi ke bidang mm; jarak 2 titik atau luas poligon; ketidakpastian dari pergeseran ±2 px tiap sudut/titik. Sudut (sudut bangun) belum diimplementasikan sebagai fitur terpisah — lihat Audit.
- Gema: chirp 500–6000 Hz, korelasi silang terhadap sinyal langsung, kalibrasi offset pada jarak diketahui, hasil ditolak bila korelasi puncak < 0,12 atau SNR < 5.
- Getar: resampling ke laju terukur, hapus gravitasi (rata-rata tiap sumbu), FFT vektor, ambang getaran minimum 0,01 m/s².
- Cahaya: kecerahan rata-rata 32×32 piksel, kedipan dari FFT deret kecerahan; laju bingkai dari `requestVideoFrameCallback` bila ada, jika tidak dari `requestAnimationFrame`.
- Nadi: bandpass 0,7–3,5 Hz + FFT kanal merah; ditolak bila < 8 detik, RMS < 0,03, atau rasio puncak/median < 4. Label "BUKAN ALAT MEDIS" di UI dan di metode.
- Satelit: firmware `firmware/esp32/indra_satelit/indra_satelit.ino`, JSON per baris lewat BLE notify (nama `INDRA-Satelit`) atau Serial 115200.

## 3. Fitur "di luar nalar"

1. Sidik Jari Benda — k-NN (k=3, fitur ternormalisasi z-score: frekuensi dominan, sentroid, waktu peluruhan, kerataan spektral); "tidak yakin" bila jarak terdekat > ambang. Dilatih pengguna, contoh disimpan di IndexedDB.
2. Detektif — ringkasan angka saja yang dikirim ke LLM; dugaan, alternatif, pengukuran berikutnya. Tanpa AI → saran lokal.
3. Mesin Waktu — garis dasar di IndexedDB; peringatan bila |sekarang − dasar| > max(3×ketidakpastian, 5% |dasar|).
4. Peta Tak Kasatmata — titik ditandai manual pada denah 8×6 m; interpolasi IDW; jenis bising (Telinga level relatif), magnet (Medan), cahaya (Cahaya).
5. Sinestesia — getaran → nada (×16, 60–1200 Hz); spektrum → warna (hue log 50 Hz–12 kHz).
6. Tanya Ruangan — pertanyaan bahasa biasa; tanpa AI menampilkan angka relevan; dengan AI menjawab dari ringkasan angka saja.
7. Laboratorium Saku — ayunan (g = 4π²L/T², timer manual) dan resonansi pipa tertutup satu ujung (v = 4·f·L, frekuensi dari Telinga).
8. Pabrik Indera — AI hanya boleh menghasilkan JSON `{name, steps:[{module, action, label}]}`; divalidasi terhadap daftar putih modul/aksi; tidak ada eval/kode bebas.

## 4. Aturan proyek

- Tidak ada data palsu; sensor yang tidak ada ditulis "tidak tersedia".
- Setiap hasil: nilai, satuan, ketidakpastian, keyakinan (0–100), metode.
- Data mentah tetap di perangkat.
- Tidak ada pengenalan wajah, pelacakan orang, atau penyadapan.
- Kunci API tidak ditanam di kode (diisi pengguna, hanya di `sessionStorage`).

## 5. Struktur repo

```
indra/
  src/core/       antarmuka plugin, izin, kalibrasi, tipe, store angka terakhir
  src/dsp/        FFT, filter, korelasi, homografi, statistik
  src/sensors/    satu berkas per modul
  src/fusion/     ciri, klasifikasi k-NN, anomali, Mesin Waktu
  src/ai/         penyedia LLM, Detektif, Tanya Ruangan, Pabrik Indera
  src/memory/     IndexedDB
  src/features/   peta panas, sinestesia, laboratorium saku
  src/ui/         panel, radar, grafik, tema
  firmware/esp32/ firmware + diagram kabel
  tests/          tes unit Vitest
  README.md
  point.md
```

## 6. Status

- ☑︎ Ide dan prompt selesai
- ☑︎ Tahap 1 — kerangka, antarmuka plugin (`isSupported, calibrate, start, stop, read`), halaman izin (termasuk tombol izin gerak iOS), tema radar gelap berbahasa Indonesia, modul Getar (FFT, hapus gravitasi, laju sampel sebenarnya). Tes unit lulus. **Belum diuji di HP.**
- ☑︎ Tahap 2 — Telinga (Web Audio, spektrogram, frekuensi dominan, level relatif dBFS, anomali vs garis dasar) dan Mata (homografi 4 sudut kartu ID-1, jarak, luas, ketidakpastian). Tes unit lulus. **Belum diuji di HP.**
- ☑︎ Tahap 3 — Gema (chirp + korelasi silang, kalibrasi, tolak puncak lemah), Medan (hanya jika Magnetometer ada), Cahaya (kecerahan + kedipan, batas frame rate), Nadi (label bukan alat medis, tolak sinyal buruk). Tes unit lulus. **Belum diuji di HP.**
- ☑︎ Tahap 4 — Sidik Jari Benda (k-NN IndexedDB), Mesin Waktu, Detektif, AI opsional (aplikasi tetap jalan tanpa AI). Tes unit lulus. **Belum diuji di HP.**
- ☑︎ Tahap 5 — Peta Tak Kasatmata, Sinestesia, Tanya Ruangan, Laboratorium Saku, Pabrik Indera (JSON tervalidasi). Tes unit lulus. **Belum diuji di HP.**
- ☑︎ Tahap 6 — firmware ESP32 Satelit + plugin penerima (BLE/Serial) + diagram kabel & peringatan tegangan di `firmware/esp32/README.md`. **Firmware belum diunggah/diuji di perangkat nyata.**
- ☑︎ Audit — lihat bagian 9. Audit dilakukan terhadap kode dan tes unit di Node, bukan terhadap pengukuran nyata di HP.

Tanda ☑︎ berarti kode dan tes unit selesai, bukan berarti akurasi terverifikasi di perangkat nyata.

## 7. Cara uji

- Jalankan lewat HTTPS; sensor umumnya tidak aktif di HTTP biasa.
- Mata: ukur benda yang panjangnya sudah diketahui.
- Gema: bandingkan dengan meteran di 0,5 m, 1 m, 2 m.
- Getar: bandingkan kipas pada tiap tingkat kecepatan.
- Catat hasil, merek HP, dan browser di bagian Status.

## 8. Catatan uji & tabel akurasi

**Catatan uji: (belum ada pengukuran nyata di HP.)**

| Modul | HP / browser | Kondisi uji | Nilai acuan | Hasil INDRA | Galat | Tanggal |
|---|---|---|---|---|---|---|
| Getar | — | — | — | — | — | — |
| Telinga | — | — | — | — | — | — |
| Mata | — | — | — | — | — | — |
| Gema | — | — | — | — | — | — |
| Medan | — | — | — | — | — | — |
| Cahaya | — | — | — | — | — | — |
| Nadi | — | — | — | — | — | — |
| Satelit | — | — | — | — | — | — |

Tabel ini sengaja kosong. Jangan mengisi angka tanpa pengukuran nyata. Yang sudah terverifikasi hanya tes unit dengan sinyal sintetis (lihat bagian 9).

## 9. Audit

Lingkup: seluruh repo (kode, tes, firmware, dokumentasi). Dijalankan: `npm run typecheck`, `npm run build`, `npm test` (lihat hasil di akhir).

### 9.1 Bug yang ditemukan & diperbaiki saat pengembangan

- Satuan waktu: `sampleRateFromTimes` mengharapkan detik, tetapi Getar, Cahaya, dan Nadi awalnya mengirim milidetik → laju sampel salah 1000×. Diperbaiki dengan konversi `t / 1000` sebelum menghitung laju dan resampling. Dikunci oleh tes Getar, Cahaya, Nadi.
- Getar: sinyal gravitasi konstan menghasilkan puncak derau numerik. Ditambahkan ambang amplitudo minimum 0,01 m/s² → hasil "tidak ada getaran", keyakinan rendah. Dikunci tes.
- Mata: uji perspektif awal memetakan arah homografi terbalik (kesalahan tes, bukan kode). Diperbaiki di tes; sekarang diuji dengan pemetaan balik mm → foto.

### 9.2 Klaim yang perlu dijaga (tidak berlebihan)

- **Telinga**: nilai dB adalah dBFS relatif, bukan dB SPL. Tidak bisa dibandingkan antar perangkat.
- **Gema**: eksperimental. Akurasi bergantung pada pantulan, kebisingan, dan geometri. Offset kalibrasi disimpan di localStorage; ketidakpastian tidak mencakup kesalahan kalibrasi. Jarak maksimum praktis bergantung pada waktu rekam (±0,35 s setelah chirp → teoretis ±60 m, tetapi pantulan nyata biasanya jauh lebih lemah).
- **Cahaya & Nadi**: kedipan/denyut di atas fps/2 tidak terlihat (aliasing mungkin terjadi). Nadi sangat bergantung pada penutup lensa dan dukungan senter; banyak pembacaan akan ditolak sebagai sinyal buruk — itu perilaku yang benar.
- **Getar**: frekuensi di atas Nyquist (laju/2, umumnya 30–60 Hz tergantung perangkat) tidak terlihat. Laju `DeviceMotion` berbeda per perangkat/browser.
- **Mata**: hanya akurat bila benda dan kartu sebidang dan foto tidak terlalu miring. `pxError` tetap 2 px adalah asumsi, bukan pengukuran. Ketidakpastian adalah estimasi konservatif (geser satu titik sekaligus), bukan interval kepercayaan statistik.
- **Medan**: nilai absolut bergantung pada kalibrasi magnetometer ponsel; hanya selisih relatif yang bermakna.
- **Sidik Jari Benda**: ciri diambil dari segmen audio setelah puncak ketukan hingga akhir rekaman (termasuk gemuruh ruangan); hasil sangat bergantung pada cara mengetuk dan jarak mikrofon. Klaim "mengenali benda" hanya berlaku untuk kondisi latih yang mirip.
- **Peta Tak Kasatmata**: warna di antara titik adalah interpolasi IDW (perkiraan matematis), bukan pengukuran.
- **Pabrik Indera**: hanya merangkai angka yang SUDAH terukur; jika modul belum dijalankan, hasilnya "tidak tersedia". Tidak ada akuisisi sensor otomatis di dalam Pabrik.
- **Detektif/Tanya**: kualitas jawaban AI bergantung pada model yang dipilih pengguna; prompt melarang mengarang angka, tetapi keluaran LLM tetap tidak dijamin. Mode lokal tidak melakukan diagnosis.
- **Satelit**: ketidakpastian memakai angka khas datasheet; gas adalah ADC mentah belum terkalibrasi; bukan alat keselamatan.
- **Kartu sudut** (mengukur sudut benda dari foto) disebut di konsep modul Mata tetapi belum dibuat sebagai fitur terpisah; yang ada: jarak dan luas.

### 9.3 Privasi

- Tidak ada backend, analitik, atau pelacakan. Tidak ada kode jaringan selain `fetch` ke endpoint LLM yang diisi pengguna.
- Data mentah (audio, foto, getaran) tidak dikirim ke mana pun; hanya ringkasan angka yang dikirim saat tombol AI ditekan.
- Kunci API hanya di `sessionStorage` (hilang saat tab ditutup); tidak ada kunci di repo.
- Service worker hanya meng-cache permintaan GET ke origin sendiri; permintaan lintas-origin (LLM) dilewatkan.
- Tidak ada pengenalan wajah, pelacakan orang, atau penyadapan. Kamera Nadi/Cahaya hanya menghitung rata-rata piksel; foto Mata diproses di canvas lokal. Rekaman audio Sidik Jari Benda diproses di memori lalu dibuang (tidak disimpan).
- Permintaan AI dibatasi HTTPS (atau http://localhost) di panel Detektif.

### 9.4 Dukungan browser

- **Kamera/mikrofon (getUserMedia, Web Audio)**: Chrome, Edge, Firefox, Safari modern. Wajib HTTPS/localhost.
- **DeviceMotion**: Chrome Android, Safari iOS (wajib `requestPermission` dari tombol — tersedia di panel Izin dan dipanggil oleh Getar). Desktop umumnya tanpa sensor.
- **Magnetometer (Generic Sensor API)**: umumnya hanya Chrome Android. Browser lain → "tidak tersedia".
- **Web Bluetooth**: Chrome/Edge Android & desktop. **iOS Safari tidak mendukung.**
- **Web Serial**: Chrome/Edge desktop & sebagian Android. **iOS Safari tidak mendukung**; Firefox tidak mendukung.
- **Senter (torch)**: banyak browser Android; iOS Safari tidak mendukung → Nadi kemungkinan menolak sinyal. Itu ditampilkan.
- **PWA/service worker**: Chrome, Edge, Firefox, Safari 16.4+.
- `navigator.requestVideoFrameCallback`: Chrome/Edge/Safari modern; fallback ke `requestAnimationFrame` (laju bingkai terukur bisa melebihi laju kamera sebenarnya pada perangkat yang menahan bingkai → batas Nyquist bisa terlalu optimistis; tercatat di metode sebagai laju bingkai terukur).
- `ScriptProcessorNode` (deprecated) dipakai untuk rekam mentah Gema, Sidik Jari, Lab Saku; masih berfungsi di browser utama.

### 9.5 Yang belum diverifikasi

- Semua perilaku di HP nyata (sensor, izin, akurasi) — **belum diuji**.
- Firmware ESP32 belum dikompilasi/diunggah di perangkat nyata.
- Interaksi UI (klik, sentuh, foto) belum diuji otomatis; hanya typecheck + build.
- Panggilan LLM nyata belum diuji (butuh kunci API pengguna); hanya parsing balasan dan fallback tanpa AI yang diuji.
- Data akurasi nyata: belum ada (lihat bagian 8).
