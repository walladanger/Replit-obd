/**
 * Adaptive ATZ (reset) handshake — shared by both the native (ELM327 class) and
 * Web Bluetooth transport paths.
 *
 * Cheap single-characteristic HM-10 / FFE0+FFE1 ELM327 clones are picky about
 * the GATT write mode: some only ever answer to "write without response", others
 * only to an acknowledged "write with response". The transport picks one mode at
 * connect time, but if it guesses wrong the very first ATZ never reaches the ELM
 * chip and the connection dies at "Adapter did not respond to ATZ (reset)".
 *
 * This helper makes the first handshake self-correcting: it flushes/wakes the
 * link, tries ATZ in the preferred mode (twice, since many clones swallow the
 * first command while the link settles), and finally retries in the *other*
 * write mode. The first mode that answers is left selected so the rest of the
 * session reuses it. It is transport-agnostic (no Web Bluetooth / ble-plx
 * imports) so it can be unit-tested without hardware.
 */

/** Minimal surface the handshake needs from a transport. */
export interface AtzHandshakeProbe {
  /** Whether "write without response" is the currently selected write mode. */
  getWriteWithoutResponse(): boolean;
  /** Switch the active write mode. */
  setWriteWithoutResponse(useWithoutResponse: boolean): void;
  /** Write a carriage return with no waiter to wake/flush the adapter. */
  flush(): Promise<void>;
  /** Send ATZ and resolve with its response, or reject on timeout/no data. */
  sendReset(timeoutMs: number): Promise<string>;
}

export interface AtzHandshakeOptions {
  /** Per-attempt response timeout. */
  timeoutMs?: number;
  /** Settle delay between attempts. */
  settleMs?: number;
  /**
   * Quiet window after a flush, before the ATZ waiter is registered, so a stray
   * flush echo (a bare ">" prompt) drains while nothing is waiting for it.
   */
  drainMs?: number;
  /** Injectable delay (tests pass a synchronous stub). */
  delay?: (ms: number) => Promise<void>;
}

export interface AtzHandshakeResult {
  /** The raw ATZ response from the adapter. */
  response: string;
  /** The write mode that finally worked (so the caller can confirm/log it). */
  writeWithoutResponse: boolean;
  /** Human-readable write modes that were attempted, for diagnostics. */
  modesTried: string[];
}

/** Thrown when no write mode produced a response to ATZ. */
export class AtzHandshakeError extends Error {
  constructor(
    message: string,
    readonly modesTried: string[]
  ) {
    super(message);
    this.name = "AtzHandshakeError";
  }
}

const modeLabel = (writeWithoutResponse: boolean): string =>
  writeWithoutResponse ? "write-without-response" : "write-with-response";

/**
 * Run the adaptive ATZ handshake against `probe`. Resolves with the first
 * successful response (leaving the working write mode selected) or throws an
 * {@link AtzHandshakeError} naming every write mode that was tried.
 */
export async function probeAtzReset(
  probe: AtzHandshakeProbe,
  options: AtzHandshakeOptions = {}
): Promise<AtzHandshakeResult> {
  const timeoutMs = options.timeoutMs ?? 6000;
  const settleMs = options.settleMs ?? 400;
  const drainMs = options.drainMs ?? 50;
  const delay =
    options.delay ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  const tried = new Set<string>();

  // A response with nothing but a prompt / whitespace means the reset text never
  // arrived (e.g. a stray flush echo briefly satisfied the waiter); it must not
  // count as a successful ATZ.
  const isMeaningful = (response: string): boolean =>
    response.replace(/[>\s]/g, "").length > 0;

  const attempt = async (): Promise<string> => {
    tried.add(modeLabel(probe.getWriteWithoutResponse()));
    // Wake the line first; some clones drop bytes that arrive before the chip is
    // ready. Failures here are non-fatal — the ATZ send is what matters.
    await probe.flush().catch(() => {});
    // Let any flush echo drain while no ATZ waiter is registered yet.
    await delay(drainMs);
    const response = await probe.sendReset(timeoutMs);
    if (!isMeaningful(response)) {
      throw new Error("ATZ produced a prompt-only response");
    }
    return response;
  };

  const succeed = (response: string): AtzHandshakeResult => ({
    response,
    writeWithoutResponse: probe.getWriteWithoutResponse(),
    modesTried: [...tried],
  });

  // Attempt 1 — preferred write mode.
  try {
    return succeed(await attempt());
  } catch {
    // fall through
  }

  // Attempt 2 — same mode after a settle (some clones swallow the first command).
  await delay(settleMs);
  try {
    return succeed(await attempt());
  } catch {
    // fall through
  }

  // Attempt 3 — the alternate write mode (the adapter may only honor the other).
  probe.setWriteWithoutResponse(!probe.getWriteWithoutResponse());
  await delay(settleMs);
  try {
    return succeed(await attempt());
  } catch {
    throw new AtzHandshakeError(
      `Adapter did not respond to ATZ (reset) after trying ${[...tried].join(
        " and "
      )}.`,
      [...tried]
    );
  }
}
