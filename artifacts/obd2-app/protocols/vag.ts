export interface VagEcu {
  address: string;
  name: string;
  shortName: string;
  system: string;
}

export interface MeasuringBlockField {
  label: string;
  unit: string;
  min: number;
  max: number;
  warningThreshold?: number;
  criticalThreshold?: number;
  decimalPlaces?: number;
}

export interface MeasuringBlockDef {
  groupId: number;
  label: string;
  fields: [MeasuringBlockField, MeasuringBlockField, MeasuringBlockField, MeasuringBlockField];
}

export interface VagFaultCode {
  vagAddress: number;
  saeCode: string;
  description: string;
  system: string;
  severity: "critical" | "warning" | "info";
}

export const VAG_ECUS: VagEcu[] = [
  { address: "01", name: "Engine Control Module", shortName: "ECM", system: "Powertrain" },
  { address: "02", name: "Transmission Control", shortName: "TCM", system: "Powertrain" },
  { address: "03", name: "ABS / ESP Brakes", shortName: "ABS", system: "Chassis" },
  { address: "08", name: "HVAC Climate Control", shortName: "HVAC", system: "Body" },
  { address: "09", name: "Central Electronics", shortName: "CEM", system: "Body" },
  { address: "15", name: "Airbag / SRS", shortName: "SRS", system: "Safety" },
  { address: "16", name: "Steering Column", shortName: "SCE", system: "Chassis" },
  { address: "17", name: "Instrument Cluster", shortName: "KOMBI", system: "Body" },
  { address: "19", name: "CAN Gateway", shortName: "GW", system: "Network" },
  { address: "22", name: "All-Wheel Drive", shortName: "4WD", system: "Drivetrain" },
  { address: "25", name: "Immobilizer", shortName: "IMMO", system: "Security" },
  { address: "44", name: "Steering Assistance", shortName: "EPS", system: "Chassis" },
  { address: "53", name: "Electronic Parking Brake", shortName: "EPB", system: "Chassis" },
  { address: "56", name: "Radio / Navigation", shortName: "RADIO", system: "Infotainment" },
];

export const VAG_MEASURING_BLOCKS: Record<string, MeasuringBlockDef[]> = {
  "01": [
    {
      groupId: 1,
      label: "Engine Basics",
      fields: [
        { label: "Engine Speed", unit: "RPM", min: 0, max: 7000, warningThreshold: 5500, criticalThreshold: 6500 },
        { label: "Intake Air Temp", unit: "°C", min: -40, max: 80, warningThreshold: 60 },
        { label: "Lambda Control", unit: "%", min: -25, max: 25, warningThreshold: 15, criticalThreshold: 20, decimalPlaces: 1 },
        { label: "Coolant Temp", unit: "°C", min: 0, max: 130, warningThreshold: 100, criticalThreshold: 115 },
      ],
    },
    {
      groupId: 2,
      label: "Throttle & Load",
      fields: [
        { label: "Throttle Angle", unit: "°", min: 0, max: 90, decimalPlaces: 1 },
        { label: "Battery Voltage", unit: "V", min: 10, max: 16, warningThreshold: 14.5, decimalPlaces: 1 },
        { label: "Engine Load", unit: "%", min: 0, max: 100, warningThreshold: 85 },
        { label: "Air Mass Flow", unit: "g/s", min: 0, max: 50, decimalPlaces: 1 },
      ],
    },
    {
      groupId: 3,
      label: "Fuel Injection",
      fields: [
        { label: "Injection Qty", unit: "mg/str", min: 0, max: 40, decimalPlaces: 1 },
        { label: "Inj. Timing", unit: "°BTDC", min: -10, max: 30, decimalPlaces: 1 },
        { label: "Boost Pressure", unit: "bar", min: 0.5, max: 2.5, warningThreshold: 2.0, decimalPlaces: 2 },
        { label: "Lambda B1 S1", unit: "λ", min: 0.5, max: 1.5, decimalPlaces: 3 },
      ],
    },
    {
      groupId: 4,
      label: "Oil & Ignition",
      fields: [
        { label: "Oil Temp", unit: "°C", min: 50, max: 150, warningThreshold: 130, criticalThreshold: 145 },
        { label: "Oil Pressure", unit: "bar", min: 0, max: 6, warningThreshold: 1, decimalPlaces: 1 },
        { label: "Ignition Timing", unit: "°", min: -10, max: 40, decimalPlaces: 1 },
        { label: "Knock Retard", unit: "°", min: -10, max: 0, criticalThreshold: -6, decimalPlaces: 1 },
      ],
    },
    {
      groupId: 10,
      label: "Idle Regulation",
      fields: [
        { label: "Idle Setpoint", unit: "RPM", min: 600, max: 900 },
        { label: "Idle Actual", unit: "RPM", min: 600, max: 900 },
        { label: "Idle Regulator", unit: "%", min: -25, max: 25, decimalPlaces: 1 },
        { label: "A/C Load", unit: "%", min: 0, max: 100 },
      ],
    },
    {
      groupId: 20,
      label: "Fuel Trims",
      fields: [
        { label: "LT Trim B1", unit: "%", min: -25, max: 25, warningThreshold: 15, criticalThreshold: 20, decimalPlaces: 1 },
        { label: "ST Trim B1", unit: "%", min: -25, max: 25, warningThreshold: 15, criticalThreshold: 20, decimalPlaces: 1 },
        { label: "Lambda B1 S1", unit: "V", min: 0, max: 1.0, decimalPlaces: 2 },
        { label: "Catalyst Temp", unit: "°C", min: 200, max: 900, warningThreshold: 800, criticalThreshold: 870 },
      ],
    },
  ],
  "02": [
    {
      groupId: 1,
      label: "Gearbox Status",
      fields: [
        { label: "Input Speed", unit: "RPM", min: 0, max: 7000 },
        { label: "Output Speed", unit: "RPM", min: 0, max: 6000 },
        { label: "ATF Temp", unit: "°C", min: -40, max: 130, warningThreshold: 110, criticalThreshold: 120 },
        { label: "Selected Gear", unit: "", min: 0, max: 8 },
      ],
    },
  ],
  "03": [
    {
      groupId: 1,
      label: "Wheel Speeds",
      fields: [
        { label: "Speed FL", unit: "km/h", min: 0, max: 250 },
        { label: "Speed FR", unit: "km/h", min: 0, max: 250 },
        { label: "Speed RL", unit: "km/h", min: 0, max: 250 },
        { label: "Speed RR", unit: "km/h", min: 0, max: 250 },
      ],
    },
    {
      groupId: 2,
      label: "Brake Pressures",
      fields: [
        { label: "Brake Pressure", unit: "bar", min: 0, max: 200, warningThreshold: 180 },
        { label: "Lateral Accel", unit: "m/s²", min: -15, max: 15, decimalPlaces: 1 },
        { label: "Yaw Rate", unit: "°/s", min: -60, max: 60, decimalPlaces: 1 },
        { label: "Steering Angle", unit: "°", min: -540, max: 540 },
      ],
    },
  ],
};

