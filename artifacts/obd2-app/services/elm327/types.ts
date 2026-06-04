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
