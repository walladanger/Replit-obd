import { ITransport, ELMError } from "./types";
import { probeAtzReset } from "./atzHandshake";
import {
  PIDS,
  extractDataBytes,
  parseRPM,
  parseSpeed,
  parseCoolantTemp,
  parseThrottlePos,
  parseEngineLoad,
  parseMAP,
  parseMAF,
  parseTimingAdvance,
  parseIntakeAirTemp,
  parseSTFT,
  parseLTFT,
  parseControlModuleVoltage,
  parseO2Voltage,
  parseOilTemp,
  parseDTCResponse,
} from "./OBDPids";

export interface LivePIDData {
  rpm?: number;
  speed?: number;
  coolantTemp?: number;
  throttlePosition?: number;
  engineLoad?: number;
  intakeManifoldPressure?: number;
  airflowRate?: number;
  timingAdvance?: number;
  intakeAirTemp?: number;
  fuelTrimShortTerm?: number;
  fuelTrimLongTerm?: number;
  batteryVoltage?: number;
  oxygenSensor?: number;
  oilTemp?: number;
}

export interface LivePIDResult {
  data: LivePIDData;
  rawHex: Partial<Record<keyof LivePIDData, string>>;
}

/**
 * Quiet window (ms) before a response with no '>' prompt is soft-resolved.
 * Long enough not to truncate slow multi-frame replies, short enough to stay
 * well within every command timeout.
 */
const SOFT_RESOLVE_QUIET_MS = 600;

