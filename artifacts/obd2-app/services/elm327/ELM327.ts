import { ITransport, ELMError } from "./types";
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

export class ELM327 {
  private buffer = "";
  private dataListener: ((chunk: string) => void) | null = null;
  private responseResolve: ((value: string) => void) | null = null;
  private responseReject: ((err: Error) => void) | null = null;
  private responseTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly transport: ITransport) {
    this.transport.onData((chunk) => this.handleChunk(chunk));
  }

  private handleChunk(chunk: string): void {
    this.buffer += chunk;
    if (this.buffer.includes(">") && this.responseResolve) {
      const response = this.buffer;
      this.buffer = "";
      if (this.responseTimer) {
        clearTimeout(this.responseTimer);
        this.responseTimer = null;
      }
      const resolve = this.responseResolve;
      this.responseResolve = null;
      this.responseReject = null;
      resolve(response);
    }
  }

  async sendCommand(cmd: string, timeoutMs = 3000): Promise<string> {
    if (this.responseResolve) {
      return Promise.reject(new ELMError("Command already in flight"));
    }
    return new Promise<string>((resolve, reject) => {
      this.responseResolve = resolve;
      this.responseReject = reject;
      this.responseTimer = setTimeout(() => {
        this.responseResolve = null;
        this.responseReject = null;
        this.buffer = "";
        reject(new ELMError(`Timeout waiting for response to "${cmd}"`));
      }, timeoutMs);
      this.transport.send(cmd + "\r").catch((err) => {
        if (this.responseTimer) clearTimeout(this.responseTimer);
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
    const atz = await this.sendCommand("ATZ", 6000);
    await this.sendCommand("ATE0");
    await this.sendCommand("ATL0");
    await this.sendCommand("ATS0");
    await this.sendCommand("ATH0");
    await this.sendCommand("ATSP0");
    const version = atz.replace(/[>\r\n]/g, "").trim();
    return version || "ELM327";
  }

  /** Read a single OBD PID. Returns raw bytes or [] on error/no-data. */
  async readPID(mode: number, pid: number): Promise<number[]> {
    const cmd = mode.toString(16).padStart(2, "0") + pid.toString(16).padStart(2, "0");
    try {
      const raw = await this.sendCommand(cmd, 2000);
      if (/NO\s*DATA|UNABLE|ERROR|\?/i.test(raw)) return [];
      return extractDataBytes(raw, mode, pid);
    } catch {
      return [];
    }
  }

  /**
   * Poll all supported live-data PIDs and return parsed values.
   * Any PID that fails or returns no data is simply omitted from the result.
   */
  async readLiveData(): Promise<LivePIDData> {
    const data: LivePIDData = {};

    const rpm = await this.readPID(PIDS.RPM.mode, PIDS.RPM.pid);
    if (rpm.length >= 2) data.rpm = parseRPM(rpm);

    const speed = await this.readPID(PIDS.SPEED.mode, PIDS.SPEED.pid);
    if (speed.length >= 1) data.speed = parseSpeed(speed);

    const coolant = await this.readPID(PIDS.COOLANT_TEMP.mode, PIDS.COOLANT_TEMP.pid);
    if (coolant.length >= 1) data.coolantTemp = parseCoolantTemp(coolant);

    const throttle = await this.readPID(PIDS.THROTTLE_POS.mode, PIDS.THROTTLE_POS.pid);
    if (throttle.length >= 1) data.throttlePosition = parseThrottlePos(throttle);

    const load = await this.readPID(PIDS.ENGINE_LOAD.mode, PIDS.ENGINE_LOAD.pid);
    if (load.length >= 1) data.engineLoad = parseEngineLoad(load);

    const map = await this.readPID(PIDS.INTAKE_MAP.mode, PIDS.INTAKE_MAP.pid);
    if (map.length >= 1) data.intakeManifoldPressure = parseMAP(map);

    const maf = await this.readPID(PIDS.MAF_AIRFLOW.mode, PIDS.MAF_AIRFLOW.pid);
    if (maf.length >= 2) data.airflowRate = parseMAF(maf);

    const timing = await this.readPID(PIDS.TIMING_ADVANCE.mode, PIDS.TIMING_ADVANCE.pid);
    if (timing.length >= 1) data.timingAdvance = parseTimingAdvance(timing);

    const iat = await this.readPID(PIDS.INTAKE_AIR_TEMP.mode, PIDS.INTAKE_AIR_TEMP.pid);
    if (iat.length >= 1) data.intakeAirTemp = parseIntakeAirTemp(iat);

    const stft = await this.readPID(PIDS.STFT_B1.mode, PIDS.STFT_B1.pid);
    if (stft.length >= 1) data.fuelTrimShortTerm = parseSTFT(stft);

    const ltft = await this.readPID(PIDS.LTFT_B1.mode, PIDS.LTFT_B1.pid);
    if (ltft.length >= 1) data.fuelTrimLongTerm = parseLTFT(ltft);

    const voltage = await this.readPID(PIDS.CONTROL_MODULE_VOLTAGE.mode, PIDS.CONTROL_MODULE_VOLTAGE.pid);
    if (voltage.length >= 2) data.batteryVoltage = parseControlModuleVoltage(voltage);

    const o2 = await this.readPID(PIDS.O2_SENSOR_B1S1_VOLTAGE.mode, PIDS.O2_SENSOR_B1S1_VOLTAGE.pid);
    if (o2.length >= 1) data.oxygenSensor = parseO2Voltage(o2);

    const oil = await this.readPID(PIDS.OIL_TEMP.mode, PIDS.OIL_TEMP.pid);
    if (oil.length >= 1) data.oilTemp = parseOilTemp(oil);

    return data;
  }

  /** Read stored DTCs (mode 03). Returns array of DTC strings like "P0300". */
  async readStoredDTCs(): Promise<string[]> {
    try {
      const raw = await this.sendCommand("03", 5000);
      if (/NO\s*DATA|UNABLE|ERROR|\?/i.test(raw)) return [];
      return parseDTCResponse(raw);
    } catch {
      return [];
    }
  }

  /** Read pending DTCs (mode 07). Returns array of DTC strings. */
  async readPendingDTCs(): Promise<string[]> {
    try {
      const raw = await this.sendCommand("07", 5000);
      if (/NO\s*DATA|UNABLE|ERROR|\?/i.test(raw)) return [];
      return parseDTCResponse(raw);
    } catch {
      return [];
    }
  }

  disconnect(): void {
    if (this.responseTimer) {
      clearTimeout(this.responseTimer);
      this.responseTimer = null;
    }
    this.responseResolve = null;
    this.responseReject = null;
    this.buffer = "";
    this.transport.disconnect();
  }
}
