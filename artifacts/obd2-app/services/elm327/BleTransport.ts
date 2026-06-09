/**
 * BleTransport — wraps react-native-ble-plx for ELM327 communication.
 *
 * Most ELM327 Bluetooth LE adapters implement the Nordic UART Service (NUS):
 *   Service  : 6E400001-B5A3-F393-E0A9-E50E24DCCA9E
 *   Write TX : 6E400002-B5A3-F393-E0A9-E50E24DCCA9E  (adapter ← phone)
 *   Notify RX: 6E400003-B5A3-F393-E0A9-E50E24DCCA9E  (adapter → phone)
 *
 * Some cheaper adapters use 16-bit "FFF0" UUIDs instead. We try NUS first,
 * then fall back to FFF0 if the characteristic is not found.
 *
 * Prerequisites for physical device use:
 *   iOS  — NSBluetoothAlwaysUsageDescription in Info.plist (app.json "ios.infoPlist")
 *   Android ≥12 — BLUETOOTH_SCAN + BLUETOOTH_CONNECT permissions
 *   Android <12 — ACCESS_FINE_LOCATION permission
 *   Expo — requires a custom dev client (EAS Build), NOT Expo Go
 */

import { Platform, PermissionsAndroid } from "react-native";
import type { ITransport, DiscoveredAdapter } from "./types";
import {
  CharCaps,
  describeGatt,
  isKnownObdService,
  selectNotifyChars,
  selectWriteChar,
} from "./bleSelect";

export type BluetoothPermissionResult =
  | { granted: true }
  | { granted: false; message: string };

const OBD_NAME_PATTERNS = [
  /OBD/i, /ELM/i, /OBDLINK/i, /VEEPEAK/i, /BAFX/i,
  /VLINK/i, /SCAN/i, /KIWI/i, /PLX/i, /TONOKI/i,
];

function looksLikeOBDAdapter(name: string | null | undefined): boolean {
  if (!name) return false;
  return OBD_NAME_PATTERNS.some((re) => re.test(name));
}

let _bleManager: any = null;

function getBleManager(): any {
  if (Platform.OS === "web") return null;
  if (_bleManager) return _bleManager;
  try {
    const { BleManager } = require("react-native-ble-plx");
    _bleManager = new BleManager();
  } catch {
    _bleManager = null;
  }
  return _bleManager;
}

export function isBleAvailable(): boolean {
  return Platform.OS !== "web" && getBleManager() !== null;
}

/**
 * Request runtime Bluetooth permissions before scanning.
 *
 * Android 12+ (API 31+): requests BLUETOOTH_SCAN + BLUETOOTH_CONNECT.
 * Android <12           : requests ACCESS_FINE_LOCATION.
 * iOS                   : checks BleManager state; the OS prompts automatically
 *                         on first use, but "Unauthorized" / "PoweredOff" are
 *                         surfaced so the UI can tell the user what to do.
 * Web                   : always returns granted (no BLE available anyway).
 */
export async function requestBluetoothPermissions(): Promise<BluetoothPermissionResult> {
  if (Platform.OS === "web") return { granted: true };

  if (Platform.OS === "android") {
    const apiLevel = typeof Platform.Version === "number" ? Platform.Version : parseInt(Platform.Version, 10);

    if (apiLevel >= 31) {
      const results = await PermissionsAndroid.requestMultiple([
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
      ]);
      const allGranted = Object.values(results).every(
        (r) => r === PermissionsAndroid.RESULTS.GRANTED
      );
      if (allGranted) return { granted: true };
      return {
        granted: false,
        message:
          "Bluetooth access was denied. Open Settings → Apps → [this app] → Permissions and enable Nearby Devices.",
      };
    } else {
      const result = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION
      );
      if (result === PermissionsAndroid.RESULTS.GRANTED) return { granted: true };
      return {
        granted: false,
        message:
          "Location access is required for Bluetooth scanning on Android. Open Settings → Apps → [this app] → Permissions and enable Location.",
      };
    }
  }

  if (Platform.OS === "ios") {
    const manager = getBleManager();
    if (!manager) return { granted: true };
    return new Promise((resolve) => {
      const sub = manager.onStateChange((state: string) => {
        sub.remove();
        if (state === "PoweredOn") {
          resolve({ granted: true });
        } else if (state === "Unauthorized") {
          resolve({
            granted: false,
            message:
              "Bluetooth access is not allowed. Go to Settings → Privacy & Security → Bluetooth and enable access for this app.",
          });
        } else if (state === "PoweredOff") {
          resolve({
            granted: false,
            message: "Bluetooth is turned off. Enable Bluetooth in Control Center or Settings to scan for adapters.",
          });
        } else {
          resolve({ granted: true });
        }
      }, true);
    });
  }

  return { granted: true };
}

/**
 * Scan for nearby BLE OBD2 adapters for `durationMs` milliseconds.
 * Returns a deduplicated list of discovered adapters sorted by RSSI (strongest first).
 */
