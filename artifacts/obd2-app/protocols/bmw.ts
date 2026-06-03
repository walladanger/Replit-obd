export interface BmwEcu {
  address: string;
  name: string;
  shortName: string;
  system: string;
}

export interface StatusValueDef {
  id: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  warningThreshold?: number;
  criticalThreshold?: number;
  decimalPlaces?: number;
}

export interface StatusGroupDef {
  groupId: string;
  label: string;
  fields: [StatusValueDef, StatusValueDef, StatusValueDef, StatusValueDef];
}

export interface BmwFaultCode {
  hexCode: string;
  description: string;
  system: string;
  severity: "critical" | "warning" | "info";
}

export const BMW_ECUS: BmwEcu[] = [
  { address: "0x12", name: "Digital Motor Electronics", shortName: "DME", system: "Powertrain" },
  { address: "0x18", name: "Electronic Gear Selection", shortName: "EGS", system: "Powertrain" },
  { address: "0x34", name: "Dynamic Stability Control", shortName: "DSC", system: "Chassis" },
  { address: "0x60", name: "Advanced Crash Safety", shortName: "ACSM", system: "Safety" },
  { address: "0x62", name: "Footwell Module", shortName: "FRM", system: "Body" },
  { address: "0x14", name: "Integrated HVAC", shortName: "IHK", system: "Body" },
  { address: "0x6F", name: "Electric Power Steering", shortName: "EPS", system: "Chassis" },
  { address: "0x80", name: "Instrument Cluster", shortName: "KOMBI", system: "Body" },
  { address: "0x00", name: "Car Access System", shortName: "CAS", system: "Security" },
  { address: "0x0A", name: "Door Module Driver", shortName: "TM-F", system: "Body" },
];

export const BMW_STATUS_GROUPS: Record<string, StatusGroupDef[]> = {
  "0x12": [
    {
      groupId: "DME_01",
      label: "Engine Temperatures",
      fields: [
        { id: "coolant", label: "Coolant Temp", unit: "°C", min: -20, max: 130, warningThreshold: 100, criticalThreshold: 118 },
        { id: "oil_temp", label: "Engine Oil Temp", unit: "°C", min: -20, max: 160, warningThreshold: 140, criticalThreshold: 155 },
        { id: "intake_temp", label: "Intake Air Temp", unit: "°C", min: -40, max: 80, warningThreshold: 65 },
        { id: "exh_temp", label: "Exhaust Gas Temp", unit: "°C", min: 200, max: 1000, warningThreshold: 850, criticalThreshold: 950 },
      ],
    },
    {
      groupId: "DME_02",
      label: "Engine Performance",
      fields: [
        { id: "rpm", label: "Engine Speed", unit: "RPM", min: 0, max: 7500, warningThreshold: 6000, criticalThreshold: 7000 },
        { id: "torque", label: "Engine Torque", unit: "Nm", min: 0, max: 500, warningThreshold: 420 },
        { id: "vanos_in", label: "VANOS Intake", unit: "°", min: 0, max: 50, decimalPlaces: 1 },
        { id: "vanos_ex", label: "VANOS Exhaust", unit: "°", min: 0, max: 50, decimalPlaces: 1 },
      ],
    },
    {
      groupId: "DME_03",
      label: "Fuel & Lambda",
      fields: [
        { id: "lambda_b1", label: "Lambda B1 S1", unit: "λ", min: 0.7, max: 1.3, decimalPlaces: 3 },
        { id: "lambda_b2", label: "Lambda B2 S1", unit: "λ", min: 0.7, max: 1.3, decimalPlaces: 3 },
        { id: "lt_trim_b1", label: "LT Trim B1", unit: "%", min: -25, max: 25, warningThreshold: 15, criticalThreshold: 20, decimalPlaces: 1 },
        { id: "lt_trim_b2", label: "LT Trim B2", unit: "%", min: -25, max: 25, warningThreshold: 15, criticalThreshold: 20, decimalPlaces: 1 },
      ],
    },
    {
      groupId: "DME_04",
      label: "Pressure & Voltage",
      fields: [
        { id: "boost", label: "Boost Pressure", unit: "mbar", min: 800, max: 2500, warningThreshold: 2200, criticalThreshold: 2400 },
        { id: "rail_press", label: "Rail Pressure", unit: "bar", min: 50, max: 200, warningThreshold: 180, decimalPlaces: 1 },
        { id: "battery", label: "Battery Voltage", unit: "V", min: 10, max: 16, warningThreshold: 14.5, decimalPlaces: 1 },
        { id: "oil_press", label: "Oil Pressure", unit: "bar", min: 0, max: 6, warningThreshold: 1.0, decimalPlaces: 2 },
      ],
    },
  ],
  "0x18": [
    {
      groupId: "EGS_01",
      label: "Gearbox Status",
      fields: [
        { id: "turbine_speed", label: "Turbine Speed", unit: "RPM", min: 0, max: 7000 },
        { id: "output_speed", label: "Output Speed", unit: "RPM", min: 0, max: 6000 },
        { id: "atf_temp", label: "ATF Temp", unit: "°C", min: -40, max: 150, warningThreshold: 120, criticalThreshold: 140 },
        { id: "gear", label: "Current Gear", unit: "", min: 0, max: 8 },
      ],
    },
  ],
  "0x34": [
    {
      groupId: "DSC_01",
      label: "Wheel Speeds",
      fields: [
        { id: "spd_fl", label: "Speed FL", unit: "km/h", min: 0, max: 280 },
        { id: "spd_fr", label: "Speed FR", unit: "km/h", min: 0, max: 280 },
        { id: "spd_rl", label: "Speed RL", unit: "km/h", min: 0, max: 280 },
        { id: "spd_rr", label: "Speed RR", unit: "km/h", min: 0, max: 280 },
      ],
    },
    {
      groupId: "DSC_02",
      label: "Dynamics",
      fields: [
        { id: "lat_accel", label: "Lateral Accel", unit: "m/s²", min: -15, max: 15, decimalPlaces: 2 },
        { id: "long_accel", label: "Longitudinal Accel", unit: "m/s²", min: -15, max: 15, decimalPlaces: 2 },
        { id: "yaw_rate", label: "Yaw Rate", unit: "°/s", min: -90, max: 90, decimalPlaces: 1 },
        { id: "steering_angle", label: "Steering Angle", unit: "°", min: -720, max: 720 },
      ],
    },
  ],
};

