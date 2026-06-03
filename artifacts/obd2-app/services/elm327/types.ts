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
