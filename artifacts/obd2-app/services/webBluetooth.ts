import { Platform } from "react-native";
import {
  CharCaps,
  KNOWN_OBD_SERVICE_UUIDS,
  describeGatt,
  selectNotifyChars,
  selectWriteChar,
} from "./elm327/bleSelect";
import { BLEResponseAssembler } from "./elm327/bleResponseAssembler";

export const isWebBluetoothSupported: boolean =
  Platform.OS === "web" &&
  typeof navigator !== "undefined" &&
  "bluetooth" in navigator;

// ─── Transport interface ──────────────────────────────────────────────────────

export interface OBDTransport {
  readonly deviceName: string;
  /** Human-readable summary of the discovered GATT layout, for diagnostics. */
  readonly diagnostics: string;
  sendCommand(cmd: string, timeoutMs?: number): Promise<string>;
  close(): void;
  /** Whether "write without response" is the active write mode. */
  getWriteWithoutResponse?(): boolean;
  /** Switch the active write mode (used by the adaptive ATZ handshake). */
  setWriteWithoutResponse?(useWithoutResponse: boolean): void;
  /** Write a carriage return with no waiter to wake/flush the adapter. */
  flush?(): Promise<void>;
}

// ─── BLE Transport implementation ────────────────────────────────────────────

export class BLETransport implements OBDTransport {
  readonly deviceName: string;
  readonly diagnostics: string;
  private device: BluetoothDevice;
  private writeChar: BluetoothRemoteGATTCharacteristic;
  private writeWithoutResponse: boolean;
  private notifyChars: BluetoothRemoteGATTCharacteristic[];
  private assembler = new BLEResponseAssembler();

  getWriteWithoutResponse(): boolean {
    return this.writeWithoutResponse;
  }

  setWriteWithoutResponse(useWithoutResponse: boolean): void {
    this.writeWithoutResponse = useWithoutResponse;
  }

  /** Write a lone carriage return (no waiter) to wake/flush the adapter. */
  async flush(): Promise<void> {
    await this.write(new TextEncoder().encode("\r"));
  }

  constructor(
    device: BluetoothDevice,
    deviceName: string,
    writeChar: BluetoothRemoteGATTCharacteristic,
    writeWithoutResponse: boolean,
    notifyChars: BluetoothRemoteGATTCharacteristic[],
    diagnostics: string
  ) {
    this.device = device;
    this.deviceName = deviceName;
    this.writeChar = writeChar;
    this.writeWithoutResponse = writeWithoutResponse;
    this.notifyChars = notifyChars;
    this.diagnostics = diagnostics;

    for (const n of this.notifyChars) {
      n.addEventListener(
        "characteristicvaluechanged",
        this.handleData as EventListener
      );
    }
  }

  private handleData = (event: Event) => {
    const target = event.target as BluetoothRemoteGATTCharacteristic;
    const chunk = new TextDecoder("latin1").decode(target.value!);
    this.assembler.ingest(chunk);
  };

  private write(bytes: Uint8Array): Promise<void> {
    const value = bytes as unknown as BufferSource;
    const w = this.writeChar as BluetoothRemoteGATTCharacteristic & {
      writeValueWithoutResponse?: (v: BufferSource) => Promise<void>;
      writeValueWithResponse?: (v: BufferSource) => Promise<void>;
    };
    if (this.writeWithoutResponse && typeof w.writeValueWithoutResponse === "function") {
      return w.writeValueWithoutResponse(value);
    }
    if (typeof w.writeValueWithResponse === "function") {
      return w.writeValueWithResponse(value);
    }
    return w.writeValue(value);
  }

  async sendCommand(cmd: string, timeoutMs = 4000): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout>;
      const wrapped = (response: string) => {
        clearTimeout(timer);
        resolve(response);
      };
      timer = setTimeout(() => {
        this.assembler.unregister(wrapped);
        reject(new Error(`ELM timeout: ${cmd}`));
      }, timeoutMs);

      this.assembler.register(wrapped);

      const bytes = new TextEncoder().encode(cmd + "\r");
      this.write(bytes).catch((err) => {
        clearTimeout(timer);
        this.assembler.unregister(wrapped);
        reject(err);
      });
    });
  }

  close() {
    this.assembler.reset();
    for (const n of this.notifyChars) {
      try {
        n.removeEventListener(
          "characteristicvaluechanged",
          this.handleData as EventListener
        );
      } catch {}
      try {
        n.stopNotifications();
      } catch {}
    }
    try {
      this.device.gatt?.disconnect();
    } catch {}
  }
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Open the browser BLE device picker, connect to the chosen adapter, discover
 * its characteristics, and return a transport that can send/receive ELM327 AT
 * commands.
 *
 * Characteristics are chosen by capability rather than a fixed UUID table, so
 * the widest range of ELM327 clones works. Throws if:
 * - Web Bluetooth is not supported
 * - User cancels the picker
 * - No usable write/notify characteristics are found on the device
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
    // Accept any BLE device that advertises one of the known OBD service UUIDs.
    filters: KNOWN_OBD_SERVICE_UUIDS.map((s) => ({ services: [s] })),
    optionalServices: KNOWN_OBD_SERVICE_UUIDS,
  });

  if (!device.gatt) {
    throw new Error("Device does not support GATT (not a BLE device?)");
  }

  const server = await device.gatt.connect();

  // Enumerate every granted service + characteristic so we can pick the write /
  // notify characteristics by capability.
  const entries: { cap: CharCaps; char: BluetoothRemoteGATTCharacteristic }[] = [];
  let services: BluetoothRemoteGATTService[] = [];
  try {
    services = await server.getPrimaryServices();
  } catch {
    services = [];
  }
  for (const svc of services) {
    let chars: BluetoothRemoteGATTCharacteristic[] = [];
    try {
      chars = await svc.getCharacteristics();
    } catch {
      continue;
    }
    for (const c of chars) {
      entries.push({
        char: c,
        cap: {
          uuid: c.uuid,
          serviceUUID: svc.uuid,
          write: c.properties.write,
          writeWithoutResponse: c.properties.writeWithoutResponse,
          notify: c.properties.notify,
          indicate: c.properties.indicate,
        },
      });
    }
  }

  const caps = entries.map((e) => e.cap);
  const writeCap = selectWriteChar(caps);
  const notifyCaps = selectNotifyChars(caps, writeCap?.serviceUUID);
  const diagnostics = describeGatt(caps);

  if (!writeCap || notifyCaps.length === 0) {
    device.gatt.disconnect();
    throw new Error(
      "Could not find usable ELM327 characteristics on this device.\n" +
        diagnostics +
        "\nMake sure it is an ELM327-compatible OBD2 BLE adapter."
    );
  }

  const writeChar = entries.find((e) => e.cap === writeCap)!.char;
  const notifyChars = notifyCaps.map(
    (nc) => entries.find((e) => e.cap === nc)!.char
  );

  // Subscribe to notifications before returning.
  for (const nc of notifyChars) {
    await nc.startNotifications();
  }

  return new BLETransport(
    device,
    device.name ?? "BLE OBD Adapter",
    writeChar,
    writeCap.writeWithoutResponse,
    notifyChars,
    diagnostics
  );
}
