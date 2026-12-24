export interface CapStatus {
  id: string;
  name: string;
  status: 'siap' | 'perlu izin' | 'tidak tersedia';
  note: string;
}

type AnyWin = Window & { Magnetometer?: unknown; DeviceMotionEvent?: { requestPermission?: () => Promise<string> } };

function w(): AnyWin | null {
  return typeof window !== 'undefined' ? (window as AnyWin) : null;
}

export function getCapabilities(): CapStatus[] {
  const win = w();
  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { bluetooth?: unknown; serial?: unknown }) : null;
  const out: CapStatus[] = [];

  const dme = win?.DeviceMotionEvent;
  if (typeof dme === 'undefined') {
    out.push({ id: 'motion', name: 'Gerak / accelerometer', status: 'tidak tersedia', note: 'DeviceMotion tidak ada di browser ini.' });
  } else if (typeof dme.requestPermission === 'function') {
    out.push({ id: 'motion', name: 'Gerak / accelerometer', status: 'perlu izin', note: 'iOS: tekan tombol izin gerak (wajib dipicu sentuhan).' });
  } else {
    out.push({ id: 'motion', name: 'Gerak / accelerometer', status: 'siap', note: 'Sensor gerak tersedia. Di Android biasanya langsung aktif.' });
  }

  const gum = nav?.mediaDevices?.getUserMedia;
  out.push({ id: 'mic', name: 'Mikrofon', status: gum ? 'perlu izin' : 'tidak tersedia', note: gum ? 'Dipakai Telinga, Gema, Sidik Jari Benda, Lab Saku.' : 'getUserMedia tidak ada.' });
  out.push({ id: 'camera', name: 'Kamera', status: gum ? 'perlu izin' : 'tidak tersedia', note: gum ? 'Dipakai Mata, Cahaya, Nadi.' : 'getUserMedia tidak ada.' });
  out.push({ id: 'magnetometer', name: 'Magnetometer', status: win && 'Magnetometer' in win ? 'siap' : 'tidak tersedia', note: win && 'Magnetometer' in win ? 'Generic Sensor API tersedia.' : 'Browser tidak menyediakan Magnetometer (umumnya hanya Chrome Android).' });
  out.push({ id: 'bluetooth', name: 'Bluetooth LE (Satelit)', status: nav && 'bluetooth' in nav ? 'siap' : 'tidak tersedia', note: nav && 'bluetooth' in nav ? 'Web Bluetooth tersedia.' : 'iOS Safari tidak mendukung Web Bluetooth. Pakai Chrome/Edge di Android/desktop.' });
  out.push({ id: 'serial', name: 'Serial (Satelit)', status: nav && 'serial' in nav ? 'siap' : 'tidak tersedia', note: nav && 'serial' in nav ? 'Web Serial tersedia.' : 'iOS Safari dan Firefox tidak mendukung Web Serial. Pakai Chrome/Edge di desktop/Android.' });

  return out;
}

/** iOS 13+ mewajibkan permintaan izin gerak dari sentuhan pengguna. */
export async function requestMotionPermission(): Promise<boolean> {
  const dme = w()?.DeviceMotionEvent;
  if (typeof dme === 'undefined') return false;
  if (typeof dme.requestPermission === 'function') {
    try {
      return (await dme.requestPermission()) === 'granted';
    } catch {
      return false;
    }
  }
  return true;
}

export function isSecure(): boolean {
  return typeof window !== 'undefined' ? window.isSecureContext === true : false;
}
