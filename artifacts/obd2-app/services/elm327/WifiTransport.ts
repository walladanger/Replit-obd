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

  constructor(socket: import("react-native-tcp-socket").TcpSocket) {
    this.socket = socket;
    this.socket.on("data", (data: Buffer) => {
      const str = data.toString("ascii");
      this.dataCallback?.(str);
    });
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
    this.socket.destroy();
  }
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
