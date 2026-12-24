# ESP32 Satelit — firmware & kabel

Modul **Satelit** di INDRA membaca sensor tambahan lewat ESP32:

| Nilai | Sensor | Pin ESP32 | Satuan yang dikirim | Ketidakpastian (khas datasheet) |
|---|---|---|---|---|
| `suhu` | DHT22 | GPIO 4 | °C | ±0,5 °C |
| `kelembapan` | DHT22 | GPIO 4 | %RH | ±3 %RH |
| `jarak` | HC-SR04 | TRIG GPIO 5, ECHO GPIO 18 | cm | ±0,5 cm |
| `gas` | MQ-2 (AO) | GPIO 34 (ADC1) | ADC 12-bit 0–4095 | mentah, belum dikalibrasi ke ppm |

Keluaran: satu baris JSON per detik, mis. `{"suhu":27.5,"kelembapan":60.0,"jarak":123.0,"gas":450}`.
Dikirim lewat **Bluetooth LE** (notify, nama perangkat `INDRA-Satelit`) **dan** **Serial 115200 baud**.

## Diagram kabel

```
                       ESP32 DevKit V1 (USB 5 V → VIN)
                 ┌────────────────────────────────────────┐
  DHT22          │                                        │
  VCC ── 3,3 V ──┤ 3V3                                    │
  DATA ─┬────────┤ GPIO4        (pull-up 10 kΩ ke 3,3 V)  │
        └─ 10 kΩ ┤                                        │
  GND ───────────┤ GND                                    │
                 │                                        │
  HC-SR04        │                                        │
  VCC ── 5 V ────┤ VIN (5 V)                              │
  TRIG ──────────┤ GPIO5                                  │
  ECHO ──[R1 1k]─┤ GPIO18 ──[R2 2k]── GND   (pembagi 5V→3,3V)
  GND ───────────┤ GND                                    │
                 │                                        │
  MQ-2           │                                        │
  VCC ── 5 V ────┤ VIN (5 V)   (pemanas, tunggu 1–2 menit)│
  AO ───[R1 10k]─┤ GPIO34 ──[R2 20k]── GND  (pembagi 5V→3,3V)
  GND ───────────┤ GND                                    │
                 └────────────────────────────────────────┘
```

Pembagi tegangan: Vout = Vin × R2 / (R1 + R2).

- HC-SR04 ECHO: 5 V × 2k/(1k+2k) = 3,33 V → aman untuk GPIO18.
- MQ-2 AO: hingga 5 V × 20k/(10k+20k) = 3,33 V → aman untuk GPIO34.

## Peringatan tegangan & keselamatan

- **GPIO ESP32 tidak tahan 5 V.** Jangan pernah menyambungkan ECHO HC-SR04 atau AO MQ-2 langsung ke GPIO. Selalu pakai pembagi tegangan seperti di atas.
- Semua GND (ESP32, DHT22, HC-SR04, MQ-2) harus disatukan.
- MQ-2 memakai pemanas 5 V dan panas. Jauhkan dari bahan mudah terbakar. Nilainya belum dikalibrasi ke ppm — **bukan alat keselamatan** dan tidak boleh dipakai untuk mendeteksi kebocoran gas.
- HC-SR04 tidak akurat untuk permukaan miring atau lunak.
- DHT22 butuh pull-up 10 kΩ pada DATA.
- ESP32 ditenagai USB 5 V; jangan memberi 5 V ke pin 3V3.

## Cara pakai

1. Arduino IDE → Board Manager: pasang paket **esp32** (Espressif). Pilih board **ESP32 Dev Module**.
2. Library Manager: pasang **DHT sensor library** (Adafruit) dan **Adafruit Unified Sensor**.
3. Buka `firmware/esp32/indra_satelit/indra_satelit.ino`, unggah ke ESP32.
4. Di INDRA (HTTPS), buka modul **Satelit**:
   - **Hubungkan Bluetooth LE** → pilih `INDRA-Satelit` (Chrome/Edge Android atau desktop).
   - **Hubungkan Serial (USB)** → pilih port ESP32 (Chrome/Edge desktop/Android; tutup Serial Monitor Arduino IDE dulu, 115200 baud).
5. Nilai muncul tiap ±1 detik. Bila tidak ada data, periksa kabel dan buka Serial Monitor.

## Dukungan browser (Satelit)

| Browser | Bluetooth LE | Serial |
|---|---|---|
| Chrome / Edge desktop | ya | ya |
| Chrome Android | ya | sebagian (butuh OTG) |
| Safari iOS | **tidak** | **tidak** |
| Firefox | tidak / terbatas | tidak |

Untuk iPhone, tidak ada jalan lewat browser: iOS Safari tidak mendukung Web Bluetooth maupun Web Serial. Pakai browser di Android/desktop untuk modul Satelit.
