// Low-level ELM327 AT command constants and string parsers.
// Used by the Web Bluetooth transport path (services/webBluetooth.ts via OBDContext),
// which works with raw command/response strings rather than the ELM327 class.

// ELM327 AT command constants
export const AT = {
  SET_DEFAULTS: "ATD",
  RESET: "ATZ",
  ECHO_OFF: "ATE0",
  LINEFEEDS_OFF: "ATL0",
  SPACES_OFF: "ATS0",
  HEADERS_OFF: "ATH0",
  AUTO_PROTOCOL: "ATSP0",
  /** Aggressive adaptive timing — adapter shortens its ECU wait window when
   *  responses arrive quickly, noticeably speeding up live PID polling. */
  ADAPTIVE_TIMING: "ATAT2",
  READ_VOLTAGE: "ATRV",
  VERSION: "ATI",
} as const;

// Standard OBD-II PIDs (Mode 01)
export const PID = {
  RPM: "010C",
  SPEED: "010D",
  COOLANT_TEMP: "0105",
  ENGINE_LOAD: "0104",
  THROTTLE: "0111",
  FUEL_LEVEL: "012F",
  INTAKE_TEMP: "010F",
  TIMING_ADVANCE: "010E",
  FUEL_TRIM_SHORT: "0106",
  FUEL_TRIM_LONG: "0107",
  INTAKE_MAP: "010B",
  MAF: "0110",
  MODULE_VOLTAGE: "0142",
  OIL_TEMP: "015C",
  OXYGEN_SENSOR: "0114",
} as const;

// Ordered poll list for live streaming (prioritised by importance)
export const LIVE_POLL_SEQUENCE = [
  PID.RPM,
  PID.SPEED,
  PID.COOLANT_TEMP,
  PID.ENGINE_LOAD,
  PID.THROTTLE,
  PID.MODULE_VOLTAGE,
  PID.INTAKE_TEMP,
  PID.FUEL_TRIM_SHORT,
  PID.FUEL_TRIM_LONG,
  PID.INTAKE_MAP,
  PID.MAF,
  PID.OIL_TEMP,
] as const;

/**
 * Parse a single OBD PID response string into a numeric value.
 * Returns null if the response indicates NO DATA or parse failure.
 */
export function parsePID(pid: string, response: string): number | null {
  const clean = response.replace(/[\s>]/g, "").toUpperCase();
  if (/NODATA|UNABLETOCONNECT|ERROR|BUSERROR|\?/.test(clean)) return null;

  // Mode 01 response is mode+0x40 = 0x41 prefix
  const pidUpper = pid.toUpperCase();
  // Response prefix: e.g. 010C → 410C
  const prefix = "4" + pidUpper.slice(1, 4);
  const idx = clean.indexOf(prefix);
  if (idx === -1) return null;

  const dataHex = clean.slice(idx + prefix.length);
  const bytes = dataHex.match(/.{2}/g)?.map((b) => parseInt(b, 16)) ?? [];
  if (!bytes.length || bytes.some(isNaN)) return null;

  switch (pidUpper) {
    case "010C": return ((bytes[0] << 8) | bytes[1]) / 4;               // RPM
    case "010D": return bytes[0];                                         // km/h
    case "0105": return bytes[0] - 40;                                   // °C
    case "0104": return Math.round((bytes[0] * 100) / 255);              // %
    case "0111": return Math.round((bytes[0] * 100) / 255);              // %
    case "012F": return Math.round((bytes[0] * 100) / 255);              // %
    case "010F": return bytes[0] - 40;                                   // °C
    case "010E": return bytes[0] / 2 - 64;                              // °
    case "0106": return bytes[0] - 128;                                  // %
    case "0107": return bytes[0] - 128;                                  // %
    case "010B": return bytes[0];                                         // kPa
    case "0110": return ((bytes[0] << 8) | bytes[1]) / 100;             // g/s
    case "0142": return ((bytes[0] << 8) | bytes[1]) / 1000;            // V
    case "015C": return bytes[0] - 40;                                   // °C
    case "0114": return bytes[1] / 200;                                  // V (O2)
    default: return null;
  }
}

/**
 * Parse a Mode 03 (stored DTCs) response.
 * Returns an array of DTC strings like "P0300", "C0100", etc.
 */
export function parseDTCs(response: string): string[] {
  const clean = response.replace(/[\s>]/g, "").toUpperCase();
  if (/NODATA|ERROR/.test(clean) || clean === "") return [];

  // Mode 03 response starts with "43"
  const idx = clean.indexOf("43");
  if (idx === -1) return [];

  const afterMode = clean.slice(idx + 2);
  // First byte after "43" is DTC count on some adapters, skip if it looks like a count
  const pairs = afterMode.match(/.{4}/g) ?? [];

  return pairs
    .map(decodeDTCPair)
    .filter((c): c is string => c !== null && c !== "P0000");
}

function decodeDTCPair(fourHex: string): string | null {
  if (fourHex === "0000") return null;
  const b1 = parseInt(fourHex.slice(0, 2), 16);
  const b2 = parseInt(fourHex.slice(2, 4), 16);
  if (isNaN(b1) || isNaN(b2)) return null;

  const typeIndex = (b1 & 0xc0) >> 6;
  const prefix = ["P", "C", "B", "U"][typeIndex];
  const digits = ((b1 & 0x3f) * 256 + b2)
    .toString(16)
    .toUpperCase()
    .padStart(4, "0");
  return `${prefix}${digits}`;
}

/**
 * Parse the adapter voltage from ATRV response ("12.6V" → 12.6)
 */
export function parseVoltage(response: string): number | null {
  const match = response.match(/([\d.]+)\s*[Vv]/);
  return match ? parseFloat(match[1]) : null;
}

/**
 * Extract ELM version string from ATZ/ATI response
 */
export function parseElmVersion(response: string): string {
  const match = response.match(/ELM327\s*v?[\d.]+/i);
  return match ? match[0].trim() : "ELM327";
}
