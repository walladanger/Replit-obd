import { Platform } from "react-native";

// ─── BLE service / characteristic UUID sets used by ELM327 BLE clones ────────
// Tried in order until one succeeds
const BLE_PROFILES = [
  {
    // Most common: Veepeak OBDCheck BLE, BAFX, KONNWEI KW902, etc.
    serviceUUID: "0000fff0-0000-1000-8000-00805f9b34fb",
    txUUID: "0000fff2-0000-1000-8000-00805f9b34fb",
    rxUUID: "0000fff1-0000-1000-8000-00805f9b34fb",
  },
  {
    // Some clones (single read/write characteristic)
    serviceUUID: "0000ffe0-0000-1000-8000-00805f9b34fb",
    txUUID: "0000ffe1-0000-1000-8000-00805f9b34fb",
    rxUUID: "0000ffe1-0000-1000-8000-00805f9b34fb",
  },
  {
    // OBDLink MX+ / some Carista adapters
    serviceUUID: "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
    txUUID: "be15bee0-6186-407e-8381-0bd89c4d8df4",
    rxUUID: "be15bee0-6186-407e-8381-0bd89c4d8df4",
  },
] as const;

export const isWebBluetoothSupported: boolean =
  Platform.OS === "web" &&
  typeof navigator !== "undefined" &&
  "bluetooth" in navigator;

// ─── Transport interface ──────────────────────────────────────────────────────

export interface OBDTransport {
  readonly deviceName: string;
  sendCommand(cmd: string, timeoutMs?: number): Promise<string>;
  close(): void;
}

// ─── BLE Transport implementation ────────────────────────────────────────────

class BLETransport implements OBDTransport {
  readonly deviceName: string;
  private device: BluetoothDevice;
  private txChar: BluetoothRemoteGATTCharacteristic;
  private rxChar: BluetoothRemoteGATTCharacteristic;
  private buffer = "";
  // Queue of pending resolvers waiting for ELM prompt '>'
  private waiters: Array<(response: string) => void> = [];

  constructor(
    device: BluetoothDevice,
    txChar: BluetoothRemoteGATTCharacteristic,
    rxChar: BluetoothRemoteGATTCharacteristic
  ) {
    this.device = device;
    this.deviceName = device.name ?? "BLE OBD Adapter";
    this.txChar = txChar;
    this.rxChar = rxChar;

    this.rxChar.addEventListener(
      "characteristicvaluechanged",
      this.handleData as EventListener
    );
  }

  private handleData = (event: Event) => {
    const target = event.target as BluetoothRemoteGATTCharacteristic;
    const chunk = new TextDecoder("latin1").decode(target.value!);
    this.buffer += chunk;

    // ELM327 ends every response with '>'
    if (this.buffer.includes(">")) {
      const response = this.buffer;
      this.buffer = "";
      const resolve = this.waiters.shift();
      if (resolve) resolve(response);
    }
  };

  async sendCommand(cmd: string, timeoutMs = 4000): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        const i = this.waiters.indexOf(resolve);
        if (i > -1) this.waiters.splice(i, 1);
        reject(new Error(`ELM timeout: ${cmd}`));
      }, timeoutMs);

      this.waiters.push((response) => {
        clearTimeout(timer);
        resolve(response);
      });

      const bytes = new TextEncoder().encode(cmd + "\r");
      this.txChar.writeValue(bytes).catch((err) => {
        clearTimeout(timer);
        const i = this.waiters.indexOf(resolve);
        if (i > -1) this.waiters.splice(i, 1);
        reject(err);
      });
    });
  }

  close() {
    try {
      this.rxChar.stopNotifications();
    } catch {}
    try {
      this.device.gatt?.disconnect();
    } catch {}
  }
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Open the browser BLE device picker, connect to the chosen adapter,
 * and return a transport that can send/receive ELM327 AT commands.
 *
 * Throws if:
 * - Web Bluetooth is not supported
 * - User cancels the picker
 * - No known ELM327 GATT profile is found on the device
 */
export async function connectViaBluetooth(): Promise<OBDTransport> {
  if (!isWebBluetoothSupported) {
    throw new Error(
      "Web Bluetooth is not supported in this browser. " +
        "Use Chrome on Android or desktop."
    );
  }

  const bt = (navigator as any).bluetooth as Bluetooth;

  const device: BluetoothDevice = await bt.requestDevice({
    // Accept any BLE device that advertises one of the known service UUIDs
    filters: BLE_PROFILES.map((p) => ({ services: [p.serviceUUID] })),
    optionalServices: BLE_PROFILES.map((p) => p.serviceUUID),
  });

  if (!device.gatt) {
    throw new Error("Device does not support GATT (not a BLE device?)");
  }

  const server = await device.gatt.connect();

  let txChar: BluetoothRemoteGATTCharacteristic | null = null;
  let rxChar: BluetoothRemoteGATTCharacteristic | null = null;

  for (const profile of BLE_PROFILES) {
    try {
      const svc = await server.getPrimaryService(profile.serviceUUID);
      txChar = await svc.getCharacteristic(profile.txUUID);
      rxChar =
        profile.txUUID === profile.rxUUID
          ? txChar
          : await svc.getCharacteristic(profile.rxUUID);
      break;
    } catch {
      // Try next profile
    }
  }

  if (!txChar || !rxChar) {
    device.gatt.disconnect();
    throw new Error(
      "Could not find ELM327 GATT characteristics on this device.\n" +
        "Make sure it is an ELM327-compatible OBD2 BLE adapter."
    );
  }

  // Subscribe to notifications before returning
  await rxChar.startNotifications();

  return new BLETransport(device, txChar, rxChar);
}
