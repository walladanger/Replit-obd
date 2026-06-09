import { Platform, PermissionsAndroid } from "react-native";
import type { ITransport } from "@/services/elm327/types";

/**
 * Covers the native BLE discovery/connection helpers in BleTransport.ts that the
 * teardown-focused ble-transport.test.ts deliberately leaves out:
 *
 *   - scanBleAdapters       — name/service filtering, dedup, RSSI sort, scan-stop
 *   - connectBleAdapter     — characteristic discovery → write/notify selection,
 *                             and the "no usable characteristics" failure path
 *                             that must cancelConnection() (no leaked connection)
 *   - requestBluetoothPermissions — Android 12+/<12 and iOS state branches
 *
 * react-native-ble-plx is replaced with a single controllable BleManager mock;
 * Platform.OS / Platform.Version and PermissionsAndroid are driven per test.
 */

const mockManager = {
  startDeviceScan: jest.fn(),
  stopDeviceScan: jest.fn(),
  connectToDevice: jest.fn(),
  onStateChange: jest.fn(),
};

jest.mock("react-native-ble-plx", () => ({
  BleManager: jest.fn(() => mockManager),
}));

import {
  scanBleAdapters,
  connectBleAdapter,
  requestBluetoothPermissions,
} from "@/services/elm327/BleTransport";

const NUS_SVC = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
const TX_UUID = "6e400002-b5a3-f393-e0a9-e50e24dcca9e";
const RX_UUID = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";
const FFF0_SVC = "0000fff0-0000-1000-8000-00805f9b34fb";

function setPlatform(os: string, version?: number | string): void {
  Object.defineProperty(Platform, "OS", { value: os, configurable: true });
  if (version !== undefined) {
    Object.defineProperty(Platform, "Version", { value: version, configurable: true });
  }
}

beforeAll(() => {
  const g = global as unknown as { btoa?: (s: string) => string };
  if (typeof g.btoa !== "function") {
    g.btoa = (s: string) => Buffer.from(s, "binary").toString("base64");
  }
});

afterEach(() => {
  jest.clearAllMocks();
  jest.useRealTimers();
});

// ---------------------------------------------------------------------------
// scanBleAdapters
// ---------------------------------------------------------------------------

