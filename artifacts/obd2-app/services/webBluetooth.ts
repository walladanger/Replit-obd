import { Platform } from "react-native";
import {
  CharCaps,
  KNOWN_OBD_SERVICE_UUIDS,
  describeGatt,
  selectNotifyChars,
  selectWriteChar,
} from "./elm327/bleSelect";

export const isWebBluetoothSupported: boolean =
  Platform.OS === "web" &&
  typeof navigator !== "undefined" &&
  "bluetooth" in navigator;

/**
 * Quiet window (ms) before a response with no '>' prompt is soft-resolved.
 * Long enough not to truncate slow multi-frame replies, short enough to stay
 * well within every command timeout.
 */
const SOFT_RESOLVE_QUIET_MS = 600;

// ─── Transport interface ──────────────────────────────────────────────────────

export interface OBDTransport {
  readonly deviceName: string;
  /** Human-readable summary of the discovered GATT layout, for diagnostics. */
  readonly diagnostics: string;
  sendCommand(cmd: string, timeoutMs?: number): Promise<string>;
  close(): void;
}

// ─── BLE Transport implementation ────────────────────────────────────────────

class BLETransport implements OBDTransport {
  readonly deviceName: string;
  readonly diagnostics: string;
  private device: BluetoothDevice;
  private writeChar: BluetoothRemoteGATTCharacteristic;
  private writeWithoutResponse: boolean;
  private notifyChars: BluetoothRemoteGATTCharacteristic[];
  private buffer = "";
  // Queue of pending resolvers waiting for a complete response.
  private waiters: Array<(response: string) => void> = [];
  private quietTimer: ReturnType<typeof setTimeout> | null = null;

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

    // Some ELM327 clones emit unsolicited bytes (status text, keep-alive noise)
    // while no command is awaiting a response. Drop them — and clear any residue
    // — so the chatter cannot bleed into the next command's response.
    if (this.waiters.length === 0) {
      this.buffer = "";
      if (this.quietTimer) {
        clearTimeout(this.quietTimer);
        this.quietTimer = null;
      }
      return;
    }
    this.buffer += chunk;

    // ELM327 ends every response with the '>' prompt.
    if (this.buffer.includes(">")) {
      this.flush();
      return;
    }

    // Soft resolve: some clones omit the '>' prompt. Once a complete line has
    // arrived and the stream goes quiet, resolve with what we have. The window
    // is deliberately long (well under any command timeout) so that slow
    // multi-frame replies — VIN (0902), DTC lists — are not truncated when
    // their frames arrive with gaps between BLE notifications.
    if (this.quietTimer) clearTimeout(this.quietTimer);
    this.quietTimer = setTimeout(() => {
      if (/[\r\n]/.test(this.buffer) && this.buffer.trim().length > 0) {
        this.flush();
      }
    }, SOFT_RESOLVE_QUIET_MS);
  };

  private flush() {
    if (this.quietTimer) {
      clearTimeout(this.quietTimer);
      this.quietTimer = null;
    }
    if (this.buffer.length === 0) return;
    const response = this.buffer;
    this.buffer = "";
    const resolve = this.waiters.shift();
    if (resolve) resolve(response);
  }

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
        const i = this.waiters.indexOf(wrapped);
        if (i > -1) this.waiters.splice(i, 1);
        reject(new Error(`ELM timeout: ${cmd}`));
      }, timeoutMs);

      this.waiters.push(wrapped);

      const bytes = new TextEncoder().encode(cmd + "\r");
      this.write(bytes).catch((err) => {
        clearTimeout(timer);
        const i = this.waiters.indexOf(wrapped);
        if (i > -1) this.waiters.splice(i, 1);
        reject(err);
      });
    });
  }

  close() {
    if (this.quietTimer) {
      clearTimeout(this.quietTimer);
      this.quietTimer = null;
    }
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
