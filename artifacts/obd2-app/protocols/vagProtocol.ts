import { decodeDTC } from "../services/elm327/OBDPids";

/**
 * Real VAG (Volkswagen / Audi / Skoda / SEAT) protocol reader for a generic
 * ELM327 adapter.
 *
 * Some VAG control modules support UDS over ISO 15765-4 CAN; coverage depends
 * on platform, module and adapter. KWP/TP2.0 modules are not supported here.
 * Unlike legislated OBD-II — which
 * only reaches the engine ECU on the broadcast IDs 7DF / 7E0 — talking to an
 * individual VAG module (ABS, airbag, gateway, …) means:
 *
 *   1. Switching the ELM327 to CAN protocol 6 with auto-formatting on, so the
 *      adapter handles ISO-TP segmentation and flow control for us.
 *   2. Pointing the adapter at one module's request/response CAN IDs with
 *      `ATSH` (set header) and `ATCRA` (receive-address filter).
 *   3. Sending UDS service requests (ReadDTCInformation, ReadDataByIdentifier,
 *      ClearDiagnosticInformation) and decoding the reassembled payload.
 *
 * Everything except {@link VagProtocol} is a pure, hardware-free function so it
 * can be unit-tested without an adapter.
 */

const hx = (n: number, width = 2) =>
  n.toString(16).toUpperCase().padStart(width, "0");

// ─── CAN identifier map ───────────────────────────────────────────────────────

export interface VagCanIds {
  /** 11-bit CAN ID the tester transmits the request on. */
  request: number;
  /** 11-bit CAN ID the module replies on. */
  response: number;
}

/**
 * Diagnostic CAN IDs per VAG module, keyed by the module "address" shown in
 * VCDS (e.g. "01" engine, "03" brakes, "19" gateway).
 *
 * Powertrain modules use the legislated OBD range (request 7E0/7E1, response
 * +8). Every other module uses the VAG UDS range where the response ID is the
 * request ID + 0x6A — the constant offset the VW Group uses across MQB/MLB
 * platforms.
 */
export const VAG_CAN_IDS: Record<string, VagCanIds> = {
  "01": { request: 0x7e0, response: 0x7e8 }, // Engine
  "02": { request: 0x7e1, response: 0x7e9 }, // Transmission
  "03": { request: 0x713, response: 0x77d }, // ABS / ESP
  "08": { request: 0x746, response: 0x7b0 }, // HVAC / Climate
  "09": { request: 0x70e, response: 0x778 }, // Central electronics
  "15": { request: 0x715, response: 0x77f }, // Airbag / SRS
  "16": { request: 0x716, response: 0x780 }, // Steering column
  "17": { request: 0x714, response: 0x77e }, // Instrument cluster
  "19": { request: 0x710, response: 0x77a }, // CAN gateway
  "22": { request: 0x744, response: 0x7ae }, // All-wheel drive
  "25": { request: 0x6b5, response: 0x71f }, // Immobilizer (Kessy range)
  "44": { request: 0x712, response: 0x77c }, // Steering assist (EPS)
  "53": { request: 0x73b, response: 0x7a5 }, // Electronic parking brake
  "56": { request: 0x767, response: 0x7d1 }, // Radio / Navigation
};

/** Resolve a module's CAN request/response IDs, or null if it is unknown. */
export function vagCanIds(address: string): VagCanIds | null {
  return VAG_CAN_IDS[address] ?? null;
}

// ─── UDS request builders ─────────────────────────────────────────────────────

/** UDS service IDs used by this reader. */
export const UDS = {
  READ_DTC_INFORMATION: 0x19,
  READ_DATA_BY_IDENTIFIER: 0x22,
  CLEAR_DIAGNOSTIC_INFORMATION: 0x14,
  DIAGNOSTIC_SESSION_CONTROL: 0x10,
  TESTER_PRESENT: 0x3e,
} as const;

/** ReadDTCInformation sub-function: reportDTCByStatusMask. */
const RDTC_BY_STATUS_MASK = 0x02;