export const VAG_FAULT_CODES: VagFaultCode[] = [
  { vagAddress: 16486, saeCode: "P0102", description: "MAF Sensor: Signal Too Low (G70)", system: "Fuel System", severity: "critical" },
  { vagAddress: 16487, saeCode: "P0103", description: "MAF Sensor: Signal Too High (G70)", system: "Fuel System", severity: "critical" },
  { vagAddress: 16555, saeCode: "P0171", description: "Fuel Trim Bank 1: System Too Lean", system: "Fuel System", severity: "warning" },
  { vagAddress: 16556, saeCode: "P0172", description: "Fuel Trim Bank 1: System Too Rich", system: "Fuel System", severity: "warning" },
  { vagAddress: 16684, saeCode: "P0300", description: "Random/Multiple Cylinder Misfire Detected", system: "Ignition", severity: "critical" },
  { vagAddress: 16685, saeCode: "P0301", description: "Cylinder 1: Misfire Detected", system: "Ignition", severity: "critical" },
  { vagAddress: 16686, saeCode: "P0302", description: "Cylinder 2: Misfire Detected", system: "Ignition", severity: "critical" },
  { vagAddress: 16687, saeCode: "P0303", description: "Cylinder 3: Misfire Detected", system: "Ignition", severity: "critical" },
  { vagAddress: 16795, saeCode: "P0411", description: "Secondary Air Injection: Incorrect Flow", system: "Emission", severity: "warning" },
  { vagAddress: 16804, saeCode: "P0420", description: "Catalyst System: Efficiency Below Threshold B1", system: "Emission", severity: "warning" },
  { vagAddress: 16825, saeCode: "P0441", description: "EVAP Emission Control: Incorrect Purge Flow", system: "Emission", severity: "info" },
  { vagAddress: 17544, saeCode: "P1136", description: "Throttle Actuation Potentiometer (G69): Signal Too Low", system: "Throttle", severity: "critical" },
  { vagAddress: 17545, saeCode: "P1137", description: "Throttle Actuation Potentiometer (G69): Signal Too High", system: "Throttle", severity: "critical" },
  { vagAddress: 17964, saeCode: "P1556", description: "Boost Pressure Control: Deviation", system: "Turbocharger", severity: "warning" },
  { vagAddress: 18010, saeCode: "P1602", description: "Power Supply (B+) Terminal 30: Voltage Too Low", system: "Electrical", severity: "warning" },
  { vagAddress: 18048, saeCode: "P1640", description: "Throttle Drive (J338): Malfunction", system: "Throttle", severity: "critical" },
  { vagAddress: 18057, saeCode: "P1649", description: "Data Bus Powertrain: Missing Message from ABS", system: "Network", severity: "warning" },
  { vagAddress: 532, saeCode: "P0128", description: "Coolant Temp Below Thermostat Regulating Temperature", system: "Cooling", severity: "info" },
  { vagAddress: 544, saeCode: "P0340", description: "Camshaft Position Sensor (G40): Signal Implausible", system: "Timing", severity: "critical" },
  { vagAddress: 561, saeCode: "P0357", description: "Ignition Coil 4 (N164): Open Circuit", system: "Ignition", severity: "warning" },
];

export function getVagFaultByAddress(address: number): VagFaultCode | undefined {
  return VAG_FAULT_CODES.find((f) => f.vagAddress === address);
}

export function getDefaultMeasuringBlock(ecuAddress: string, groupId: number): MeasuringBlockDef | undefined {
  return VAG_MEASURING_BLOCKS[ecuAddress]?.find((b) => b.groupId === groupId);
}

export function getAvailableGroups(ecuAddress: string): number[] {
  return (VAG_MEASURING_BLOCKS[ecuAddress] ?? []).map((b) => b.groupId);
}
