import { measurable, unavailable, metaOf, type Measurement, type ModuleMeta } from '../core/types';
import type { SensorModule } from '../core/plugin';

export const BLE_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
export const BLE_TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';
export const BLE_NAME_PREFIX = 'INDRA';

export interface SatelitPacket {
  suhu?: number;
  kelembapan?: number;
  jarak?: number;
  gas?: number;
}

/** Satu baris JSON dari ESP32. Mengembalikan null bila bukan JSON valid tanpa satu pun field dikenal. */
export function parseSatelitLine(line: string): SatelitPacket | null {
  if (!line || line.length > 512) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const p: SatelitPacket = {};
  let n = 0;
  for (const key of ['suhu', 'kelembapan', 'jarak', 'gas'] as const) {
    const v = o[key];
    if (typeof v === 'number' && Number.isFinite(v)) {
      p[key] = v;
      n++;
    }
  }
  return n > 0 ? p : null;
}

export function packetToMeasurements(p: SatelitPacket): { key: string; label: string; m: Measurement }[] {
  const out: { key: string; label: string; m: Measurement }[] = [];
  if (p.suhu !== undefined) {
    out.push({ key: 'suhu', label: 'Suhu', m: measurable(p.suhu, '°C', 0.5, 80, 'DHT22 pada ESP32 Satelit (JSON via Bluetooth LE/Serial); ketidakpastian khas datasheet ±0,5 °C; bukan sensor terkalibrasi laboratorium.') });
  }
  if (p.kelembapan !== undefined) {
    out.push({ key: 'kelembapan', label: 'Kelembapan', m: measurable(p.kelembapan, '%RH', 3, 75, 'DHT22 pada ESP32 Satelit; ketidakpastian khas datasheet ±3 %RH.') });
  }
  if (p.jarak !== undefined) {
    out.push({ key: 'jarak', label: 'Jarak (HC-SR04)', m: measurable(p.jarak, 'cm', 0.5, 70, 'HC-SR04 pada ESP32 Satelit; ketidakpastian ±0,5 cm; pantulan miring atau permukaan lunak dapat menyesatkan.') });
  }
  if (p.gas !== undefined) {
    out.push({ key: 'gas', label: 'Gas (MQ-2)', m: measurable(p.gas, 'ADC 12-bit', 2, 55, 'Nilai ADC mentah MQ-2 (0–4095) dari ESP32; BELUM dikalibrasi ke ppm — hanya untuk membandingkan naik/turun. BUKAN ALAT KESELAMATAN.') });
  }
  return out;
}

type SerialLike = {
  requestPort(): Promise<{
    open(o: { baudRate: number }): Promise<void>;
    close(): Promise<void>;
    readable: ReadableStream<Uint8Array>;
  }>;
};

type BluetoothLike = {
  requestDevice(o: unknown): Promise<{ gatt?: { connect(): Promise<{ getPrimaryService(u: string): Promise<{ getCharacteristic(u: string): Promise<{ startNotifications(): Promise<void>; addEventListener(t: string, fn: (e: Event) => void): void }> }> }>; disconnect(): void } }>;
};

export class SatelitModule implements SensorModule {
  readonly meta: ModuleMeta = metaOf('satelit');
  onPacket?: (p: SatelitPacket) => void;
  onError?: (e: Error) => void;
  last: { at: number; packet: SatelitPacket } | null = null;
  connected = false;
  private port: { close(): Promise<void>; readable: ReadableStream<Uint8Array> } | null = null;
  private reader: ReadableStreamDefaultReader<string> | null = null;
  private device: { gatt?: { disconnect(): void } } | null = null;
  private manualClose = false;

