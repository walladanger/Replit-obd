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

export type BluetoothPermissionResult =
  | { granted: true }
  | { granted: false; message: string };

const NUS_SERVICE  = "6E400001-B5A3-F393-E0A9-E50E24DCCA9E";
const NUS_WRITE    = "6E400002-B5A3-F393-E0A9-E50E24DCCA9E";
const NUS_NOTIFY   = "6E400003-B5A3-F393-E0A9-E50E24DCCA9E";
const FFF0_SERVICE = "0000FFF0-0000-1000-8000-00805F9B34FB";
const FFF2_WRITE   = "0000FFF2-0000-1000-8000-00805F9B34FB";
const FFF1_NOTIFY  = "0000FFF1-0000-1000-8000-00805F9B34FB";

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

    manager.startDeviceScan(
      [NUS_SERVICE, FFF0_SERVICE],
      { allowDuplicates: false },
      (error: any, device: any) => {
        if (error) return;
        if (!device) return;
        if (!looksLikeOBDAdapter(device.name) &&
            !looksLikeOBDAdapter(device.localName)) return;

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
  private subscription: any = null;

  constructor(
    private readonly device: any,
    private readonly serviceUUID: string,
    private readonly writeUUID: string,
    private readonly notifyUUID: string
  ) {}

  async send(data: string): Promise<void> {
    const encoded = btoa(data);
    await this.device.writeCharacteristicWithResponseForService(
      this.serviceUUID,
      this.writeUUID,
      encoded
    );
  }

  onData(callback: (chunk: string) => void): void {
    if (this.subscription) {
      this.subscription.remove?.();
    }
    this.dataCallback = callback;
    this.subscription = this.device.monitorCharacteristicForService(
      this.serviceUUID,
      this.notifyUUID,
      (error: any, characteristic: any) => {
        if (error || !characteristic?.value) return;
        const decoded = atob(characteristic.value);
        this.dataCallback?.(decoded);
      }
    );
  }

  disconnect(): void {
    this.subscription?.remove?.();
    this.subscription = null;
    this.dataCallback = null;
    try {
      this.device.cancelConnection();
    } catch {}
  }
}

/**
 * Connect to a BLE OBD2 adapter by device ID.
 * Tries NUS service first, then falls back to FFF0 service.
 * Returns an ITransport ready for ELM327 communication.
 */
export async function connectBleAdapter(deviceId: string): Promise<ITransport> {
  const manager = getBleManager();
  if (!manager) {
    throw new Error("Bluetooth is not available on this platform.");
  }

  const device = await manager.connectToDevice(deviceId, { timeout: 10000 });
  await device.discoverAllServicesAndCharacteristics();

  const services = await device.services();
  const serviceUUIDs = services.map((s: any) => (s.uuid as string).toUpperCase());

  let serviceUUID: string;
  let writeUUID: string;
  let notifyUUID: string;

  if (serviceUUIDs.includes(NUS_SERVICE.toUpperCase())) {
    serviceUUID = NUS_SERVICE;
    writeUUID   = NUS_WRITE;
    notifyUUID  = NUS_NOTIFY;
  } else if (serviceUUIDs.includes(FFF0_SERVICE.toUpperCase())) {
    serviceUUID = FFF0_SERVICE;
    writeUUID   = FFF2_WRITE;
    notifyUUID  = FFF1_NOTIFY;
  } else {
    throw new Error(
      "No recognised ELM327 UART service found on this device. " +
      `Available services: ${serviceUUIDs.join(", ")}`
    );
  }

  return new BleTransportImpl(device, serviceUUID, writeUUID, notifyUUID);
}
