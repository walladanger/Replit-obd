export interface DiscoveredAdapter {
  id: string;
  name: string;
  type: "ble" | "wifi";
  rssi?: number;
  serviceUUIDs?: string[];
}

export interface ITransport {
  send(data: string): Promise<void>;
  onData(callback: (chunk: string) => void): void;
  disconnect(): void;
  /** Optional human-readable summary of the discovered GATT layout (BLE only). */
  diagnostics?: string;
  /** Whether "write without response" is the active write mode (BLE only). */
  getWriteWithoutResponse?(): boolean;
  /** Switch the active write mode — used by the adaptive ATZ handshake (BLE only). */
  setWriteWithoutResponse?(useWithoutResponse: boolean): void;
  /** Write a carriage return with no waiter to wake/flush the adapter (BLE only). */
  flush?(): Promise<void>;
}

export class ELMError extends Error {
  constructor(
    message: string,
    public readonly raw?: string
  ) {
    super(message);
    this.name = "ELMError";
  }
}
