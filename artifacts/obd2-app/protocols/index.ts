export * from "./vag";
export * from "./vagProtocol";
export * from "./bmw";

export type ProtocolName = "ISO 15765-4 CAN (11/500)" | "ISO 14230-4 KWP (5 baud)" | "ISO 14229 UDS" | "SAE J1850 PWM" | "SAE J1850 VPW" | "ISO 9141-2";

export interface ProtocolDetectionStep {
  id: string;
  text: string;
  status: "pending" | "running" | "done" | "error";
}

export function buildProtocolSteps(adapterName: string): ProtocolDetectionStep[] {
  return [
    { id: "connect", text: `Adapter connected (${adapterName})`, status: "pending" },
    { id: "reset", text: "ATZ — Reset controller", status: "pending" },
    { id: "elm", text: "ELM327 version check", status: "pending" },
    { id: "headers", text: "ATAL / ATSH — Configure headers", status: "pending" },
    { id: "protocol", text: "ATSP0 — Auto-detect protocol", status: "pending" },
    { id: "bus_init", text: "BUS INIT — Establishing link", status: "pending" },
    { id: "protocol_result", text: "Protocol detection result", status: "pending" },
    { id: "ecu_count", text: "Querying available ECUs", status: "pending" },
  ];
}

export function getManufacturerProtocol(manufacturer: "VAG" | "BMW" | "generic", year: string): ProtocolName {
  const y = parseInt(year, 10);
  if (manufacturer === "VAG") {
    return y >= 2004 ? "ISO 15765-4 CAN (11/500)" : "ISO 14230-4 KWP (5 baud)";
  }
  if (manufacturer === "BMW") {
    return y >= 2007 ? "ISO 14229 UDS" : "ISO 15765-4 CAN (11/500)";
  }
  return "ISO 15765-4 CAN (11/500)";
}
