/*
 * INDRA Satelit — firmware ESP32
 * Membaca DHT22 (suhu, kelembapan), HC-SR04 (jarak), MQ-2 (gas, nilai ADC mentah).
 * Mengirim satu baris JSON per detik lewat Bluetooth LE (notify) DAN Serial 115200 baud.
 * Contoh keluaran: {"suhu":27.5,"kelembapan":60.0,"jarak":123,"gas":450}
 *
 * PENTING — TEGANGAN:
 *  - ESP32 GPIO TIDAK tahan 5 V. Semua sinyal 5 V (ECHO HC-SR04, AO MQ-2) WAJIB lewat pembagi tegangan.
 *  - HC-SR04 VCC ke 5 V (pin VIN/USB), ECHO → R1 1 kΩ seri ke GPIO18, R2 2 kΩ dari GPIO18 ke GND (≈3,3 V).
 *  - MQ-2 VCC ke 5 V, AO → R1 10 kΩ seri ke GPIO34, R2 20 kΩ dari GPIO34 ke GND (≈3,3 V). MQ-2 butuh pemanas, tunggu 1–2 menit.
 *  - DHT22: VCC 3,3 V, DATA ke GPIO4 dengan resistor pull-up 10 kΩ ke 3,3 V.
 *  - Semua GND disatukan.
 *  - MQ-2 belum dikalibrasi ke ppm dan BUKAN alat keselamatan.
 *
 * Library (Arduino IDE Library Manager): "DHT sensor library" (Adafruit) + "Adafruit Unified Sensor".
 * Board: "ESP32 Dev Module". Untuk melihat Serial: Tools → Monitor (115200 baud).
 * Catatan: Serial monitor Arduino IDE memakai port yang sama; tutup monitor sebelum memilih port di INDRA (Web Serial).
 * Browser: Web Bluetooth/Web Serial tidak didukung iOS Safari. Pakai Chrome/Edge di Android atau desktop.
 */

#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>
#include <DHT.h>

#define DHTPIN 4
#define DHTTYPE DHT22
#define TRIG_PIN 5
#define ECHO_PIN 18
#define GAS_PIN 34

// Harus sama dengan src/sensors/satelit.ts
#define BLE_NAME "INDRA-Satelit"
#define BLE_SERVICE "6e400001-b5a3-f393-e0a9-e50e24dcca9e"
#define BLE_TX "6e400003-b5a3-f393-e0a9-e50e24dcca9e" // notify (ESP32 → HP)
#define BLE_RX "6e400002-b5a3-f393-e0a9-e50e24dcca9e" // write  (HP → ESP32, tidak dipakai)

DHT dht(DHTPIN, DHTTYPE);
BLECharacteristic *txChar = nullptr;
bool deviceConnected = false;
unsigned long lastSend = 0;

class ServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer *) override {
    deviceConnected = true;
  }
  void onDisconnect(BLEServer *) override {
    deviceConnected = false;
    BLEDevice::startAdvertising(); // agar HP bisa menyambung lagi
  }
};

float readDistanceCm() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);
  unsigned long us = pulseIn(ECHO_PIN, HIGH, 30000UL); // timeout 30 ms (≈5 m)
  if (us == 0) return -1;
  return us * 0.0343f / 2.0f;
}

String buildJson() {
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  float d = readDistanceCm();
  int gas = analogRead(GAS_PIN);

  String json = "{";
  bool first = true;
  if (!isnan(t)) {
    json += "\"suhu\":" + String(t, 1);
    first = false;
  }
  if (!isnan(h)) {
    if (!first) json += ",";
    json += "\"kelembapan\":" + String(h, 1);
    first = false;
  }
  if (d > 0) {
    if (!first) json += ",";
    json += "\"jarak\":" + String(d, 1);
    first = false;
  }
  if (!first) json += ",";
  json += "\"gas\":" + String(gas);
  json += "}";
  return json;
}

void setup() {
  Serial.begin(115200);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  pinMode(GAS_PIN, INPUT);
  dht.begin();

  BLEDevice::init(BLE_NAME);
  BLEServer *server = BLEDevice::createServer();
  server->setCallbacks(new ServerCallbacks());
  BLEService *service = server->createService(BLE_SERVICE);
  txChar = service->createCharacteristic(BLE_TX, BLECharacteristic::PROPERTY_NOTIFY);
  txChar->addDescriptor(new BLE2902());
  BLECharacteristic *rxChar = service->createCharacteristic(BLE_RX, BLECharacteristic::PROPERTY_WRITE);
  rxChar->setValue("ok");
  service->start();

  BLEAdvertising *adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(BLE_SERVICE);
  adv->setScanResponse(true);
  adv->start();
  Serial.println("INDRA-Satelit siap. JSON dikirim tiap 1 detik.");
}

void loop() {
  if (millis() - lastSend >= 1000UL) {
    lastSend = millis();
    String json = buildJson();
    Serial.println(json);
    if (deviceConnected && txChar != nullptr) {
      json += "\n";
      txChar->setValue((uint8_t *)json.c_str(), json.length());
      txChar->notify();
    }
  }
  delay(10);
}