export const BMW_FAULT_CODES: BmwFaultCode[] = [
  { hexCode: "29CD", description: "Camshaft Sensor (Bank 1): Plausibility Fault", system: "Timing", severity: "critical" },
  { hexCode: "29D0", description: "Camshaft Sensor (Bank 2): Plausibility Fault", system: "Timing", severity: "critical" },
  { hexCode: "2A67", description: "VANOS Intake (Bank 1): Actuation Fault", system: "Valvetrain", severity: "critical" },
  { hexCode: "2A68", description: "VANOS Exhaust (Bank 1): Actuation Fault", system: "Valvetrain", severity: "warning" },
  { hexCode: "2A82", description: "Oxygen Sensor B1 S1: Signal Fault", system: "Emission", severity: "warning" },
  { hexCode: "2A87", description: "Oxygen Sensor B2 S1: Signal Fault", system: "Emission", severity: "warning" },
  { hexCode: "2A9E", description: "Catalytic Converter B1: Efficiency Below Threshold", system: "Emission", severity: "warning" },
  { hexCode: "2AA0", description: "Catalytic Converter B2: Efficiency Below Threshold", system: "Emission", severity: "warning" },
  { hexCode: "2AAE", description: "Fuel Injector Cyl 1: Malfunction", system: "Fuel System", severity: "critical" },
  { hexCode: "2AAF", description: "Fuel Injector Cyl 2: Malfunction", system: "Fuel System", severity: "critical" },
  { hexCode: "2B1A", description: "High-Pressure Fuel Pump: Pressure Too Low", system: "Fuel System", severity: "critical" },
  { hexCode: "2BD6", description: "Throttle Valve Actuator: Position Sensor Fault", system: "Throttle", severity: "critical" },
  { hexCode: "2BE7", description: "Charge Air Temperature: Plausibility Fault", system: "Turbocharger", severity: "warning" },
  { hexCode: "2BEF", description: "Wastegate Valve: Duty Cycle Deviation", system: "Turbocharger", severity: "warning" },
  { hexCode: "2C08", description: "CAN Message Timeout: DSC Controller", system: "Network", severity: "info" },
  { hexCode: "2C1F", description: "Terminal 30: Voltage Too Low", system: "Electrical", severity: "warning" },
];

export function getBmwFaultByHex(hexCode: string): BmwFaultCode | undefined {
  return BMW_FAULT_CODES.find((f) => f.hexCode.toUpperCase() === hexCode.toUpperCase());
}
