/**
 * WifiTransport — TCP transport for Wi-Fi OBD2 adapters.
 *
 * Wi-Fi ELM327 adapters (e.g. Veepeak OBDCheck BLE+, OBD2 WiFi dongle) create
 * a Wi-Fi hotspot and expose a raw TCP server, typically at:
 *   Host : 192.168.0.10  (some adapters use 192.168.4.1)
 *   Port : 35000          (some use 23)
 *
 * To use this transport you must install react-native-tcp-socket:
 *   pnpm --filter @workspace/obd2-app add react-native-tcp-socket
 *
 * That package requires a custom Expo dev client (EAS Build). Once installed,
 * uncomment the implementation below and remove the stub.
 *
 * For now this module exports helpers used by OBDContext to display Wi-Fi
 * adapters and prompt manual IP entry.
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

/**
 * Stub — always rejects with a descriptive error.
 * Replace with the react-native-tcp-socket implementation once that package
 * is installed and the app is built with a custom dev client.
 */
export async function connectWifiAdapter(
  _host: string,
  _port: number
): Promise<ITransport> {
  throw new Error(
    "Wi-Fi TCP transport requires react-native-tcp-socket and a custom Expo dev client. " +
    "Install the package and rebuild with EAS Build to enable Wi-Fi adapters."
  );
}

/*
 * ─── react-native-tcp-socket implementation (uncomment when package is installed) ───
 *
 * import TcpSocket from 'react-native-tcp-socket';
 *
 * class WifiTransportImpl implements ITransport {
 *   private socket: any;
 *   private dataCallback: ((chunk: string) => void) | null = null;
 *
 *   constructor(socket: any) {
 *     this.socket = socket;
 *     this.socket.on('data', (data: Buffer | string) => {
 *       const str = typeof data === 'string' ? data : data.toString('ascii');
 *       this.dataCallback?.(str);
 *     });
 *   }
 *
 *   async send(data: string): Promise<void> {
 *     return new Promise((resolve, reject) => {
 *       this.socket.write(data, 'ascii', (err: any) => {
 *         if (err) reject(err); else resolve();
 *       });
 *     });
 *   }
 *
 *   onData(callback: (chunk: string) => void): void {
 *     this.dataCallback = callback;
 *   }
 *
 *   disconnect(): void {
 *     this.dataCallback = null;
 *     this.socket.destroy();
 *   }
 * }
 *
 * export async function connectWifiAdapter(host: string, port: number): Promise<ITransport> {
 *   return new Promise((resolve, reject) => {
 *     const socket = TcpSocket.createConnection({ host, port, timeout: 8000 }, () => {
 *       resolve(new WifiTransportImpl(socket));
 *     });
 *     socket.on('error', reject);
 *   });
 * }
 */