export async function scanBleAdapters(durationMs = 5000): Promise<DiscoveredAdapter[]> {
  const manager = getBleManager();
  if (!manager) return [];

  return new Promise((resolve) => {
    const found = new Map<string, DiscoveredAdapter>();

    // Scan with no service filter so we also catch adapters that don't advertise
    // their GATT service UUID. Include a device if it either advertises a known
    // OBD service or has an OBD-like name; this keeps non-OBD devices out while
    // being far more permissive than a fixed service-UUID filter.
    manager.startDeviceScan(
      null,
      { allowDuplicates: false },
      (error: any, device: any) => {
        if (error) return;
        if (!device) return;

        const advertised: string[] = device.serviceUUIDs ?? [];
        const matchesService = advertised.some((u) => isKnownObdService(u));
        const matchesName =
          looksLikeOBDAdapter(device.name) || looksLikeOBDAdapter(device.localName);
        if (!matchesService && !matchesName) return;

        const name = device.name || device.localName || `OBD2 (${device.id.slice(-5)})`;
        found.set(device.id, {
          id: device.id,
          name,
          type: "ble",
          rssi: device.rssi ?? undefined,
          serviceUUIDs: device.serviceUUIDs ?? undefined,
        });
      }
    );

    setTimeout(() => {
      manager.stopDeviceScan();
      const list = Array.from(found.values()).sort(
        (a, b) => (b.rssi ?? -100) - (a.rssi ?? -100)
      );
      resolve(list);
    }, durationMs);
  });
}

class BleTransportImpl implements ITransport {
  private dataCallback: ((chunk: string) => void) | null = null;
  private subscriptions: any[] = [];
  /**
   * Active write mode. Seeded from the characteristic's advertised capability,
   * but switchable at runtime so the adaptive ATZ handshake can fall back to the
   * other mode when a clone ignores the one we guessed.
   */
  private useWithoutResponse: boolean;

  constructor(
    private readonly device: any,
    private readonly writeChar: CharCaps,
    private readonly notifyChars: CharCaps[],
    readonly diagnostics: string
  ) {
    this.useWithoutResponse = writeChar.writeWithoutResponse;
  }

  getWriteWithoutResponse(): boolean {
    return this.useWithoutResponse;
  }

  setWriteWithoutResponse(useWithoutResponse: boolean): void {
    this.useWithoutResponse = useWithoutResponse;
  }

  private async writeRaw(data: string): Promise<void> {
    const encoded = btoa(data);
    // Many ELM327 clones only accept "write without response" — use the active
    // mode, which the adaptive handshake may have switched at runtime.
    if (this.useWithoutResponse) {
      await this.device.writeCharacteristicWithoutResponseForService(
        this.writeChar.serviceUUID,
        this.writeChar.uuid,
        encoded
      );
    } else {
      await this.device.writeCharacteristicWithResponseForService(
        this.writeChar.serviceUUID,
        this.writeChar.uuid,
        encoded
      );
    }
  }

  async send(data: string): Promise<void> {
    await this.writeRaw(data);
  }

  /** Write a lone carriage return (no waiter) to wake/flush the adapter. */
  async flush(): Promise<void> {
    await this.writeRaw("\r");
  }

  onData(callback: (chunk: string) => void): void {
    this.clearSubscriptions();
    this.dataCallback = callback;
    // Subscribe to every notify/indicate characteristic — some adapters answer
    // on a characteristic other than the expected RX one.
    for (const n of this.notifyChars) {
      const sub = this.device.monitorCharacteristicForService(
        n.serviceUUID,
        n.uuid,
        (error: any, characteristic: any) => {
          if (error || !characteristic?.value) return;
          const decoded = atob(characteristic.value);
          this.dataCallback?.(decoded);
        }
      );
      this.subscriptions.push(sub);
    }
  }

  private clearSubscriptions(): void {
    for (const sub of this.subscriptions) {
      try {
        sub?.remove?.();
      } catch {}
    }
    this.subscriptions = [];
  }

  disconnect(): void {
    this.clearSubscriptions();
    this.dataCallback = null;
    try {
      this.device.cancelConnection();
    } catch {}
  }
}

/**
 * Build a BLE transport over an already-connected device and its chosen
 * characteristics. Exposed as a thin, dependency-free seam so the subscription /
 * failed-write / teardown paths can be unit-tested with a mocked
 * react-native-ble-plx device (the native `connectBleAdapter` path needs a
 * custom dev client and cannot run off-device).
 */
export function createBleTransport(
  device: any,
  writeChar: CharCaps,
  notifyChars: CharCaps[],
  diagnostics = ""
): ITransport {
  return new BleTransportImpl(device, writeChar, notifyChars, diagnostics);
}

/**
 * Connect to a BLE OBD2 adapter by device ID.
 *
 * Discovers every characteristic on the device and picks the write/notify
 * characteristics by capability (rather than a fixed UUID table) so the widest
 * range of ELM327 clones work. Throws with a GATT summary if no usable
 * characteristics are found.
 */
export async function connectBleAdapter(deviceId: string): Promise<ITransport> {
  const manager = getBleManager();
  if (!manager) {
    throw new Error("Bluetooth is not available on this platform.");
  }

  const device = await manager.connectToDevice(deviceId, { timeout: 10000 });
  await device.discoverAllServicesAndCharacteristics();

  const services = await device.services();
  const caps: CharCaps[] = [];
  for (const svc of services) {
    let chars: any[] = [];
    try {
      chars = await svc.characteristics();
    } catch {
      continue;
    }
    for (const c of chars) {
      caps.push({
        uuid: c.uuid,
        serviceUUID: c.serviceUUID ?? svc.uuid,
        write: !!c.isWritableWithResponse,
        writeWithoutResponse: !!c.isWritableWithoutResponse,
        notify: !!c.isNotifiable,
        indicate: !!c.isIndicatable,
      });
    }
  }

  const writeChar = selectWriteChar(caps);
  const notifyChars = selectNotifyChars(caps, writeChar?.serviceUUID);
  const diagnostics = describeGatt(caps);

  if (!writeChar || notifyChars.length === 0) {
    try {
      await device.cancelConnection();
    } catch {}
    throw new Error(
      "No usable ELM327 characteristics found on this adapter.\n" + diagnostics
    );
  }

  return new BleTransportImpl(device, writeChar, notifyChars, diagnostics);
}