/**
 * Build a `ReadDTCInformation.reportDTCByStatusMask` request. The status mask
 * selects which DTC status bits must be set to be reported; 0xFF returns every
 * stored DTC and lets the caller filter on the per-DTC status byte.
 */
export function buildReadDtcCommand(statusMask = 0xff): string {
  return hx(UDS.READ_DTC_INFORMATION) + hx(RDTC_BY_STATUS_MASK) + hx(statusMask);
}

/** Build a `ClearDiagnosticInformation` request for all groups (FFFFFF). */
export function buildClearDtcCommand(): string {
  return hx(UDS.CLEAR_DIAGNOSTIC_INFORMATION) + "FFFFFF";
}

/** Build a `ReadDataByIdentifier` request for a 16-bit data identifier. */
export function buildReadDataByIdentifierCommand(did: number): string {
  return hx(UDS.READ_DATA_BY_IDENTIFIER) + hx(did, 4);
}

// ─── Response parsing ─────────────────────────────────────────────────────────

function hexToBytes(hex: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i + 1 < hex.length; i += 2) {
    const b = parseInt(hex.substr(i, 2), 16);
    if (Number.isNaN(b)) break;
    bytes.push(b);
  }
  return bytes;
}

/**
 * Flatten an ELM327 ISO-TP / CAN response into raw payload bytes.
 *
 * Handles both display formats the adapter produces with auto-formatting on:
 *  - Single frame: one line of hex (`590201...`, with or without spaces).
 *  - Multi frame: an optional total-length token followed by index-prefixed
 *    lines (`014`, `0:5902...`, `1:3147...`). Index lines are concatenated in
 *    order and the result is trimmed to the declared length.
 *
 * Returns an empty array for the adapter's non-data replies ("NO DATA", "?",
 * "UNABLE TO CONNECT", etc.).
 */
export function parseIsoTpPayload(raw: string): number[] {
  if (/NO\s*DATA|UNABLE|STOPPED|ERROR|BUS\s*INIT|CAN\s*ERROR|\?/i.test(raw)) {
    return [];
  }
  const lines = raw
    .replace(/>/g, "")
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const frameLines = lines.filter((l) => /^[0-9A-Fa-f]:/.test(l));
  if (frameLines.length > 0) {
    const hex = frameLines
      .map((l) => l.replace(/^[0-9A-Fa-f]:\s*/, "").replace(/[^0-9A-Fa-f]/g, ""))
      .join("");
    const bytes = hexToBytes(hex);
    const lenLine = lines.find((l) => /^[0-9A-Fa-f]{3}$/.test(l));
    if (lenLine) {
      const total = parseInt(lenLine, 16);
      if (total > 0 && total <= bytes.length) return bytes.slice(0, total);
    }
    return bytes;
  }

  const hex = lines.join("").replace(/[^0-9A-Fa-f]/g, "");
  return hexToBytes(hex);
}

/** A UDS negative response (0x7F service NRC). */
export interface UdsNegativeResponse {
  service: number;
  nrc: number;
  name: string;
}

const NRC_NAMES: Record<number, string> = {
  0x10: "General reject",
  0x11: "Service not supported",
  0x12: "Sub-function not supported",
  0x13: "Incorrect message length",
  0x22: "Conditions not correct",
  0x31: "Request out of range",
  0x33: "Security access denied",
  0x35: "Invalid key",
  0x78: "Response pending",
  0x7e: "Sub-function not supported in active session",
  0x7f: "Service not supported in active session",
};

/** Inspect a parsed payload for a UDS negative response, or null if positive. */
export function parseNegativeResponse(bytes: number[]): UdsNegativeResponse | null {
  if (bytes.length >= 3 && bytes[0] === 0x7f) {
    const nrc = bytes[2];
    return { service: bytes[1], nrc, name: NRC_NAMES[nrc] ?? `NRC 0x${hx(nrc)}` };
  }
  return null;
}

// ─── DTC decoding ─────────────────────────────────────────────────────────────

/** Bit positions in the ISO 14229 DTC status byte. */
const STATUS_TEST_FAILED = 0x01;
const STATUS_PENDING = 0x04;
const STATUS_CONFIRMED = 0x08;
const STATUS_WARNING_INDICATOR = 0x80;

