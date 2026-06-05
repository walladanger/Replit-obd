/**
 * Quiet window (ms) before a response with no '>' prompt is soft-resolved.
 * Long enough not to truncate slow multi-frame replies, short enough to stay
 * well within every command timeout.
 */
export const SOFT_RESOLVE_QUIET_MS = 600;

/**
 * Assembles ELM327 responses arriving as a stream of text chunks (e.g. from BLE
 * `characteristicvaluechanged` notifications) and hands each complete response
 * to the next waiting command.
 *
 * Transport-agnostic on purpose: it has no Web Bluetooth / React Native
 * dependencies so the buffering, prompt detection, soft-resolve, and
 * idle-noise-drop behavior can be unit tested in isolation.
 */
export class BLEResponseAssembler {
  private buffer = "";
  // Queue of pending resolvers waiting for a complete response.
  private waiters: Array<(response: string) => void> = [];
  private quietTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly quietMs: number;

  constructor(quietMs: number = SOFT_RESOLVE_QUIET_MS) {
    this.quietMs = quietMs;
  }

  /** Number of commands currently awaiting a response. */
  get pending(): number {
    return this.waiters.length;
  }

  /** Register a resolver for the next complete response. */
  register(resolve: (response: string) => void): void {
    this.waiters.push(resolve);
  }

  /** Remove a previously registered resolver (e.g. on command timeout). */
  unregister(resolve: (response: string) => void): boolean {
    const i = this.waiters.indexOf(resolve);
    if (i > -1) {
      this.waiters.splice(i, 1);
      return true;
    }
    return false;
  }

  /** Feed one decoded chunk of incoming bytes into the assembler. */
  ingest(chunk: string): void {
    // Some ELM327 clones emit unsolicited bytes (status text, keep-alive noise)
    // while no command is awaiting a response. Drop them — and clear any residue
    // — so the chatter cannot bleed into the next command's response.
    if (this.waiters.length === 0) {
      this.buffer = "";
      this.clearQuietTimer();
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
    this.clearQuietTimer();
    this.quietTimer = setTimeout(() => {
      if (/[\r\n]/.test(this.buffer) && this.buffer.trim().length > 0) {
        this.flush();
      }
    }, this.quietMs);
  }

  /** Drop all buffered bytes, waiters, and timers (e.g. on disconnect). */
  reset(): void {
    this.clearQuietTimer();
    this.buffer = "";
    this.waiters = [];
  }

  private flush(): void {
    this.clearQuietTimer();
    if (this.buffer.length === 0) return;
    const response = this.buffer;
    this.buffer = "";
    const resolve = this.waiters.shift();
    if (resolve) resolve(response);
  }

  private clearQuietTimer(): void {
    if (this.quietTimer) {
      clearTimeout(this.quietTimer);
      this.quietTimer = null;
    }
  }
}
