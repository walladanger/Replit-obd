/**
 * WifiTransport — TCP transport for Wi-Fi OBD2 adapters.
 *
 * Wi-Fi ELM327 adapters (e.g. Veepeak OBDCheck BLE+, OBD2 WiFi dongle) create
 * a Wi-Fi hotspot and expose a raw TCP server, typically at:
 *   Host : 192.168.0.10  (some adapters use 192.168.4.1)
 *   Port : 35000          (some use 23)
 *
 * This transport uses react-native-tcp-socket, which requires a custom Expo
 * dev client (EAS Build). The Expo Go app and web preview do not support
 * native TCP sockets.
 *
 * Setup:
 *   1. Build the app with EAS Build (custom dev client)
 *   2. Connect your phone to the adapter's Wi-Fi hotspot
 *   3. Tap the Wi-Fi adapter row in the connection screen
 */

import type { ITransport, DiscoveredAdapter } from "./types";

export const WIFI_DEFAULT_HOST = "192.168.0.10";
export const WIFI_DEFAULT_PORT = 35000;

export function makeWifiAdapter(host: string, port: number): DiscoveredAdapter {
  return {
    id: `wifi:${host}:${port}`,
    name: `OBD2 Wi-Fi (${host})`,
    type: "wifi",
  };
}

class WifiTransportImpl implements ITransport {
  private socket: import("react-native-tcp-socket").TcpSocket;
  private dataCallback: ((chunk: string) => void) | null = null;
  // Keep a stable reference to the bound data handler so disconnect() can detach
  // it from the socket — destroying the socket alone leaves the listener bound,
  // which leaks if the same socket object is ever reused or inspected.
  private readonly onSocketData: (data: Buffer) => void;

  constructor(socket: import("react-native-tcp-socket").TcpSocket) {
    this.socket = socket;
    this.onSocketData = (data: Buffer) => {
      const str = data.toString("ascii");
      this.dataCallback?.(str);
    };
    this.socket.on("data", this.onSocketData);
  }

  async send(data: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.socket.write(data, "ascii", (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  onData(callback: (chunk: string) => void): void {
    this.dataCallback = callback;
  }

  disconnect(): void {
    this.dataCallback = null;
    try {
      this.socket.removeListener("data", this.onSocketData);
    } catch {}
    this.socket.destroy();
  }
}

/**
 * Build a Wi-Fi transport over an already-connected TCP socket. Exposed as a
 * thin, dependency-free seam so the socket teardown / failed-write paths can be
 * unit-tested with a mocked socket (the native `connectWifiAdapter` path cannot
 * run off-device).
 */
export function createWifiTransport(
  socket: import("react-native-tcp-socket").TcpSocket
): ITransport {
  return new WifiTransportImpl(socket);
}

/**
 * Lazily resolve `createConnection` from react-native-tcp-socket, supporting both
 * CommonJS and ESM-interop module shapes. Returns null when the native module is
 * unavailable (web preview / Expo Go), so probing can fall back gracefully.
 */
function resolveCreateConnection():
  | ((
      options: import("react-native-tcp-socket").TcpSocketOptions,
      callback?: () => void
    ) => import("react-native-tcp-socket").TcpSocket)
  | null {
  try {
    const mod = require("react-native-tcp-socket");
    const fn = mod.createConnection ?? mod.default?.createConnection;
    return typeof fn === "function" ? fn : null;
  } catch {
    return null;
  }
}

/**
 * Lightweight reachability probe: attempt a short TCP connect to `host:port` and
 * resolve `true` if it opens, `false` on error/timeout/unavailable native module.
 * Never throws and always tears down the socket. Honours an optional AbortSignal
 * so an in-flight probe can be cancelled (e.g. the panel closes).
 */
export function probeWifiHost(
  host: string,
  port: number,
  timeoutMs = 1200,
  signal?: AbortSignal
): Promise<boolean> {
  const createConnection = resolveCreateConnection();
  if (!createConnection) return Promise.resolve(false);

  return new Promise<boolean>((resolve) => {
    if (signal?.aborted) {
      resolve(false);
      return;
    }
    let settled = false;
    let socket: import("react-native-tcp-socket").TcpSocket | undefined;
    const onAbort = () => finish(false);
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener?.("abort", onAbort);
      try {
        socket?.destroy();
      } catch {}
      resolve(ok);
    };
    signal?.addEventListener?.("abort", onAbort);
    try {
      socket = createConnection({ host, port, timeout: timeoutMs }, () => finish(true));
      socket.on("error", () => finish(false));
      socket.on("timeout", () => finish(false));
    } catch {
      finish(false);
    }
  });
}

export interface ProbeWifiCandidatesOptions {
  port?: number;
  /** Per-host connect timeout. Default 1200ms. */
  perHostTimeoutMs?: number;
  /** Overall budget across all candidates. Default 6000ms. */
  overallTimeoutMs?: number;
  signal?: AbortSignal;
}

/**
 * Probe candidate adapter IPs in order and return the first that responds, or
 * null if none do within the overall budget (or probing is cancelled / TCP is
 * unavailable). Probes sequentially so a fast early hit short-circuits the rest.
 */
export async function probeWifiCandidates(
  candidates: readonly string[],
  options: ProbeWifiCandidatesOptions = {}
): Promise<string | null> {
  const port = options.port ?? WIFI_DEFAULT_PORT;
  const perHostTimeoutMs = options.perHostTimeoutMs ?? 1200;
  const overallTimeoutMs = options.overallTimeoutMs ?? 6000;
  const signal = options.signal;
  const deadline = Date.now() + overallTimeoutMs;

  if (resolveCreateConnection() === null) return null;

  for (const host of candidates) {
    if (signal?.aborted) return null;
    const remaining = deadline - Date.now();
    if (remaining <= 0) return null;
    const timeout = Math.min(perHostTimeoutMs, remaining);
    const ok = await probeWifiHost(host, port, timeout, signal);
    if (ok) return host;
  }
  return null;
}

export async function connectWifiAdapter(
  host: string,
  port: number
): Promise<ITransport> {
  let createConnection: (
    options: import("react-native-tcp-socket").TcpSocketOptions,
    callback?: () => void
  ) => import("react-native-tcp-socket").TcpSocket;

  try {
    const mod = require("react-native-tcp-socket");
    // Support both CommonJS (mod.createConnection) and ESM-interop (mod.default.createConnection)
    createConnection = mod.createConnection ?? mod.default?.createConnection;
    if (typeof createConnection !== "function") {
      throw new Error("createConnection not found on react-native-tcp-socket module");
    }
  } catch (err: any) {
    throw new Error(
      "Wi-Fi TCP transport requires react-native-tcp-socket and a custom Expo dev client. " +
        "Build the app with EAS Build to enable Wi-Fi adapters." +
        (err?.message ? ` (${err.message})` : "")
    );
  }

  return new Promise<ITransport>((resolve, reject) => {
    const socket = createConnection(
      { host, port, timeout: 8000 },
      () => {
        socket.setTimeout(0);
        resolve(new WifiTransportImpl(socket));
      }
    );
    socket.on("error", (err: any) => {
      socket.destroy();
      reject(
        new Error(
          `Could not reach the adapter at ${host}:${port}. Make sure you are connected to the adapter's Wi-Fi network.` +
            (err?.message ? ` (${err.message})` : "")
        )
      );
    });
    socket.on("timeout", () => {
      socket.destroy();
      reject(
        new Error(
          `Connection to ${host}:${port} timed out. Make sure you are connected to the adapter's Wi-Fi network.`
        )
      );
    });
  });
}