export interface VagDtc {
  /** SAE J2012 code, e.g. "P0171". */
  code: string;
  /** UDS failure-type byte (the 3rd DTC byte), e.g. 0x13 = circuit open. */
  failureTypeByte: number;
  /** Raw ISO 14229 status byte. */
  statusByte: number;
  confirmed: boolean;
  pending: boolean;
  warningIndicator: boolean;
}

/**
 * Decode a 3-byte UDS DTC. The first two bytes carry the SAE J2012 code (same
 * P/C/B/U mapping as a legislated 2-byte DTC); the third byte is the
 * manufacturer failure-type byte.
 */
export function decodeUdsDtc(b0: number, b1: number, b2: number): { code: string; failureTypeByte: number } {
  return { code: decodeDTC(b0, b1), failureTypeByte: b2 };
}

/**
 * Parse the payload of a positive `ReadDTCInformation.reportDTCByStatusMask`
 * response (0x59 0x02 &lt;availabilityMask&gt; then 4-byte records of
 * 3-byte DTC + 1-byte status). Returns [] if the payload is not that response.
 */
export function parseUdsDtcResponse(bytes: number[]): VagDtc[] {
  if (bytes.length < 3 || bytes[0] !== 0x59 || bytes[1] !== RDTC_BY_STATUS_MASK) {
    return [];
  }
  const dtcs: VagDtc[] = [];
  // Records begin after [0x59, 0x02, availabilityMask].
  for (let i = 3; i + 4 <= bytes.length; i += 4) {
    const b0 = bytes[i];
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];
    const status = bytes[i + 3];
    if (b0 === 0 && b1 === 0 && b2 === 0) continue;
    const { code, failureTypeByte } = decodeUdsDtc(b0, b1, b2);
    dtcs.push({
      code,
      failureTypeByte,
      statusByte: status,
      confirmed: (status & STATUS_CONFIRMED) !== 0,
      pending: (status & STATUS_PENDING) !== 0 && (status & STATUS_CONFIRMED) === 0,
      warningIndicator: (status & STATUS_WARNING_INDICATOR) !== 0,
    });
  }
  return dtcs;
}

// ─── Live reader ──────────────────────────────────────────────────────────────

/** Minimal command channel — satisfied by the ELM327 class and Web transport. */
export interface RawCommander {
  sendCommand(cmd: string, timeoutMs?: number): Promise<string>;
}

export class VagProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VagProtocolError";
  }
}

export interface VagModuleScan {
  address: string;
  /** True only when a complete, positive DTC response was decoded. */
  responded: boolean;
  dtcs: VagDtc[];
  error?: string;
}

/**
 * Reads real VAG control modules over an ELM327. Construct it with any object
 * that can send raw ELM327 commands (the {@link ELM327} class or the Web
 * Bluetooth transport), call {@link configure} once, then read modules.
 */
export class VagProtocol {
  constructor(private readonly cmd: RawCommander) {}

  private async setup(command: string): Promise<void> {
    const reply = await this.cmd.sendCommand(command);
    if (!reply.replace(/>/g, "").split(/[\r\n]+/).some((line) => line.trim() === "OK")) {
      throw new VagProtocolError(`Adapter rejected ${command}; extended module scanning is unavailable`);
    }
  }

  /**
   * Put the adapter into CAN mode with auto-formatting on so it handles ISO-TP
   * segmentation and flow control. Idempotent — safe to call again.
   */
  async configure(): Promise<void> {
    for (const command of ["ATSP6", "ATCAF1", "ATE0", "ATS0", "ATH0"]) {
      await this.setup(command);
    }
  }

  /** Point the adapter at a single module's request/response CAN IDs. */
  private async targetModule(address: string): Promise<VagCanIds> {
    const ids = vagCanIds(address);
    if (!ids) {
      throw new VagProtocolError(`No CAN mapping for VAG module "${address}"`);
    }
    await this.setup("ATSH" + hx(ids.request, 3));
    await this.setup("ATCRA" + hx(ids.response, 3));
    return ids;
  }

