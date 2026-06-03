export const PIDS = {
  ENGINE_LOAD:              { mode: 0x01, pid: 0x04, bytes: 1 },
  COOLANT_TEMP:             { mode: 0x01, pid: 0x05, bytes: 1 },
  STFT_B1:                  { mode: 0x01, pid: 0x06, bytes: 1 },
  LTFT_B1:                  { mode: 0x01, pid: 0x07, bytes: 1 },
  INTAKE_MAP:               { mode: 0x01, pid: 0x0B, bytes: 1 },
  RPM:                      { mode: 0x01, pid: 0x0C, bytes: 2 },
  SPEED:                    { mode: 0x01, pid: 0x0D, bytes: 1 },
  TIMING_ADVANCE:           { mode: 0x01, pid: 0x0E, bytes: 1 },
  INTAKE_AIR_TEMP:          { mode: 0x01, pid: 0x0F, bytes: 1 },
  MAF_AIRFLOW:              { mode: 0x01, pid: 0x10, bytes: 2 },
  THROTTLE_POS:             { mode: 0x01, pid: 0x11, bytes: 1 },
  O2_SENSOR_B1S1_VOLTAGE:   { mode: 0x01, pid: 0x14, bytes: 2 },
  CONTROL_MODULE_VOLTAGE:   { mode: 0x01, pid: 0x42, bytes: 2 },
  OIL_TEMP:                 { mode: 0x01, pid: 0x5C, bytes: 1 },
} as const;

export type PidKey = keyof typeof PIDS;

/**
 * Extract data bytes from an ELM327 PID response (ATH0, ATS0 mode).
 * Response format: "410C0FA0" → [0x0F, 0xA0]
 * Returns empty array when PID is unsupported or response is invalid.
 */
export function extractDataBytes(response: string, mode: number, pid: number): number[] {
  const clean = response.replace(/\s+/g, "").toUpperCase();
  const responseByte = (mode + 0x40).toString(16).padStart(2, "0").toUpperCase();
  const pidByte = pid.toString(16).padStart(2, "0").toUpperCase();
  const prefix = responseByte + pidByte;
  const idx = clean.indexOf(prefix);
  if (idx === -1) return [];
  const dataHex = clean.substring(idx + prefix.length);
  const bytes: number[] = [];
  for (let i = 0; i + 1 < dataHex.length; i += 2) {
    const byte = parseInt(dataHex.substr(i, 2), 16);
    if (isNaN(byte)) break;
    bytes.push(byte);
  }
  return bytes;
}

export function parseRPM(bytes: number[]): number {
  return ((bytes[0] * 256) + bytes[1]) / 4;
}

export function parseSpeed(bytes: number[]): number {
  return bytes[0];
}

export function parseCoolantTemp(bytes: number[]): number {
  return bytes[0] - 40;
}

export function parseThrottlePos(bytes: number[]): number {
  return (bytes[0] / 255) * 100;
}

export function parseEngineLoad(bytes: number[]): number {
  return (bytes[0] / 255) * 100;
}

export function parseMAP(bytes: number[]): number {
  return bytes[0];
}

export function parseMAF(bytes: number[]): number {
  return ((bytes[0] * 256) + bytes[1]) / 100;
}

export function parseTimingAdvance(bytes: number[]): number {
  return bytes[0] / 2 - 64;
}

export function parseIntakeAirTemp(bytes: number[]): number {
  return bytes[0] - 40;
}

export function parseSTFT(bytes: number[]): number {
  return (bytes[0] - 128) / 1.28;
}

export function parseLTFT(bytes: number[]): number {
  return (bytes[0] - 128) / 1.28;
}

export function parseControlModuleVoltage(bytes: number[]): number {
  return ((bytes[0] * 256) + bytes[1]) / 1000;
}

export function parseO2Voltage(bytes: number[]): number {
  return bytes[0] * 0.005;
}

export function parseOilTemp(bytes: number[]): number {
  return bytes[0] - 40;
}

/**
 * Decode a DTC from two consecutive bytes per SAE J1979.
 * Example: [0x01, 0x71] → "P0171"
 */
export function decodeDTC(a: number, b: number): string {
  const systemMap = ["P", "C", "B", "U"];
  const system = systemMap[(a >> 6) & 0x03];
  const d1 = (a >> 4) & 0x03;
  const d2 = (a & 0x0F).toString(16).toUpperCase();
  const d3 = ((b >> 4) & 0x0F).toString(16).toUpperCase();
  const d4 = (b & 0x0F).toString(16).toUpperCase();
  return `${system}${d1}${d2}${d3}${d4}`;
}

/**
 * Parse mode 03/07 DTC response bytes into an array of DTC strings.
 * Response: "4301036100000000" → [P0361]
 */
export function parseDTCResponse(response: string): string[] {
  const clean = response.replace(/\s+/g, "").toUpperCase();
  const dtcs: string[] = [];

  let dataStart = -1;
  if (clean.startsWith("43")) dataStart = 4;
  else if (clean.startsWith("47")) dataStart = 4;
  else {
    const idx43 = clean.indexOf("43");
    const idx47 = clean.indexOf("47");
    const idx = idx43 !== -1 ? idx43 : idx47;
    if (idx === -1) return [];
    dataStart = idx + 4;
  }

  for (let i = dataStart; i + 3 < clean.length; i += 4) {
    const a = parseInt(clean.substr(i, 2), 16);
    const b = parseInt(clean.substr(i + 2, 2), 16);
    if (isNaN(a) || isNaN(b)) break;
    if (a === 0 && b === 0) continue;
    dtcs.push(decodeDTC(a, b));
  }

  return dtcs;
}