export class ELM327 {
  private closed = false;
  private buffer = "";
  private dataListener: ((chunk: string) => void) | null = null;
  private responseResolve: ((value: string) => void) | null = null;
  private responseReject: ((err: Error) => void) | null = null;
  private responseTimer: ReturnType<typeof setTimeout> | null = null;
  private quietTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly transport: ITransport) {
    this.transport.onData((chunk) => this.handleChunk(chunk));
  }

  private clearTimers(): void {
    if (this.responseTimer) {
      clearTimeout(this.responseTimer);
      this.responseTimer = null;
    }
    if (this.quietTimer) {
      clearTimeout(this.quietTimer);
      this.quietTimer = null;
    }
  }

  private settle(response: string): void {
    if (!this.responseResolve) return;
    this.buffer = "";
    this.clearTimers();
    const resolve = this.responseResolve;
    this.responseResolve = null;
    this.responseReject = null;
    resolve(response);
  }

  private handleChunk(chunk: string): void {
    // Some ELM327 clones emit unsolicited bytes (status text, keep-alive noise)
    // while no command is in flight. Drop them — and clear any residue — so the
    // chatter cannot bleed into the next command's response.
    if (!this.responseResolve) {
      this.buffer = "";
      return;
    }
    this.buffer += chunk;

    // ELM327 terminates every response with the '>' prompt.
    if (this.buffer.includes(">")) {
      this.settle(this.buffer);
      return;
    }

    // Soft resolve: some clones omit the '>' prompt. Once a complete line has
    // arrived and the stream goes quiet, resolve with what we have. The window
    // is deliberately long (well under any command timeout) so that slow
    // multi-frame replies — VIN (0902), DTC lists — are not truncated when
    // their frames arrive with gaps between BLE notifications.
    if (this.quietTimer) clearTimeout(this.quietTimer);
    this.quietTimer = setTimeout(() => {
      if (
        this.responseResolve &&
        /[\r\n]/.test(this.buffer) &&
        this.buffer.trim().length > 0
      ) {
        this.settle(this.buffer);
      }
    }, SOFT_RESOLVE_QUIET_MS);
  }

  async sendCommand(cmd: string, timeoutMs = 3000): Promise<string> {
    if (this.closed) throw new ELMError("Adapter disconnected");
    if (this.responseResolve) {
      return Promise.reject(new ELMError("Command already in flight"));
    }
    return new Promise<string>((resolve, reject) => {
      // Start from a clean buffer so any stray chatter that slipped in cannot
      // contaminate this command's response.
      this.buffer = "";
      this.responseResolve = resolve;
      this.responseReject = reject;
      this.responseTimer = setTimeout(() => {
        this.responseResolve = null;
        this.responseReject = null;
        this.buffer = "";
        this.clearTimers();
        reject(new ELMError(`Timeout waiting for response to "${cmd}"`));
      }, timeoutMs);
      this.transport.send(cmd + "\r").catch((err) => {
        this.clearTimers();
        this.responseResolve = null;
        this.responseReject = null;
        reject(err);
      });
    });
  }

  /**
   * Perform the full ELM327 initialisation sequence.
   * Returns the firmware version string from ATZ.
   */
  async initialize(): Promise<string> {
    // ATD — restore factory defaults before the hard reset. This unsticks
    // adapters that have stale settings from a previous session. Non-fatal:
    // some clones respond "?" or time out; we proceed regardless.
    await this.sendCommand("ATD", 1500).catch(() => {});

    // Single-characteristic HM-10 / FFE0+FFE1 clones are picky about the GATT
    // write mode and some swallow the first command. The adaptive handshake
    // flushes the link, then tries ATZ in the preferred mode and, on failure,
    // the alternate write mode — leaving whichever works selected.
    const { response: atz } = await probeAtzReset(
      {
        getWriteWithoutResponse: () =>
          this.transport.getWriteWithoutResponse?.() ?? false,
        setWriteWithoutResponse: (v) =>
          this.transport.setWriteWithoutResponse?.(v),
        flush: async () => {
          await this.transport.flush?.();
        },
        sendReset: (timeoutMs) => this.sendCommand("ATZ", timeoutMs),
      },
      { timeoutMs: 6000 }
    );
    await this.sendCommand("ATE0");
    await this.sendCommand("ATL0");
    await this.sendCommand("ATS0");
    await this.sendCommand("ATH0");
    await this.sendCommand("ATSP0");
    // ATAT2 — aggressive adaptive timing. The adapter learns the ECU's typical
    // response latency and trims its wait window, speeding up live PID polling.
    // Non-fatal: older clones may respond "?" and we continue without it.
    await this.sendCommand("ATAT2", 1500).catch(() => {});
    const version = atz.replace(/[>\r\n]/g, "").trim();
    return version || "ELM327";
  }

  /**
   * Ping the adapter with an ATI (identify) command and return the round-trip
   * time in milliseconds. Throws if the adapter does not respond or a command
   * is already in flight.
   */
  async ping(timeoutMs = 3000): Promise<number> {
    const start = Date.now();
    await this.sendCommand("ATI", timeoutMs);
    return Date.now() - start;
  }

  /** Read a single OBD PID. Returns parsed bytes and the cleaned raw hex string. */
  async readPID(mode: number, pid: number): Promise<{ bytes: number[]; raw: string }> {
    const cmd = mode.toString(16).padStart(2, "0") + pid.toString(16).padStart(2, "0");
    try {
      const response = await this.sendCommand(cmd, 2000);
      if (/NO\s*DATA|UNABLE|ERROR|\?/i.test(response)) {
        return { bytes: [], raw: "NO DATA" };
      }
      const clean = response.replace(/[\r\n>]/g, "").trim().toUpperCase();
      return { bytes: extractDataBytes(response, mode, pid), raw: clean };
    } catch {
      return { bytes: [], raw: "ERR" };
    }
  }

  /**
   * Poll all supported live-data PIDs and return parsed values plus raw hex strings.
   * Any PID that fails or returns no data is omitted from `data` but its raw string
   * is still recorded in `rawHex` (as "NO DATA").
   */
  async readLiveData(): Promise<LivePIDResult> {
    const data: LivePIDData = {};
    const rawHex: Partial<Record<keyof LivePIDData, string>> = {};

    const rpm = await this.readPID(PIDS.RPM.mode, PIDS.RPM.pid);
    rawHex.rpm = rpm.raw;
    if (rpm.bytes.length >= 2) data.rpm = parseRPM(rpm.bytes);

    const speed = await this.readPID(PIDS.SPEED.mode, PIDS.SPEED.pid);
    rawHex.speed = speed.raw;
    if (speed.bytes.length >= 1) data.speed = parseSpeed(speed.bytes);

    const coolant = await this.readPID(PIDS.COOLANT_TEMP.mode, PIDS.COOLANT_TEMP.pid);
    rawHex.coolantTemp = coolant.raw;
    if (coolant.bytes.length >= 1) data.coolantTemp = parseCoolantTemp(coolant.bytes);

    const throttle = await this.readPID(PIDS.THROTTLE_POS.mode, PIDS.THROTTLE_POS.pid);
    rawHex.throttlePosition = throttle.raw;
    if (throttle.bytes.length >= 1) data.throttlePosition = parseThrottlePos(throttle.bytes);

    const load = await this.readPID(PIDS.ENGINE_LOAD.mode, PIDS.ENGINE_LOAD.pid);
    rawHex.engineLoad = load.raw;
    if (load.bytes.length >= 1) data.engineLoad = parseEngineLoad(load.bytes);

    const map = await this.readPID(PIDS.INTAKE_MAP.mode, PIDS.INTAKE_MAP.pid);
    rawHex.intakeManifoldPressure = map.raw;
    if (map.bytes.length >= 1) data.intakeManifoldPressure = parseMAP(map.bytes);

    const maf = await this.readPID(PIDS.MAF_AIRFLOW.mode, PIDS.MAF_AIRFLOW.pid);
    rawHex.airflowRate = maf.raw;
    if (maf.bytes.length >= 2) data.airflowRate = parseMAF(maf.bytes);

    const timing = await this.readPID(PIDS.TIMING_ADVANCE.mode, PIDS.TIMING_ADVANCE.pid);
    rawHex.timingAdvance = timing.raw;
    if (timing.bytes.length >= 1) data.timingAdvance = parseTimingAdvance(timing.bytes);

    const iat = await this.readPID(PIDS.INTAKE_AIR_TEMP.mode, PIDS.INTAKE_AIR_TEMP.pid);
    rawHex.intakeAirTemp = iat.raw;
    if (iat.bytes.length >= 1) data.intakeAirTemp = parseIntakeAirTemp(iat.bytes);

    const stft = await this.readPID(PIDS.STFT_B1.mode, PIDS.STFT_B1.pid);
    rawHex.fuelTrimShortTerm = stft.raw;
    if (stft.bytes.length >= 1) data.fuelTrimShortTerm = parseSTFT(stft.bytes);

    const ltft = await this.readPID(PIDS.LTFT_B1.mode, PIDS.LTFT_B1.pid);
    rawHex.fuelTrimLongTerm = ltft.raw;
    if (ltft.bytes.length >= 1) data.fuelTrimLongTerm = parseLTFT(ltft.bytes);

    const voltage = await this.readPID(PIDS.CONTROL_MODULE_VOLTAGE.mode, PIDS.CONTROL_MODULE_VOLTAGE.pid);
    rawHex.batteryVoltage = voltage.raw;
    if (voltage.bytes.length >= 2) data.batteryVoltage = parseControlModuleVoltage(voltage.bytes);

    const o2 = await this.readPID(PIDS.O2_SENSOR_B1S1_VOLTAGE.mode, PIDS.O2_SENSOR_B1S1_VOLTAGE.pid);
    rawHex.oxygenSensor = o2.raw;
    if (o2.bytes.length >= 1) data.oxygenSensor = parseO2Voltage(o2.bytes);

    const oil = await this.readPID(PIDS.OIL_TEMP.mode, PIDS.OIL_TEMP.pid);
    rawHex.oilTemp = oil.raw;
    if (oil.bytes.length >= 1) data.oilTemp = parseOilTemp(oil.bytes);

    return { data, rawHex };
  }

  /** Read stored DTCs (mode 03). Returns array of DTC strings like "P0300". */
  async readStoredDTCs(): Promise<string[]> {
      const raw = await this.sendCommand("03", 5000);
      if (/UNABLE|ERROR|\?/i.test(raw)) throw new ELMError("Stored fault scan failed");
      if (/NO\s*DATA/i.test(raw)) throw new ELMError("Stored fault scan returned no data");
      if (!/(?:^|[\r\n :])43[0-9a-f\s]/i.test(raw)) throw new ELMError("Malformed stored fault response");
      return parseDTCResponse(raw);
  }

  /** Read pending DTCs (mode 07). Returns array of DTC strings. */
  async readPendingDTCs(): Promise<string[]> {
      const raw = await this.sendCommand("07", 5000);
      if (/UNABLE|ERROR|\?/i.test(raw)) throw new ELMError("Pending fault scan failed");
      if (/NO\s*DATA/i.test(raw)) throw new ELMError("Pending fault scan returned no data");
      if (!/(?:^|[\r\n :])47[0-9a-f\s]/i.test(raw)) throw new ELMError("Malformed pending fault response");
      return parseDTCResponse(raw);
  }

  disconnect(): void {
    this.closed = true;
    const reject = this.responseReject;
    this.responseResolve = null;
    this.responseReject = null;
    this.clearTimers();
    reject?.(new ELMError("Adapter disconnected"));
    this.transport.disconnect?.();
  }
}
