declare module "react-native-tcp-socket" {
  import { EventEmitter } from "events";

  export interface TcpSocketOptions {
    host: string;
    port: number;
    timeout?: number;
    localAddress?: string;
    localPort?: number;
    interface?: "wifi" | "cellular" | "ethernet";
    reuseAddress?: boolean;
    tls?: boolean;
    tlsCheckValidity?: boolean;
    tlsCert?: string;
  }

  export class TcpSocket extends EventEmitter {
    write(
      data: string | Buffer,
      encoding?: BufferEncoding,
      callback?: (err: Error | null) => void
    ): boolean;
    destroy(error?: Error): void;
    end(data?: string | Buffer, encoding?: BufferEncoding): void;
    setTimeout(timeout: number, callback?: () => void): this;
    setNoDelay(noDelay?: boolean): this;
    setKeepAlive(enable?: boolean, initialDelay?: number): this;

    on(event: "data", listener: (data: Buffer) => void): this;
    on(event: "connect", listener: () => void): this;
    on(event: "close", listener: (hadError: boolean) => void): this;
    on(event: "error", listener: (err: Error) => void): this;
    on(event: "timeout", listener: () => void): this;
    on(event: string, listener: (...args: any[]) => void): this;
  }

  function createConnection(
    options: TcpSocketOptions,
    callback?: () => void
  ): TcpSocket;

  export default { createConnection };
}