  /**
   * Restore the adapter to the default OBD broadcast header and an open receive
   * filter. Without this, the adapter stays pinned to the last targeted module's
   * request ID, so later generic OBD reads (live PID polling, mode 03/07) would
   * be sent to the wrong ECU.
   */
  private async resetTargeting(): Promise<void> {
    await this.cmd.sendCommand("ATSH7DF"); // OBD functional broadcast request ID
    await this.cmd.sendCommand("ATCRA"); // clear receive-address filter
  }

  /** Send a UDS request to the currently-targeted module and parse the payload. */
  private async request(payload: string, timeoutMs = 5000): Promise<number[]> {
    const raw = await this.cmd.sendCommand(payload, timeoutMs);
    return parseIsoTpPayload(raw);
  }

  /**
   * Read all stored DTCs from one module. Returns an empty array when the module
   * is present but fault-free; throws {@link VagProtocolError} on a UDS negative
   * response.
   */
  async readModuleDtcs(address: string, statusMask = 0xff): Promise<VagDtc[]> {
    try {
      await this.targetModule(address);
      const bytes = await this.request(buildReadDtcCommand(statusMask));
      const negative = parseNegativeResponse(bytes);
      if (negative) {
        // "Response pending" can be retried once; the adapter normally swallows
        // these with auto-formatting, but be defensive.
        if (negative.nrc === 0x78) {
          const retry = await this.request(buildReadDtcCommand(statusMask));
          const retryNeg = parseNegativeResponse(retry);
          if (!retryNeg) return this.decodeCompleteDtcs(retry);
        }
        throw new VagProtocolError(
          `Module ${address} rejected DTC read: ${negative.name}`
        );
      }
      return this.decodeCompleteDtcs(bytes);
    } finally {
      await this.resetTargeting();
    }
  }

  private decodeCompleteDtcs(bytes: number[]): VagDtc[] {
    if (bytes.length < 3 || bytes[0] !== 0x59 || bytes[1] !== 0x02 ||
        (bytes.length - 3) % 4 !== 0) {
      throw new VagProtocolError("No complete UDS DTC reply; module may be unavailable or use an unsupported protocol");
    }
    return parseUdsDtcResponse(bytes);
  }

  /**
   * Probe a module and read its DTCs without throwing — used by a full-vehicle
   * scan where an absent module should be reported as "not responded" rather
   * than aborting the scan.
   */
  async scanModule(address: string, statusMask = 0xff): Promise<VagModuleScan> {
    try {
      const dtcs = await this.readModuleDtcs(address, statusMask);
      return { address, responded: true, dtcs };
    } catch (error) {
      return { address, responded: false, dtcs: [],
        error: error instanceof Error ? error.message : "Module read failed" };
    }
  }

  /** Scan a list of module addresses sequentially. */
  async scanModules(addresses: string[], statusMask = 0xff): Promise<VagModuleScan[]> {
    const results: VagModuleScan[] = [];
    for (const address of addresses) {
      results.push(await this.scanModule(address, statusMask));
    }
    return results;
  }

  /** Clear stored DTCs in one module. Returns true on a UDS positive response. */
  async clearModuleDtcs(address: string): Promise<boolean> {
    await this.targetModule(address);
    try {
      const bytes = await this.request(buildClearDtcCommand());
      if (parseNegativeResponse(bytes)) return false;
      return bytes[0] === UDS.CLEAR_DIAGNOSTIC_INFORMATION + 0x40;
    } finally {
      await this.resetTargeting();
    }
  }

  /**
   * Read a data identifier from one module (UDS ReadDataByIdentifier). Returns
   * the data bytes after the echoed identifier, or [] if unavailable.
   */
  async readDataByIdentifier(address: string, did: number): Promise<number[]> {
    await this.targetModule(address);
    try {
      const bytes = await this.request(buildReadDataByIdentifierCommand(did));
      if (parseNegativeResponse(bytes)) return [];
      // Positive response: 0x62, DID hi, DID lo, then data.
      if (bytes.length >= 3 && bytes[0] === UDS.READ_DATA_BY_IDENTIFIER + 0x40) {
        return bytes.slice(3);
      }
      return [];
    } finally {
      await this.resetTargeting();
    }
  }
}