describe("scanBleAdapters", () => {
  type ScanCb = (error: unknown, device: unknown | null) => void;

  const runScan = async (
    emit: (cb: ScanCb) => void,
    durationMs = 5000
  ) => {
    jest.useFakeTimers();
    setPlatform("android");
    let captured: ScanCb | undefined;
    mockManager.startDeviceScan.mockImplementation(
      (_uuids: unknown, _opts: unknown, cb: ScanCb) => {
        captured = cb;
      }
    );
    const promise = scanBleAdapters(durationMs);
    expect(captured).toBeDefined();
    emit(captured!);
    jest.advanceTimersByTime(durationMs);
    return promise;
  };

  it("keeps OBD-like devices (by name or known service) and drops everything else", async () => {
    const result = await runScan((cb) => {
      cb(null, { id: "AA:1", name: "OBDII Adapter", rssi: -60 });
      cb(null, { id: "AA:2", name: null, localName: "VEEPEAK", rssi: -55 });
      cb(null, { id: "AA:3", name: "Generic", serviceUUIDs: [FFF0_SVC], rssi: -50 });
      cb(null, { id: "AA:4", name: "MyHeadphones", serviceUUIDs: ["0000180f-0000-1000-8000-00805f9b34fb"], rssi: -40 });
      cb(null, { id: "AA:5", name: "Laptop" });
    });

    const ids = result.map((a) => a.id);
    expect(ids).toEqual(expect.arrayContaining(["AA:1", "AA:2", "AA:3"]));
    expect(ids).not.toContain("AA:4");
    expect(ids).not.toContain("AA:5");
    expect(result).toHaveLength(3);
  });

  it("deduplicates devices that report the same id", async () => {
    const result = await runScan((cb) => {
      cb(null, { id: "DUP", name: "OBD2 Pro", rssi: -70 });
      cb(null, { id: "DUP", name: "OBD2 Pro", rssi: -65 });
    });
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("DUP");
  });

  it("sorts results by RSSI strongest-first, with unknown RSSI last", async () => {
    const result = await runScan((cb) => {
      cb(null, { id: "weak", name: "OBD weak", rssi: -80 });
      cb(null, { id: "strong", name: "OBD strong", rssi: -35 });
      cb(null, { id: "none", name: "OBD none" });
    });
    expect(result.map((a) => a.id)).toEqual(["strong", "weak", "none"]);
  });

  it("ignores scan errors and null device callbacks", async () => {
    const result = await runScan((cb) => {
      cb(new Error("scan failed"), null);
      cb(null, null);
      cb(null, { id: "ok", name: "ELM327", rssi: -50 });
    });
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("ok");
  });

  it("synthesizes a name from the id tail when the device advertises none", async () => {
    const result = await runScan((cb) => {
      cb(null, { id: "11:22:33:44:AB:CD", name: null, localName: null, serviceUUIDs: [NUS_SVC], rssi: -50 });
    });
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe("OBD2 (AB:CD)");
  });

  it("stops the device scan when the scan window ends", async () => {
    await runScan((cb) => {
      cb(null, { id: "x", name: "OBD", rssi: -50 });
    });
    expect(mockManager.stopDeviceScan).toHaveBeenCalledTimes(1);
  });

  it("returns an empty list when Bluetooth is unavailable (web)", async () => {
    setPlatform("web");
    await expect(scanBleAdapters(5000)).resolves.toEqual([]);
    expect(mockManager.startDeviceScan).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// connectBleAdapter
// ---------------------------------------------------------------------------

describe("connectBleAdapter", () => {
  const makeChar = (
    uuid: string,
    serviceUUID: string,
    caps: Partial<{
      write: boolean;
      writeWithoutResponse: boolean;
      notify: boolean;
      indicate: boolean;
    }>
  ) => ({
    uuid,
    serviceUUID,
    isWritableWithResponse: !!caps.write,
    isWritableWithoutResponse: !!caps.writeWithoutResponse,
    isNotifiable: !!caps.notify,
    isIndicatable: !!caps.indicate,
  });

  const makeService = (uuid: string, chars: unknown[] | Error) => ({
    uuid,
    characteristics: jest.fn(async () => {
      if (chars instanceof Error) throw chars;
      return chars;
    }),
  });

  const makeDevice = (services: unknown[]) => ({
    id: "device-1",
    discoverAllServicesAndCharacteristics: jest.fn(async () => {}),
    services: jest.fn(async () => services),
    cancelConnection: jest.fn(async () => {}),
    writeCharacteristicWithoutResponseForService: jest.fn(async () => {}),
    writeCharacteristicWithResponseForService: jest.fn(async () => {}),
    monitorCharacteristicForService: jest.fn(() => ({ remove: jest.fn() })),
  });

  it("discovers characteristics, selects write/notify, and wires the transport", async () => {
    setPlatform("android");
    const device = makeDevice([
      makeService(NUS_SVC, [
        makeChar(TX_UUID, NUS_SVC, { writeWithoutResponse: true }),
        makeChar(RX_UUID, NUS_SVC, { notify: true }),
      ]),
    ]);
    mockManager.connectToDevice.mockResolvedValue(device);

    const transport: ITransport = await connectBleAdapter("device-1");

    expect(mockManager.connectToDevice).toHaveBeenCalledWith("device-1", { timeout: 10000 });
    expect(device.discoverAllServicesAndCharacteristics).toHaveBeenCalledTimes(1);

    // The selected write characteristic (TX, write-without-response) is used.
    await transport.send("ATZ");
    expect(device.writeCharacteristicWithoutResponseForService).toHaveBeenCalledWith(
      NUS_SVC,
      TX_UUID,
      expect.any(String)
    );

    // The selected notify characteristic (RX) is subscribed.
    transport.onData(() => {});
    expect(device.monitorCharacteristicForService).toHaveBeenCalledWith(
      NUS_SVC,
      RX_UUID,
      expect.any(Function)
    );
  });

  it("skips a service whose characteristics() throws and still connects via a good one", async () => {
    setPlatform("android");
    const device = makeDevice([
      makeService("0000bad0-0000-1000-8000-00805f9b34fb", new Error("GATT read failed")),
      makeService(NUS_SVC, [
        makeChar(TX_UUID, NUS_SVC, { writeWithoutResponse: true }),
        makeChar(RX_UUID, NUS_SVC, { notify: true }),
      ]),
    ]);
    mockManager.connectToDevice.mockResolvedValue(device);

    const transport = await connectBleAdapter("device-1");
    expect(transport).toBeDefined();
    expect(device.cancelConnection).not.toHaveBeenCalled();
  });

  it("throws and cancels the connection when no usable characteristics exist", async () => {
    setPlatform("android");
    const device = makeDevice([
      makeService(NUS_SVC, [makeChar(RX_UUID, NUS_SVC, { notify: true })]),
    ]);
    mockManager.connectToDevice.mockResolvedValue(device);

    await expect(connectBleAdapter("device-1")).rejects.toThrow(
      "No usable ELM327 characteristics found"
    );
    expect(device.cancelConnection).toHaveBeenCalledTimes(1);
  });

  it("throws and cancels when a write char exists but nothing notifies", async () => {
    setPlatform("android");
    const device = makeDevice([
      makeService(NUS_SVC, [makeChar(TX_UUID, NUS_SVC, { writeWithoutResponse: true })]),
    ]);
    mockManager.connectToDevice.mockResolvedValue(device);

    await expect(connectBleAdapter("device-1")).rejects.toThrow(
      "No usable ELM327 characteristics found"
    );
    expect(device.cancelConnection).toHaveBeenCalledTimes(1);
  });

  it("throws when Bluetooth is unavailable (web)", async () => {
    setPlatform("web");
    await expect(connectBleAdapter("device-1")).rejects.toThrow(
      "Bluetooth is not available"
    );
    expect(mockManager.connectToDevice).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// requestBluetoothPermissions
// ---------------------------------------------------------------------------

describe("requestBluetoothPermissions", () => {
  beforeEach(() => {
    Object.defineProperty(PermissionsAndroid, "PERMISSIONS", {
      value: {
        BLUETOOTH_SCAN: "android.permission.BLUETOOTH_SCAN",
        BLUETOOTH_CONNECT: "android.permission.BLUETOOTH_CONNECT",
        ACCESS_FINE_LOCATION: "android.permission.ACCESS_FINE_LOCATION",
      },
      configurable: true,
    });
    Object.defineProperty(PermissionsAndroid, "RESULTS", {
      value: { GRANTED: "granted", DENIED: "denied", NEVER_ASK_AGAIN: "never_ask_again" },
      configurable: true,
    });
  });

  it("grants immediately on web", async () => {
    setPlatform("web");
    await expect(requestBluetoothPermissions()).resolves.toEqual({ granted: true });
  });

  describe("Android 12+ (API 31+)", () => {
    it("grants when both BLUETOOTH_SCAN and BLUETOOTH_CONNECT are granted", async () => {
      setPlatform("android", 31);
      const spy = jest
        .spyOn(PermissionsAndroid, "requestMultiple")
        .mockResolvedValue({
          "android.permission.BLUETOOTH_SCAN": "granted",
          "android.permission.BLUETOOTH_CONNECT": "granted",
        } as never);

      await expect(requestBluetoothPermissions()).resolves.toEqual({ granted: true });
      expect(spy).toHaveBeenCalledWith([
        "android.permission.BLUETOOTH_SCAN",
        "android.permission.BLUETOOTH_CONNECT",
      ]);
    });

    it("denies (with guidance) when any permission is not granted", async () => {
      setPlatform("android", 33);
      jest.spyOn(PermissionsAndroid, "requestMultiple").mockResolvedValue({
        "android.permission.BLUETOOTH_SCAN": "granted",
        "android.permission.BLUETOOTH_CONNECT": "denied",
      } as never);

      const result = await requestBluetoothPermissions();
      expect(result.granted).toBe(false);
      expect(result).toHaveProperty("message", expect.stringContaining("Nearby Devices"));
    });
  });

  describe("Android <12", () => {
    it("grants when ACCESS_FINE_LOCATION is granted", async () => {
      setPlatform("android", 30);
      const spy = jest
        .spyOn(PermissionsAndroid, "request")
        .mockResolvedValue("granted" as never);

      await expect(requestBluetoothPermissions()).resolves.toEqual({ granted: true });
      expect(spy).toHaveBeenCalledWith("android.permission.ACCESS_FINE_LOCATION");
    });

    it("denies (with guidance) when location is denied", async () => {
      setPlatform("android", 30);
      jest.spyOn(PermissionsAndroid, "request").mockResolvedValue("denied" as never);

      const result = await requestBluetoothPermissions();
      expect(result.granted).toBe(false);
      expect(result).toHaveProperty("message", expect.stringContaining("Location"));
    });

    it("parses a string Platform.Version below 31 as Android <12", async () => {
      setPlatform("android", "30");
      const spy = jest
        .spyOn(PermissionsAndroid, "request")
        .mockResolvedValue("granted" as never);
      await expect(requestBluetoothPermissions()).resolves.toEqual({ granted: true });
      expect(spy).toHaveBeenCalledWith("android.permission.ACCESS_FINE_LOCATION");
    });
  });

  describe("iOS", () => {
    const driveState = (state: string) => {
      const remove = jest.fn();
      mockManager.onStateChange.mockImplementation(
        (cb: (s: string) => void, _emitCurrent: boolean) => {
          // The real library reports state asynchronously; defer so the caller's
          // `sub` reference is assigned before the callback runs sub.remove().
          Promise.resolve().then(() => cb(state));
          return { remove };
        }
      );
      return remove;
    };

    it("grants when Bluetooth is PoweredOn and removes the state subscription", async () => {
      setPlatform("ios");
      const remove = driveState("PoweredOn");
      await expect(requestBluetoothPermissions()).resolves.toEqual({ granted: true });
      expect(remove).toHaveBeenCalledTimes(1);
    });

    it("denies with guidance when Unauthorized", async () => {
      setPlatform("ios");
      driveState("Unauthorized");
      const result = await requestBluetoothPermissions();
      expect(result.granted).toBe(false);
      expect(result).toHaveProperty("message", expect.stringContaining("Privacy"));
    });

    it("denies with guidance when PoweredOff", async () => {
      setPlatform("ios");
      driveState("PoweredOff");
      const result = await requestBluetoothPermissions();
      expect(result.granted).toBe(false);
      expect(result).toHaveProperty("message", expect.stringContaining("Bluetooth is turned off"));
    });

    it("optimistically grants for transient states (e.g. Resetting)", async () => {
      setPlatform("ios");
      driveState("Resetting");
      await expect(requestBluetoothPermissions()).resolves.toEqual({ granted: true });
    });
  });
});