  isSupported(): boolean {
    const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { serial?: unknown; bluetooth?: unknown }) : null;
    return !!nav && ('serial' in nav || 'bluetooth' in nav);
  }

  supportsSerial(): boolean {
    return typeof navigator !== 'undefined' && 'serial' in navigator;
  }

  supportsBluetooth(): boolean {
    return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
  }

  async calibrate(): Promise<void> {
    // Sensor satelit memakai ketidakpastian khas datasheet; tidak ada kalibrasi di sisi HP.
  }

  /** Diperlukan oleh antarmuka plugin; panggil connectSerial() atau connectBluetooth(). */
  async start(): Promise<void> {
    if (this.supportsBluetooth()) await this.connectBluetooth();
    else if (this.supportsSerial()) await this.connectSerial();
    else throw new Error('Web Bluetooth dan Web Serial tidak tersedia di browser ini');
  }

  async connectSerial(): Promise<void> {
    const serial = typeof navigator !== 'undefined' ? (navigator as Navigator & { serial?: SerialLike }).serial : undefined;
    if (!serial) throw new Error('Web Serial tidak tersedia di browser ini (iOS Safari tidak mendukung)');
    this.manualClose = false;
    const port = await serial.requestPort();
    await port.open({ baudRate: 115200 });
    this.port = port;
    this.connected = true;
    const reader = port.readable.pipeThrough(new TextDecoderStream()).getReader();
    this.reader = reader;
    void this.serialLoop(port, reader);
  }

  private async serialLoop(port: { close(): Promise<void> }, reader: ReadableStreamDefaultReader<string>): Promise<void> {
    let buf = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        let idx: number;
        while ((idx = buf.indexOf('\n')) >= 0) {
          this.handleLine(buf.slice(0, idx).trim());
          buf = buf.slice(idx + 1);
        }
        if (buf.length > 4096) buf = '';
      }
    } catch (e) {
      if (!this.manualClose) this.onError?.(e as Error);
    } finally {
      this.connected = false;
      if (!this.manualClose) this.onError?.(new Error('Koneksi serial terputus'));
      try {
        await port.close();
      } catch {
        // port sudah tertutup
      }
      this.port = null;
      this.reader = null;
    }
  }

  async connectBluetooth(): Promise<void> {
    const bt = typeof navigator !== 'undefined' ? (navigator as Navigator & { bluetooth?: BluetoothLike }).bluetooth : undefined;
    if (!bt) throw new Error('Web Bluetooth tidak tersedia di browser ini (iOS Safari tidak mendukung)');
    this.manualClose = false;
    const device = await bt.requestDevice({ filters: [{ namePrefix: BLE_NAME_PREFIX }], optionalServices: [BLE_SERVICE] });
    if (!device.gatt) throw new Error('Perangkat tidak menyediakan GATT');
    const server = await device.gatt.connect();
    const service = await server.getPrimaryService(BLE_SERVICE);
    const ch = await service.getCharacteristic(BLE_TX);
    await ch.startNotifications();
    let buf = '';
    ch.addEventListener('characteristicvaluechanged', (ev: Event) => {
      const target = ev.target as { value?: DataView };
      const dv = target.value;
      if (!dv) return;
      let s = '';
      for (let i = 0; i < dv.byteLength; i++) s += String.fromCharCode(dv.getUint8(i));
      buf += s;
      let idx: number;
      while ((idx = buf.indexOf('\n')) >= 0) {
        this.handleLine(buf.slice(0, idx).trim());
        buf = buf.slice(idx + 1);
      }
      if (buf.length > 4096) buf = '';
    });
    this.device = device;
    this.connected = true;
  }

  private handleLine(line: string): void {
    const packet = parseSatelitLine(line);
    if (!packet) return;
    this.last = { at: Date.now(), packet };
    this.onPacket?.(packet);
  }

  async stop(): Promise<void> {
    this.manualClose = true;
    this.connected = false;
    try {
      if (this.reader) await this.reader.cancel();
    } catch {
      // reader sudah selesai
    }
    this.reader = null;
    if (this.port) {
      try {
        await this.port.close();
      } catch {
        // port sudah tertutup
      }
      this.port = null;
    }
    if (this.device?.gatt) {
      try {
        this.device.gatt.disconnect();
      } catch {
        // sudah terputus
      }
      this.device = null;
    }
  }

  async read(): Promise<Measurement[]> {
    if (!this.last) {
      return [unavailable(this.connected ? 'Terhubung, menunggu data JSON dari ESP32' : 'Belum terhubung ke ESP32 Satelit')];
    }
    return packetToMeasurements(this.last.packet).map((x) => x.m);
  }
}
