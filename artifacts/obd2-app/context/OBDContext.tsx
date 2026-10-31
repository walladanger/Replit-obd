import AsyncStorage from "@react-native-async-storage/async-storage";
import { Alert } from "react-native";
import { useSettings } from "@/context/SettingsContext";
import { assessScan, ReportStatus } from "@/services/reportStatus";
import { clearEngineFaults } from "@/services/clearEngineFaults";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  BMW_ECUS,
  BMW_FAULT_CODES,
  BmwEcu,
  ProtocolDetectionStep,
  VAG_ECUS,
  VAG_FAULT_CODES,
  VagEcu,
  VagProtocol,
  buildProtocolSteps,
  getManufacturerProtocol,
} from "@/protocols";
import {
  AT,
  LIVE_POLL_SEQUENCE,
  parseDTCs,
  parseElmVersion,
  parsePID,
  parseVoltage,
  DiscoveredAdapter,
  ITransport,
  ELM327,
  scanBleAdapters,
  connectBleAdapter,
  connectWifiAdapter,
  probeAtzReset,
  AtzHandshakeError,
  isBleAvailable,
  makeWifiAdapter,
  requestBluetoothPermissions,
  WIFI_DEFAULT_HOST,
  WIFI_DEFAULT_PORT,
} from "@/services/elm327";
import {
  OBDTransport,
  connectViaBluetooth,
} from "@/services/webBluetooth";

export type Manufacturer = "VAG" | "BMW" | "generic";

export interface Vehicle {
  id: string;
  year: string;
  make: string;
  model: string;
  vin: string;
  engine: string;
  color: string;
  notes: string;
  manufacturer: Manufacturer;
  createdAt: number;
}

export interface FreezeFrame {
  rpm: number;
  speed: number;
  coolantTemp: number;
  throttlePosition: number;
  engineLoad: number;
  intakeAirTemp: number;
}

export interface DTC {
  code: string;
  description: string;
  severity: "critical" | "warning" | "info";
  system: string;
  pending: boolean;
  storedAt: number;
  ecuAddress?: string;
  ecuName?: string;
  vagAddress?: number;
  bmwHexCode?: string;
  frequency?: number;
  freezeFrame?: FreezeFrame;
}

export interface EcuInfo {
  partNumber: string;
  softwareVersion: string;
  hardwareNumber: string;
  coding: string;
  workshopCode?: string;
}

export interface EcuScanEntry {
  address: string;
  name: string;
  shortName: string;
  system: string;
  status: "pending" | "scanning" | "found" | "not_found";
  scanError?: string;
  faultCount: number;
  dtcs: DTC[];
  info: EcuInfo;
}

export interface LiveData {
  rpm: number;
  speed: number;
  coolantTemp: number;
  throttlePosition: number;
  fuelTrimShortTerm: number;
  fuelTrimLongTerm: number;
  intakeManifoldPressure: number;
  airflowRate: number;
  engineLoad: number;
  batteryVoltage: number;
  oxygenSensor: number;
  timingAdvance: number;
  intakeAirTemp?: number;
  oilTemp?: number;
  boostPressure?: number;
  lambda?: number;
}

export interface HealthReport {
  status?: ReportStatus;
  vehicleSnapshot?: Vehicle;
  id: string;
  vehicleId: string;
  generatedAt: number;
  dtcs: DTC[];
  liveData: LiveData;
  summary: string;
  aiPayload: object;
}

export type ConnectionStatus = "disconnected" | "connecting" | "connected";
export type ConnectionMode = "real" | "simulated";
export type BluetoothPermission = "unknown" | "granted" | "denied";

export { DiscoveredAdapter };

interface OBDContextType {
  // Connection
  connectionStatus: ConnectionStatus;
  adapterName: string | null;
  detectedProtocol: string | null;
  protocolSteps: ProtocolDetectionStep[];
  isRealAdapter: boolean;
  connect: (adapterOrName: DiscoveredAdapter | string) => Promise<void>;
  connectBluetooth: () => Promise<void>;
  disconnect: () => void;
  connectionMode: ConnectionMode;
  // Wi-Fi connection quality — round-trip ms of an ATI ping (null when not a live Wi-Fi link)
  wifiLatencyMs: number | null;
  connectionWarning: string | null;

  // Adapter discovery
  discoveredAdapters: DiscoveredAdapter[];
  isAdapterScanning: boolean;
  scanForAdapters: () => Promise<void>;
  bleAvailable: boolean;
  bluetoothPermission: BluetoothPermission;
  bluetoothPermissionMessage: string | null;

  // Vehicles
  vehicles: Vehicle[];
  activeVehicleId: string | null;
  setActiveVehicleId: (id: string) => void;
  addVehicle: (v: Omit<Vehicle, "id" | "createdAt">) => void;
  updateVehicle: (id: string, v: Partial<Vehicle>) => void;
  deleteVehicle: (id: string) => void;

  // Live data
  liveData: LiveData | null;
  rawPidData: Partial<LiveData> | null;
  sensorUpdatedAt: Partial<Record<keyof LiveData, number>>;
  rawPidHex: Partial<Record<keyof LiveData, string>>;
  isLiveStreaming: boolean;
  startLiveStream: () => void;
  stopLiveStream: () => void;
  pollIntervalMs: 200 | 500 | 1000;
  setPollIntervalMs: (ms: 200 | 500 | 1000) => void;

  // ECU system scan
  ecuScanResults: EcuScanEntry[];
  isSystemScanning: boolean;
  scanAllECUs: () => Promise<void>;
  cancelScan: () => void;
  clearAllECUs: () => Promise<void>;
  clearEngineCodes: () => Promise<void>;

  // Demo mode — seeds a sample vehicle, connects the simulator, scans, and streams
  startDemo: () => Promise<void>;

  // Legacy DTC flat list (aggregated from ECU scan, for reports)
  dtcs: DTC[];
  isScanning: boolean;

  // Reports
  reports: HealthReport[];
  generateReport: () => HealthReport | null;
  deleteReport: (id: string) => void;
}

const OBDContext = createContext<OBDContextType | null>(null);

function generateId() {
  return Date.now().toString() + Math.random().toString(36).substr(2, 9);
}

function generateEcuInfo(address: string): EcuInfo {
  const seed = parseInt(address, 16) || address.charCodeAt(0);
  const prefix = `1K${seed % 10}`;
  return {
    partNumber: `${prefix}-906-${200 + seed}-${String.fromCharCode(65 + (seed % 26))}`,
    softwareVersion: `${(seed % 5) + 3}.${seed % 10}.${(seed * 7) % 100}`,
    hardwareNumber: `${prefix}-906-${200 + seed}`,
    coding: `${(seed * 123456789) % 0xffffff}`.padStart(6, "0").toUpperCase(),
    workshopCode: `WSC ${10000 + (seed * 37) % 90000} ${700 + (seed % 300)} ${1000 + (seed % 9000)}`,
  };
}

function unreadEcuInfo(): EcuInfo {
  return {
    partNumber: "Not read",
    softwareVersion: "Not read",
    hardwareNumber: "Not read",
    coding: "Not read",
  };
}

function generateFreezeFrame(liveData: LiveData | null): FreezeFrame {
  const base = liveData ?? { rpm: 1200, speed: 35, coolantTemp: 88, throttlePosition: 22, engineLoad: 35 } as any;
  return {
    rpm: Math.round(base.rpm + (Math.random() - 0.5) * 200),
    speed: Math.round(Math.max(0, base.speed + (Math.random() - 0.5) * 10)),
    coolantTemp: Math.round(base.coolantTemp),
    throttlePosition: Math.round(base.throttlePosition),
    engineLoad: Math.round(base.engineLoad),
    intakeAirTemp: Math.round(18 + Math.random() * 20),
  };
}

function simulateLiveData(base: LiveData | null): LiveData {
  const prev = base ?? {
    rpm: 800,
    speed: 0,
    coolantTemp: 90,
    throttlePosition: 15,
    fuelTrimShortTerm: 0,
    fuelTrimLongTerm: 0,
    intakeManifoldPressure: 101,
    airflowRate: 5,
    engineLoad: 20,
    batteryVoltage: 12.6,
    oxygenSensor: 0.45,
    timingAdvance: 10,
    intakeAirTemp: 22,
    oilTemp: 95,
    boostPressure: 1.0,
    lambda: 1.0,
  };

  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
  const jitter = (v: number, delta: number) => v + (Math.random() - 0.5) * 2 * delta;

  return {
    rpm: clamp(jitter(prev.rpm, 80), 650, 6500),
    speed: clamp(jitter(prev.speed, 3), 0, 200),
    coolantTemp: clamp(jitter(prev.coolantTemp, 1), 75, 110),
    throttlePosition: clamp(jitter(prev.throttlePosition, 2), 10, 100),
    fuelTrimShortTerm: clamp(jitter(prev.fuelTrimShortTerm, 1), -10, 10),
    fuelTrimLongTerm: clamp(jitter(prev.fuelTrimLongTerm, 0.5), -10, 10),
    intakeManifoldPressure: clamp(jitter(prev.intakeManifoldPressure, 3), 30, 200),
    airflowRate: clamp(jitter(prev.airflowRate, 0.5), 1, 50),
    engineLoad: clamp(jitter(prev.engineLoad, 2), 10, 100),
    batteryVoltage: clamp(jitter(prev.batteryVoltage, 0.05), 11.5, 15.0),
    oxygenSensor: clamp(jitter(prev.oxygenSensor, 0.05), 0.0, 1.0),
    timingAdvance: clamp(jitter(prev.timingAdvance, 1), -10, 40),
    intakeAirTemp: clamp(jitter(prev.intakeAirTemp ?? 22, 0.5), -10, 70),
    oilTemp: clamp(jitter(prev.oilTemp ?? 95, 0.5), 60, 150),
    boostPressure: clamp(jitter(prev.boostPressure ?? 1.0, 0.02), 0.7, 2.2),
    lambda: clamp(jitter(prev.lambda ?? 1.0, 0.01), 0.85, 1.15),
  };
}

function buildEcuScanResults(
  manufacturer: Manufacturer,
  liveData: LiveData | null
): EcuScanEntry[] {
  if (manufacturer === "VAG") {
    const found = ["01", "02", "03", "08", "09", "15", "17"];
    return VAG_ECUS.map((ecu) => {
      if (!found.includes(ecu.address)) {
        return { ...ecu, status: "not_found" as const, faultCount: 0, dtcs: [], info: generateEcuInfo(ecu.address) };
      }
      const faults = buildVagFaultsForEcu(ecu, liveData);
      return {
        ...ecu,
        status: "found" as const,
        faultCount: faults.length,
        dtcs: faults,
        info: generateEcuInfo(ecu.address),
      };
    });
  }
  if (manufacturer === "BMW") {
    const found = ["0x12", "0x18", "0x34", "0x60", "0x62", "0x80"];
    return BMW_ECUS.map((ecu) => {
      if (!found.includes(ecu.address)) {
        return { ...ecu, status: "not_found" as const, faultCount: 0, dtcs: [], info: generateEcuInfo(ecu.address) };
      }
      const faults = buildBmwFaultsForEcu(ecu, liveData);
      return {
        ...ecu,
        status: "found" as const,
        faultCount: faults.length,
        dtcs: faults,
        info: generateEcuInfo(ecu.address),
      };
    });
  }
  return [
    {
      address: "01",
      name: "Engine Control Module",
      shortName: "ECM",
      system: "Powertrain",
      status: "found",
      faultCount: GENERIC_SAMPLE_DTCS.length,
      dtcs: GENERIC_SAMPLE_DTCS,
      info: generateEcuInfo("01"),
    },
  ];
}

function buildVagFaultsForEcu(ecu: VagEcu, liveData: LiveData | null): DTC[] {
  const faultMap: Record<string, number[]> = {
    "01": [16555, 16684, 16804],
    "03": [18010],
    "15": [],
    "17": [],
    "02": [],
    "08": [],
    "09": [18057],
  };
  const addresses = faultMap[ecu.address] ?? [];
  return addresses.map((addr) => {
    const def = VAG_FAULT_CODES.find((f) => f.vagAddress === addr);
    if (!def) return null;
    return {
      code: def.saeCode,
      description: def.description,
      severity: def.severity,
      system: def.system,
      pending: addr === 16804,
      storedAt: Date.now() - Math.random() * 7 * 86400000,
      ecuAddress: ecu.address,
      ecuName: ecu.name,
      vagAddress: addr,
      frequency: Math.floor(Math.random() * 20) + 1,
      freezeFrame: generateFreezeFrame(liveData),
    } as DTC;
  }).filter(Boolean) as DTC[];
}

function buildBmwFaultsForEcu(ecu: BmwEcu, liveData: LiveData | null): DTC[] {
  const faultMap: Record<string, string[]> = {
    "0x12": ["2A9E", "2A9E"],
    "0x34": [],
    "0x60": [],
    "0x18": [],
    "0x62": ["2C1F"],
    "0x80": [],
  };
  const hexCodes = (faultMap[ecu.address] ?? []).filter(
    (v, i, a) => a.indexOf(v) === i
  );
  return hexCodes.map((hex) => {
    const def = BMW_FAULT_CODES.find((f) => f.hexCode === hex);
    if (!def) return null;
    return {
      code: `BMW-${hex}`,
      description: def.description,
      severity: def.severity,
      system: def.system,
      pending: false,
      storedAt: Date.now() - Math.random() * 5 * 86400000,
      ecuAddress: ecu.address,
      ecuName: ecu.name,
      bmwHexCode: hex,
      frequency: Math.floor(Math.random() * 10) + 1,
      freezeFrame: generateFreezeFrame(liveData),
    } as DTC;
  }).filter(Boolean) as DTC[];
}

const GENERIC_SAMPLE_DTCS: DTC[] = [
  {
    code: "P0300",
    description: "Random/Multiple Cylinder Misfire Detected",
    severity: "critical",
    system: "Ignition",
    pending: false,
    storedAt: Date.now() - 86400000,
    ecuAddress: "01",
    ecuName: "Engine Control Module",
    frequency: 12,
  },
  {
    code: "P0171",
    description: "System Too Lean (Bank 1)",
    severity: "warning",
    system: "Fuel System",
    pending: false,
    storedAt: Date.now() - 172800000,
    ecuAddress: "01",
    ecuName: "Engine Control Module",
    frequency: 5,
  },
  {
    code: "P0420",
    description: "Catalyst System Efficiency Below Threshold (Bank 1)",
    severity: "warning",
    system: "Emission",
    pending: true,
    storedAt: Date.now() - 3600000,
    ecuAddress: "01",
    ecuName: "Engine Control Module",
    frequency: 3,
  },
];

// ─── DTC helpers for real adapter scans ──────────────────────────────────────

function lookupDTCDescription(code: string, manufacturer: Manufacturer): string {
  // Try VAG dictionary first
  const vagMatch = VAG_FAULT_CODES.find((f) => f.saeCode === code);
  if (vagMatch) return vagMatch.description;
  const bmwMatch = BMW_FAULT_CODES.find((f) => `BMW-${f.hexCode}` === code);
  if (bmwMatch) return bmwMatch.description;

  // Generic SAE descriptions for common codes
  const GENERIC: Record<string, string> = {
    P0100: "Mass Air Flow Sensor Circuit Malfunction",
    P0101: "Mass Air Flow Sensor Performance",
    P0102: "Mass Air Flow Sensor Circuit Low Input",
    P0103: "Mass Air Flow Sensor Circuit High Input",
    P0110: "Intake Air Temperature Sensor Malfunction",
    P0115: "Engine Coolant Temperature Sensor Malfunction",
    P0120: "Throttle Position Sensor Malfunction",
    P0130: "O2 Sensor Circuit Malfunction (Bank 1 Sensor 1)",
    P0131: "O2 Sensor Circuit Low Voltage (Bank 1 Sensor 1)",
    P0132: "O2 Sensor Circuit High Voltage (Bank 1 Sensor 1)",
    P0133: "O2 Sensor Circuit Slow Response (Bank 1 Sensor 1)",
    P0135: "O2 Sensor Heater Circuit Malfunction (Bank 1 Sensor 1)",
    P0171: "System Too Lean (Bank 1)",
    P0172: "System Too Rich (Bank 1)",
    P0174: "System Too Lean (Bank 2)",
    P0175: "System Too Rich (Bank 2)",
    P0200: "Injector Circuit Malfunction",
    P0261: "Cylinder 1 Injector Circuit Low",
    P0300: "Random/Multiple Cylinder Misfire Detected",
    P0301: "Cylinder 1 Misfire Detected",
    P0302: "Cylinder 2 Misfire Detected",
    P0303: "Cylinder 3 Misfire Detected",
    P0304: "Cylinder 4 Misfire Detected",
    P0320: "Ignition/Distributor Engine Speed Input Circuit Malfunction",
    P0325: "Knock Sensor 1 Circuit Malfunction",
    P0340: "Camshaft Position Sensor Circuit Malfunction",
    P0341: "Camshaft Position Sensor Performance",
    P0400: "Exhaust Gas Recirculation Flow Malfunction",
    P0420: "Catalyst System Efficiency Below Threshold (Bank 1)",
    P0430: "Catalyst System Efficiency Below Threshold (Bank 2)",
    P0440: "Evaporative Emission System Malfunction",
    P0441: "Evaporative Emission System Incorrect Purge Flow",
    P0442: "Evaporative Emission System Small Leak Detected",
    P0455: "Evaporative Emission System Large Leak Detected",
    P0500: "Vehicle Speed Sensor Malfunction",
    P0505: "Idle Control System Malfunction",
    P0600: "Serial Communication Link Malfunction",
    P0700: "Transmission Control System Malfunction",
    P0705: "Transmission Range Sensor Circuit Malfunction",
    P0710: "Transmission Fluid Temperature Sensor Malfunction",
  };
  return GENERIC[code] ?? `Fault code ${code}`;
}

function codeSeverity(code: string): DTC["severity"] {
  // Misfires, catalysts, lean/rich = warning; anything that affects drivability = critical
  const critical = /P03\d\d|P0200|P0261|P06\d\d|P07\d\d/;
  const info = /P044\d|P045\d/;
  if (critical.test(code)) return "critical";
  if (info.test(code)) return "info";
  return "warning";
}

function codeSystem(code: string): string {
  const first = code.slice(1, 3);
  const n = parseInt(first, 10);
  if (n < 2) return "Air Metering";
  if (n < 3) return "Fuel System";
  if (n < 4) return "Ignition";
  if (n < 5) return "Emission";
  if (n < 6) return "Speed / Idle";
  if (n < 7) return "Computer / Outputs";
  return "Transmission";
}

export function OBDProvider({ children }: { children: React.ReactNode }) {
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>("disconnected");
  const [adapterName, setAdapterName] = useState<string | null>(null);
  const [detectedProtocol, setDetectedProtocol] = useState<string | null>(null);
  const [protocolSteps, setProtocolSteps] = useState<ProtocolDetectionStep[]>([]);
  const [connectionMode, setConnectionMode] = useState<ConnectionMode>("simulated");
  const [discoveredAdapters, setDiscoveredAdapters] = useState<DiscoveredAdapter[]>([]);
  const [isAdapterScanning, setIsAdapterScanning] = useState(false);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [activeVehicleId, setActiveVehicleIdState] = useState<string | null>(null);
  const [liveData, setLiveData] = useState<LiveData | null>(null);
  const [rawPidData, setRawPidData] = useState<Partial<LiveData> | null>(null);
  const [sensorUpdatedAt, setSensorUpdatedAt] = useState<Partial<Record<keyof LiveData, number>>>({});
  const [rawPidHex, setRawPidHex] = useState<Partial<Record<keyof LiveData, string>>>({});
  const { settings, updateSettings } = useSettings();
  const pollIntervalMs = settings.pollIntervalMs;
  const setPollIntervalMs = (value: 200 | 500 | 1000) => updateSettings({ pollIntervalMs: value });
  const [isLiveStreaming, setIsLiveStreaming] = useState(false);
  const [ecuScanResults, setEcuScanResults] = useState<EcuScanEntry[]>([]);
  const [isSystemScanning, setIsSystemScanning] = useState(false);
  const [reports, setReports] = useState<HealthReport[]>([]);

  const [isRealAdapter, setIsRealAdapter] = useState(false);
  const [bluetoothPermission, setBluetoothPermission] = useState<BluetoothPermission>("unknown");
  const [bluetoothPermissionMessage, setBluetoothPermissionMessage] = useState<string | null>(null);
  const [wifiLatencyMs, setWifiLatencyMs] = useState<number | null>(null);
  const [connectionWarning, setConnectionWarning] = useState<string | null>(null);

  const liveDataRef = useRef<LiveData | null>(null);
  const streamIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const vehiclesRef = useRef<Vehicle[]>([]);
  const activeVehicleIdRef = useRef<string | null>(null);
  const transportRef = useRef<OBDTransport | null>(null);
  const pollingActiveRef = useRef(false);
  const nativePollBusyRef = useRef(false);
  const webPollBusyRef = useRef(false);
  const pollGenerationRef = useRef(0);
  const scanBusyRef = useRef(false);
  const scanCancelledRef = useRef(false);
  const scanModeRef = useRef<ConnectionMode | null>(null);
  const [scanMode, setScanMode] = useState<ConnectionMode | null>(null);
  const pollIntervalRef = useRef(pollIntervalMs);
  useEffect(() => { pollIntervalRef.current = pollIntervalMs; }, [pollIntervalMs]);
  const elm327Ref = useRef<ELM327 | null>(null);
  const isRealModeRef = useRef(false);
  const latencyIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => { vehiclesRef.current = vehicles; }, [vehicles]);
  useEffect(() => { activeVehicleIdRef.current = activeVehicleId; }, [activeVehicleId]);
  useEffect(() => { liveDataRef.current = liveData; }, [liveData]);

  useEffect(() => { loadFromStorage(); }, []);

  const loadFromStorage = async () => {
    try {
      const [vData, aId, rData, ecuData] = await Promise.all([
        AsyncStorage.getItem("vehicles"),
        AsyncStorage.getItem("activeVehicleId"),
        AsyncStorage.getItem("reports"),
        Promise.resolve(null),
      ]);
      if (vData) {
        const parsed = JSON.parse(vData).map((v: any) => ({
          ...v,
          manufacturer: v.manufacturer ?? "generic",
        }));
        setVehicles(parsed);
      }
      if (aId) {
        activeVehicleIdRef.current = aId;
        setActiveVehicleIdState(aId);
        const saved = await AsyncStorage.getItem(`ecuScanResults:${aId}:real`)
          ?? await AsyncStorage.getItem(`ecuScanResults:${aId}:simulated`)
          ?? await AsyncStorage.getItem(`ecuScanResults:${aId}`);
        if (saved) {
          const snapshot = JSON.parse(saved);
          setEcuScanResults(Array.isArray(snapshot) ? snapshot : snapshot.results);
          scanModeRef.current = snapshot.mode ?? null;
          setScanMode(snapshot.mode ?? null);
        }
      }
      if (rData) setReports(JSON.parse(rData));
      if (ecuData) setEcuScanResults(JSON.parse(ecuData));
    } catch {}
  };

  const saveVehicles = async (v: Vehicle[]) => {
    await AsyncStorage.setItem("vehicles", JSON.stringify(v));
  };
  const saveReports = async (r: HealthReport[]) => {
    await AsyncStorage.setItem("reports", JSON.stringify(r));
  };
  const saveEcuResults = async (e: EcuScanEntry[]) => {
    const vehicleId = activeVehicleIdRef.current;
    if (vehicleId) await AsyncStorage.setItem(`ecuScanResults:${vehicleId}:${scanModeRef.current ?? "unknown"}`, JSON.stringify({
      results: e, mode: scanModeRef.current, scannedAt: Date.now(),
    }));
  };

  /** Scan for nearby BLE adapters + always include the Wi-Fi stub option. */
  const scanForAdapters = useCallback(async () => {
    setIsAdapterScanning(true);
    setDiscoveredAdapters([]);
    setBluetoothPermissionMessage(null);

    try {
      let bleAdapters: DiscoveredAdapter[] = [];

      if (isBleAvailable()) {
        const permResult = await requestBluetoothPermissions();
        if (permResult.granted) {
          setBluetoothPermission("granted");
          bleAdapters = await scanBleAdapters(5000);
        } else {
          setBluetoothPermission("denied");
          setBluetoothPermissionMessage(permResult.message);
        }
      }

      const wifiAdapter = makeWifiAdapter(WIFI_DEFAULT_HOST, WIFI_DEFAULT_PORT);
      setDiscoveredAdapters([...bleAdapters, wifiAdapter]);
    } catch {
      setDiscoveredAdapters([makeWifiAdapter(WIFI_DEFAULT_HOST, WIFI_DEFAULT_PORT)]);
    } finally {
      setIsAdapterScanning(false);
    }
  }, []);

  const updateStep = useCallback((id: string, status: ProtocolDetectionStep["status"], text?: string) => {
    setProtocolSteps((prev) =>
      prev.map((s) => (s.id === id ? { ...s, status, ...(text ? { text } : {}) } : s))
    );
  }, []);

  /** Run the simulated ELM327 handshake (used for all simulated connections). */
  const runSimulatedHandshake = useCallback(async (name: string) => {
    const steps = buildProtocolSteps(name);
    setProtocolSteps(steps);
    const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

    updateStep("connect", "done");
    await delay(300);
    updateStep("reset", "running");
    await delay(600);
    updateStep("reset", "done", "ATD + ATZ — ELM327 v2.2 OK");
    await delay(200);
    updateStep("elm", "running");
    await delay(500);
    updateStep("elm", "done", "ELM327 v2.2 identified");
    await delay(200);
    updateStep("headers", "running");
    await delay(400);
    updateStep("headers", "done", "ATE0 · ATL0 · ATS0 configured");
    await delay(200);
    updateStep("protocol", "running");
    await delay(500);
    updateStep("protocol", "done", "ATSP0 · ATAT2 — auto-protocol + adaptive timing");
    await delay(200);
    updateStep("bus_init", "running");
    await delay(800);

    const activeVehicle = vehiclesRef.current.find(
      (v) => v.id === activeVehicleIdRef.current
    );
    const manufacturer = activeVehicle?.manufacturer ?? "generic";
    const year = activeVehicle?.year ?? "2015";
    const proto = getManufacturerProtocol(manufacturer, year);
    setDetectedProtocol(proto);

    updateStep("bus_init", "done", "BUS INIT: OK");
    await delay(200);
    updateStep("protocol_result", "done", `Protocol: ${proto}`);
    await delay(300);

    const ecuList = manufacturer === "VAG" ? VAG_ECUS : manufacturer === "BMW" ? BMW_ECUS : [{ name: "ECM" }];
    updateStep("ecu_count", "done", `${ecuList.length} ECU${ecuList.length !== 1 ? "s" : ""} available`);
  }, [updateStep]);

  /** Run the real ELM327 handshake over BLE/Wi-Fi and reflect progress in protocol steps. */
  const runRealHandshake = useCallback(async (adapter: DiscoveredAdapter, elm327: ELM327) => {
    const steps = buildProtocolSteps(adapter.name);
    setProtocolSteps(steps);
    const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

    updateStep("connect", "done");
    await delay(100);
    updateStep("reset", "running");

    let version = "ELM327";
    try {
      version = await elm327.initialize();
    } catch (err: any) {
      updateStep("reset", "error", `Init failed: ${err?.message ?? "unknown"}`);
      throw err;
    }

    updateStep("reset", "done", `ATD + ATZ — ${version} OK`);
    await delay(100);
    updateStep("elm", "done", `${version} identified`);
    await delay(100);
    updateStep("headers", "done", "ATE0 · ATL0 · ATS0 configured");
    await delay(100);
    updateStep("protocol", "done", "ATSP0 · ATAT2 — auto-protocol + adaptive timing");
    await delay(100);
    updateStep("bus_init", "running");
    await delay(500);

    const activeVehicle = vehiclesRef.current.find(
      (v) => v.id === activeVehicleIdRef.current
    );
    const manufacturer = activeVehicle?.manufacturer ?? "generic";
    const year = activeVehicle?.year ?? "2015";
    const proto = getManufacturerProtocol(manufacturer, year);
    setDetectedProtocol(proto);

    updateStep("bus_init", "done", "BUS INIT: OK");
    await delay(100);
    updateStep("protocol_result", "done", `Protocol: ${proto}`);
    await delay(100);
    updateStep("ecu_count", "done", "ECU scan ready (generic OBD-II)");
  }, [updateStep]);

  /**
   * Ping the connected Wi-Fi adapter once with an ATI command and record the
   * round-trip time. On a transient failure (e.g. a live-poll command is in
   * flight) the previous reading is kept rather than cleared, to avoid flicker.
   */
  const measureWifiLatency = useCallback(async () => {
    const elm = elm327Ref.current;
    if (!elm || nativePollBusyRef.current || scanBusyRef.current) return;
    nativePollBusyRef.current = true;
    try {
      const ms = await elm.ping();
      setWifiLatencyMs(ms);
      setConnectionWarning(null);
    } catch {
      setWifiLatencyMs(null);
      setConnectionWarning("The adapter stopped answering. Check its power and connection before trusting readings.");
    } finally {
      nativePollBusyRef.current = false;
    }
  }, []);

  /** Start (or restart) the 30 s Wi-Fi latency monitor and take a first reading. */
  const startWifiLatencyMonitor = useCallback(() => {
    if (latencyIntervalRef.current) {
      clearInterval(latencyIntervalRef.current);
      latencyIntervalRef.current = null;
    }
    measureWifiLatency();
    latencyIntervalRef.current = setInterval(measureWifiLatency, 30000);
  }, [measureWifiLatency]);

  /** Stop the Wi-Fi latency monitor and clear the reading. */
  const stopWifiLatencyMonitor = useCallback(() => {
    if (latencyIntervalRef.current) {
      clearInterval(latencyIntervalRef.current);
      latencyIntervalRef.current = null;
    }
    setWifiLatencyMs(null);
  }, []);

  const connect = useCallback(async (adapterOrName: DiscoveredAdapter | string) => {
    setConnectionWarning(null);
    setConnectionStatus("connecting");
    setDetectedProtocol(null);
    stopWifiLatencyMonitor();

    const isRealAdapter = typeof adapterOrName !== "string";
    const name = isRealAdapter ? adapterOrName.name : adapterOrName;
    setAdapterName(name);

    if (isRealAdapter) {
      let transport: ITransport | undefined;
      try {
        if (adapterOrName.type === "ble") {
          transport = await connectBleAdapter(adapterOrName.id);
        } else {
          // id format: "wifi:<host>:<port>"
          const idParts = adapterOrName.id.split(":");
          const wifiHost = idParts[1]?.trim() || WIFI_DEFAULT_HOST;
          const parsedPort = parseInt(idParts[2] ?? "", 10);
          const wifiPort = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : WIFI_DEFAULT_PORT;
          transport = await connectWifiAdapter(wifiHost, wifiPort);
        }
        const elm327 = new ELM327(transport);
        await runRealHandshake(adapterOrName, elm327);
        elm327Ref.current = elm327;
        isRealModeRef.current = true;
        setIsRealAdapter(true);
        setConnectionMode("real");
        setConnectionStatus("connected");
        startWifiLatencyMonitor();
        return;
      } catch (err: any) {
        elm327Ref.current = null;
        isRealModeRef.current = false;
        setIsRealAdapter(false);
        setConnectionMode("simulated");
        setConnectionStatus("disconnected");
        setAdapterName(null);
        try {
          transport?.disconnect();
        } catch {}
        // Surface the discovered GATT layout so failures are diagnosable on-device.
        const diag = transport?.diagnostics;
        if (diag && err?.message && !err.message.includes(diag)) {
          throw new Error(`${err.message}\n${diag}`);
        }
        throw err;
      }
    }

    await runSimulatedHandshake(name);
    isRealModeRef.current = false;
    setIsRealAdapter(false);
    setConnectionMode("simulated");
    setConnectionStatus("connected");
  }, [runSimulatedHandshake, runRealHandshake, startWifiLatencyMonitor, stopWifiLatencyMonitor]);

  // ─── Real Bluetooth connection via Web Bluetooth API ──────────────────────
  const connectBluetooth = useCallback(async () => {
    setConnectionStatus("connecting");
    setAdapterName(null);
    setDetectedProtocol(null);
    setIsRealAdapter(false);

    const steps = buildProtocolSteps("Bluetooth OBD Adapter");
    setProtocolSteps(steps);

    const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

    const updateStep = (
      id: string,
      status: ProtocolDetectionStep["status"],
      text?: string
    ) => {
      setProtocolSteps((prev) =>
        prev.map((s) => (s.id === id ? { ...s, status, ...(text ? { text } : {}) } : s))
      );
    };

    let transport: OBDTransport | null = null;

    try {
      // Step 1 — BLE device picker (browser native dialog)
      updateStep("connect", "running", "Opening Bluetooth picker…");
      transport = await connectViaBluetooth();
      updateStep("connect", "done", `Paired: ${transport.deviceName}`);
      setAdapterName(transport.deviceName);
      // Let the BLE link settle before the first command — some clones drop it.
      await delay(400);

      // Step 2 — ATD + ATZ reset. ATD restores factory defaults first (unsticks
      // adapters with stale settings). Some single-characteristic HM-10 / FFE0+FFE1
      // clones only answer in the *other* GATT write mode, so the handshake flushes
      // the link and adaptively falls back to the alternate write mode if needed.
      updateStep("reset", "running", "ATD + ATZ — resetting adapter…");
      // ATD: restore defaults before hard reset. Non-fatal if unsupported.
      await transport.sendCommand(AT.SET_DEFAULTS, 1500).catch(() => {});
      let resetResp = "";
      try {
        const result = await probeAtzReset(
          {
            getWriteWithoutResponse: () =>
              transport!.getWriteWithoutResponse?.() ?? false,
            setWriteWithoutResponse: (v) =>
              transport!.setWriteWithoutResponse?.(v),
            flush: async () => {
              await transport!.flush?.();
            },
            sendReset: (timeoutMs) => transport!.sendCommand(AT.RESET, timeoutMs),
          },
          { timeoutMs: 5000 }
        );
        resetResp = result.response;
      } catch (err) {
        const modes =
          err instanceof AtzHandshakeError ? `\nTried: ${err.modesTried.join(", ")}` : "";
        const diag = transport.diagnostics ? `\n${transport.diagnostics}` : "";
        updateStep("reset", "error", "No response to ATZ");
        throw new Error(`Adapter did not respond to ATZ (reset).${modes}${diag}`);
      }
      const elmVersion = parseElmVersion(resetResp);
      updateStep("reset", "done", `${elmVersion} OK`);
      await delay(150);

      // Step 3 — Init commands
      updateStep("elm", "running", "ATE0 / ATL0 / ATS0…");
      await transport.sendCommand(AT.ECHO_OFF);
      await transport.sendCommand(AT.LINEFEEDS_OFF);
      await transport.sendCommand(AT.SPACES_OFF);
      updateStep("elm", "done", "Echo off · linefeeds off · spaces off");
      await delay(150);

      // Step 4 — Headers off for simpler parsing
      updateStep("headers", "running", "ATH0 — headers off…");
      await transport.sendCommand(AT.HEADERS_OFF);
      updateStep("headers", "done", "Headers disabled");
      await delay(150);

      // Step 5 — Auto-detect protocol + adaptive timing
      updateStep("protocol", "running", "ATSP0 + ATAT2 — protocol & timing…");
      await transport.sendCommand(AT.AUTO_PROTOCOL);
      // ATAT2: aggressive adaptive timing — adapter trims its ECU wait window
      // to match observed response latency, speeding up live PID polling.
      // Non-fatal: older clones may respond "?" and we continue without it.
      await transport.sendCommand(AT.ADAPTIVE_TIMING, 1500).catch(() => {});
      updateStep("protocol", "done", "ATSP0 · ATAT2 — auto-protocol + adaptive timing");
      await delay(150);

      // Step 6 — Bus init / send first PID to trigger protocol detection
      updateStep("bus_init", "running", "0100 — initialising bus…");
      let busInitResp = "";
      try {
        busInitResp = await transport.sendCommand("0100", 8000);
      } catch {
        busInitResp = "";
      }
      const hasBus = !busInitResp.includes("UNABLE") && !busInitResp.includes("ERROR");
      updateStep("bus_init", hasBus ? "done" : "error", hasBus ? "BUS INIT: OK" : "BUS INIT: no response");
      await delay(150);

      // Step 7 — Read voltage to confirm comms
      updateStep("protocol_result", "running", "ATRV — reading voltage…");
      let vStr = "";
      try {
        vStr = await transport.sendCommand(AT.READ_VOLTAGE);
      } catch {}
      const volts = parseVoltage(vStr);
      const activeVehicle = vehiclesRef.current.find((v) => v.id === activeVehicleIdRef.current);
      const manufacturer = activeVehicle?.manufacturer ?? "generic";
      const year = activeVehicle?.year ?? "2015";
      const proto = getManufacturerProtocol(manufacturer, year);
      setDetectedProtocol(proto);
      updateStep(
        "protocol_result",
        "done",
        volts !== null ? `${proto} · ${volts.toFixed(1)} V` : proto
      );
      await delay(150);

      // Step 8 — ECU count
      const ecuList = manufacturer === "VAG" ? VAG_ECUS : manufacturer === "BMW" ? BMW_ECUS : [{ name: "ECM" }];
      updateStep("ecu_count", "done", `${ecuList.length} ECU${ecuList.length !== 1 ? "s" : ""} in database`);

      // Save transport
      transportRef.current = transport;
      setIsRealAdapter(true);
      setConnectionStatus("connected");
    } catch (err: any) {
      // User cancelled picker or BLE error
      if (transport) {
        try { transport.close(); } catch {}
      }
      transportRef.current = null;
      setIsRealAdapter(false);
      setConnectionStatus("disconnected");
      setProtocolSteps([]);
      throw err; // Re-throw so connection.tsx can show the error
    }
  }, []);

  const disconnect = useCallback(() => {
    pollingActiveRef.current = false;
    stopWifiLatencyMonitor();
    if (transportRef.current) {
      try { transportRef.current.close(); } catch {}
      transportRef.current = null;
    }
    if (elm327Ref.current) {
      elm327Ref.current.disconnect();
      elm327Ref.current = null;
    }
    isRealModeRef.current = false;
    setIsRealAdapter(false);
    setConnectionMode("simulated");
    setConnectionStatus("disconnected");
    setAdapterName(null);
    setDetectedProtocol(null);
    setProtocolSteps([]);
    setIsLiveStreaming(false);
    if (streamIntervalRef.current) {
      clearInterval(streamIntervalRef.current);
      streamIntervalRef.current = null;
    }
    setLiveData(null);
  }, [stopWifiLatencyMonitor]);

  const setActiveVehicleId = useCallback(async (id: string) => {
    if (scanBusyRef.current || isRealModeRef.current || transportRef.current) {
      Alert.alert("Disconnect first", "Finish the scan and disconnect the adapter before changing vehicles.");
      return;
    }
    pollingActiveRef.current = false;
    if (streamIntervalRef.current) clearInterval(streamIntervalRef.current);
    setIsLiveStreaming(false);
    setLiveData(null);
    liveDataRef.current = null;
    setRawPidData(null);
    setEcuScanResults([]);
    scanModeRef.current = null;
    setScanMode(null);
    activeVehicleIdRef.current = id;
    setActiveVehicleIdState(id);
    await AsyncStorage.setItem("activeVehicleId", id);
    const saved = await AsyncStorage.getItem(`ecuScanResults:${id}:real`)
      ?? await AsyncStorage.getItem(`ecuScanResults:${id}:simulated`)
      ?? await AsyncStorage.getItem(`ecuScanResults:${id}`);
    if (activeVehicleIdRef.current === id && saved) {
      const snapshot = JSON.parse(saved);
      setEcuScanResults(Array.isArray(snapshot) ? snapshot : snapshot.results);
      scanModeRef.current = snapshot.mode ?? null;
      setScanMode(snapshot.mode ?? null);
    }
  }, []);

  const addVehicle = useCallback(
    async (v: Omit<Vehicle, "id" | "createdAt">) => {
      const vehicle: Vehicle = { ...v, id: generateId(), createdAt: Date.now() };
      const next = [vehicle, ...vehicles];
      setVehicles(next);
      await saveVehicles(next);
      if (!activeVehicleId) setActiveVehicleId(vehicle.id);
    },
    [vehicles, activeVehicleId]
  );

  const updateVehicle = useCallback(
    async (id: string, v: Partial<Vehicle>) => {
      const next = vehicles.map((x) => (x.id === id ? { ...x, ...v } : x));
      setVehicles(next);
      await saveVehicles(next);
    },
    [vehicles]
  );

  const deleteVehicle = useCallback(
    async (id: string) => {
      if (scanBusyRef.current || (activeVehicleId === id && connectionStatus !== "disconnected")) {
        Alert.alert("Disconnect first", "Finish the scan and disconnect before deleting the active vehicle.");
        return;
      }
      const next = vehicles.filter((x) => x.id !== id);
      setVehicles(next);
      await saveVehicles(next);
      if (activeVehicleId === id) {
        setEcuScanResults([]);
        setLiveData(null);
        liveDataRef.current = null;
        setRawPidData(null);
        const newActive = next[0]?.id ?? null;
        setActiveVehicleIdState(newActive);
        if (newActive) await AsyncStorage.setItem("activeVehicleId", newActive);
        else await AsyncStorage.removeItem("activeVehicleId");
      }
    },
    [vehicles, activeVehicleId, connectionStatus]
  );

  /** Poll real OBD PIDs and merge with previous live data (for unsupported PIDs, carry forward). */
  const pollRealLiveData = useCallback(async () => {
    const elm = elm327Ref.current;
    if (!elm || nativePollBusyRef.current || scanBusyRef.current) return;
    nativePollBusyRef.current = true;
    try {
      const { data: real, rawHex } = await elm.readLiveData();
      if (elm327Ref.current !== elm) return;
      setConnectionWarning(Object.keys(real).length ? null : "No sensors answered. Check the ignition and adapter connection.");
      setSensorUpdatedAt((previous) => ({
        ...previous,
        ...Object.fromEntries(Object.keys(real).map((key) => [key, Date.now()])),
      }));
      const prev = liveDataRef.current;
      const fallback = prev ?? {
        rpm: 0, speed: 0, coolantTemp: 0, throttlePosition: 0,
        fuelTrimShortTerm: 0, fuelTrimLongTerm: 0,
        intakeManifoldPressure: 0, airflowRate: 0, engineLoad: 0,
        batteryVoltage: 12.0, oxygenSensor: 0, timingAdvance: 0,
      };
      const merged: LiveData = {
        rpm:                    real.rpm                   ?? fallback.rpm,
        speed:                  real.speed                 ?? fallback.speed,
        coolantTemp:            real.coolantTemp           ?? fallback.coolantTemp,
        throttlePosition:       real.throttlePosition      ?? fallback.throttlePosition,
        fuelTrimShortTerm:      real.fuelTrimShortTerm     ?? fallback.fuelTrimShortTerm,
        fuelTrimLongTerm:       real.fuelTrimLongTerm      ?? fallback.fuelTrimLongTerm,
        intakeManifoldPressure: real.intakeManifoldPressure ?? fallback.intakeManifoldPressure,
        airflowRate:            real.airflowRate           ?? fallback.airflowRate,
        engineLoad:             real.engineLoad            ?? fallback.engineLoad,
        batteryVoltage:         real.batteryVoltage        ?? fallback.batteryVoltage,
        oxygenSensor:           real.oxygenSensor          ?? fallback.oxygenSensor,
        timingAdvance:          real.timingAdvance         ?? fallback.timingAdvance,
        intakeAirTemp:          real.intakeAirTemp         ?? fallback.intakeAirTemp,
        oilTemp:                real.oilTemp               ?? fallback.oilTemp,
        boostPressure:          fallback.boostPressure,
        lambda:                 fallback.lambda,
      };
      liveDataRef.current = merged;
      setLiveData(merged);
      setRawPidData(real as Partial<LiveData>);
      setRawPidHex(rawHex as Partial<Record<keyof LiveData, string>>);
    } catch {
      // If polling fails, keep previous data
      setConnectionWarning("Live data could not be refreshed. Readings may be stale.");
    } finally {
      nativePollBusyRef.current = false;
    }
  }, []);

  const startWebLiveLoop = useCallback(() => {
    if (transportRef.current) {
      // ── Real BLE polling loop (Web Bluetooth) ──────────────────────────────
      pollingActiveRef.current = true;
      const transport = transportRef.current;
      const generation = ++pollGenerationRef.current;

      const PID_TO_FIELD: Record<string, keyof LiveData> = {
        "010C": "rpm",
        "010D": "speed",
        "0105": "coolantTemp",
        "0104": "engineLoad",
        "0111": "throttlePosition",
        "0142": "batteryVoltage",
        "010F": "intakeAirTemp",
        "0106": "fuelTrimShortTerm",
        "0107": "fuelTrimLongTerm",
        "010B": "intakeManifoldPressure",
        "0110": "airflowRate",
        "015C": "oilTemp",
      };

      (async () => {
        // Real readings remain unavailable until the adapter supplies them.
        const initial = Object.fromEntries(
          Object.keys(simulateLiveData(null)).map((key) => [key, NaN])
        ) as unknown as LiveData;
        liveDataRef.current = initial;
        setLiveData(initial);

        while (pollingActiveRef.current && transportRef.current === transport && generation === pollGenerationRef.current) {
          const cycleRaw: Partial<LiveData> = {};
          for (const pid of LIVE_POLL_SEQUENCE) {
            if (!pollingActiveRef.current || generation !== pollGenerationRef.current) break;
            try {
              webPollBusyRef.current = true;
              const raw = await transport.sendCommand(pid, 3000);
              if (generation !== pollGenerationRef.current) break;
              const val = parsePID(pid, raw);
              const field = PID_TO_FIELD[pid];
              if (field) {
                if (val !== null) {
                  setConnectionWarning(null);
                  cycleRaw[field] = val;
                  setSensorUpdatedAt((previous) => ({ ...previous, [field]: Date.now() }));
                  const next: LiveData = { ...liveDataRef.current!, [field]: val };
                  liveDataRef.current = next;
                  setLiveData(next);
                }
                // null means NO DATA — leave field absent in cycleRaw to mark unsupported
              }
            } catch {
              // Timeout or BLE error — keep polling other PIDs
              setConnectionWarning("An adapter request failed. Check the connection; stale readings are marked.");
            } finally {
              webPollBusyRef.current = false;
            }
          }
          if (generation !== pollGenerationRef.current) break;
          setRawPidData(cycleRaw);
          // Honour configurable poll interval between cycles
          await new Promise<void>((r) => setTimeout(r, pollIntervalRef.current));
        }
      })();
    }
  }, []);

  const startLiveStream = useCallback(() => {
    if (isLiveStreaming || scanBusyRef.current) return;
    setIsLiveStreaming(true);
    if (transportRef.current) {
      startWebLiveLoop();
    } else if (isRealModeRef.current && elm327Ref.current) {
      // ── Native BLE / Wi-Fi ELM327 polling ──────────────────────────────────
      pollRealLiveData();
      streamIntervalRef.current = setInterval(pollRealLiveData, pollIntervalMs);
    } else {
      // ── Simulation fallback ────────────────────────────────────────────────
      setLiveData(simulateLiveData(null));
      streamIntervalRef.current = setInterval(() => {
        const next = simulateLiveData(liveDataRef.current);
        liveDataRef.current = next;
        setLiveData(next);
      }, 500);
    }
  }, [isLiveStreaming, pollRealLiveData, pollIntervalMs, startWebLiveLoop]);

  const stopLiveStream = useCallback(() => {
    pollingActiveRef.current = false;
    pollGenerationRef.current++;
    setIsLiveStreaming(false);
    if (streamIntervalRef.current) {
      clearInterval(streamIntervalRef.current);
      streamIntervalRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!isLiveStreaming || !isRealModeRef.current || !elm327Ref.current) return;
    if (streamIntervalRef.current) clearInterval(streamIntervalRef.current);
    streamIntervalRef.current = setInterval(pollRealLiveData, pollIntervalMs);
    return () => {
      if (streamIntervalRef.current) clearInterval(streamIntervalRef.current);
    };
  }, [pollIntervalMs, isLiveStreaming, pollRealLiveData]);

  /**
   * Real VAG scan: walk every VAG control module over CAN/UDS, reading and
   * decoding each module's stored DTCs. Modules that don't answer are reported
   * as "not_found" rather than aborting the whole scan.
   */
  const scanVagModulesReal = useCallback(
    async (commander: ELM327) => {
      setIsSystemScanning(true);

      const initial: EcuScanEntry[] = VAG_ECUS.map((ecu) => ({
        ...ecu,
        status: "pending",
        faultCount: 0,
        dtcs: [],
        info: unreadEcuInfo(),
      }));
      setEcuScanResults(initial);

      const vag = new VagProtocol(commander);
      try {
        await vag.configure();
      } catch (error) {
        // Adapter couldn't switch to CAN mode — mark everything not_found.
        const failed = initial.map((e) => ({ ...e, status: "not_found" as const }));
        setEcuScanResults(failed);
        await saveEcuResults(failed);
        setIsSystemScanning(false);
        throw error;
      }

      const results: EcuScanEntry[] = [];
      for (const ecu of VAG_ECUS) {
        if (scanCancelledRef.current || !elm327Ref.current) throw new Error("Scan cancelled. Results are incomplete.");
        setEcuScanResults((prev) =>
          prev.map((e) => (e.address === ecu.address ? { ...e, status: "scanning" } : e))
        );

        const scan = await vag.scanModule(ecu.address);
        const dtcs: DTC[] = scan.dtcs.map((d) => ({
          code: d.code,
          description: lookupDTCDescription(d.code, "VAG"),
          severity: codeSeverity(d.code),
          system: codeSystem(d.code),
          pending: d.pending,
          storedAt: Date.now(),
          ecuAddress: ecu.address,
          ecuName: ecu.name,
          frequency: 1,
        }));

        const entry: EcuScanEntry = {
          ...ecu,
          status: scan.responded ? "found" : "not_found",
          scanError: scan.error,
          faultCount: dtcs.length,
          dtcs,
          info: unreadEcuInfo(),
        };
        results.push(entry);
        setEcuScanResults((prev) => prev.map((e) => (e.address === ecu.address ? entry : e)));
      }

      await saveEcuResults(results);
      setIsSystemScanning(false);
    },
    []
  );

  const scanAllECUs = useCallback(async () => {
    if (connectionStatus !== "connected" || scanBusyRef.current) return;
    scanBusyRef.current = true;
    scanCancelledRef.current = false;
    scanModeRef.current = isRealModeRef.current || transportRef.current ? "real" : "simulated";
    setScanMode(scanModeRef.current);
    pollingActiveRef.current = false;
    pollGenerationRef.current++;
    try {
    while (nativePollBusyRef.current || webPollBusyRef.current) {
      await new Promise<void>((resolve) => setTimeout(resolve, 50));
    }

    const activeVeh = vehicles.find((v) => v.id === activeVehicleId);
    const mfr = activeVeh?.manufacturer ?? "generic";

    if (isRealModeRef.current && elm327Ref.current) {
      // ── Real VAG multi-module scan (CAN / UDS) ───────────────────────────
      if (mfr === "VAG") {
        await scanVagModulesReal(elm327Ref.current);
        return;
      }

      setIsSystemScanning(true);
      const ecmEntry: EcuScanEntry = {
        address: "01",
        name: "Engine Control Module",
        shortName: "ECM",
        system: "Powertrain",
        status: "scanning",
        faultCount: 0,
        dtcs: [],
        info: unreadEcuInfo(),
      };
      setEcuScanResults([ecmEntry]);

      try {
        const stored = await elm327Ref.current.readStoredDTCs();
        const pending = await elm327Ref.current.readPendingDTCs();
        if (scanCancelledRef.current) throw new Error("Scan cancelled. Results are incomplete.");

        const storedDTCs: DTC[] = stored.map((code) => ({
          code,
          description: `Fault code ${code}`,
          severity: codeSeverity(code),
          system: codeSystem(code),
          pending: false,
          storedAt: Date.now(),
          ecuAddress: "01",
          ecuName: "Engine Control Module",
          frequency: 1,
        }));

        const pendingCodes = pending.filter((c) => !stored.includes(c));
        const pendingDTCs: DTC[] = pendingCodes.map((code) => ({
          code,
          description: `Pending fault code ${code}`,
          severity: codeSeverity(code),
          system: codeSystem(code),
          pending: true,
          storedAt: Date.now(),
          ecuAddress: "01",
          ecuName: "Engine Control Module",
          frequency: 1,
        }));

        const allDtcs = [...storedDTCs, ...pendingDTCs];
        const result: EcuScanEntry = {
          ...ecmEntry,
          status: "found",
          faultCount: allDtcs.length,
          dtcs: allDtcs,
        };
        setEcuScanResults([result]);
        await saveEcuResults([result]);
      } catch (error) {
        const failed: EcuScanEntry = { ...ecmEntry, status: "not_found" };
        setEcuScanResults([failed]);
        throw error;
      } finally {
        setIsSystemScanning(false);
      }
      return;
    }

    const activeVehicle = vehicles.find((v) => v.id === activeVehicleId);
    const manufacturer = activeVehicle?.manufacturer ?? "generic";
    const ecuList =
      manufacturer === "VAG"
        ? VAG_ECUS
        : manufacturer === "BMW"
        ? BMW_ECUS
        : [{ address: "01", name: "Engine Control Module", shortName: "ECM", system: "Powertrain" }];

    setIsSystemScanning(true);
    const initial: EcuScanEntry[] = ecuList.map((ecu) => ({
      ...ecu,
      status: "pending",
      faultCount: 0,
      dtcs: [],
      info: transportRef.current ? unreadEcuInfo() : generateEcuInfo(ecu.address),
    }));
    setEcuScanResults(initial);

    const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

    if (transportRef.current) {
      // ── Real OBD Mode 03 DTC scan (Web Bluetooth) ────────────────────────
      const transport = transportRef.current;

      // Pause live polling while scanning
      pollingActiveRef.current = false;
      await delay(300);

      // Mode 03 = stored DTCs, Mode 07 = pending DTCs
      let storedCodes: string[] = [];
      let pendingCodes: string[] = [];
      try {
        const storedResp = await transport.sendCommand("03", 6000);
        if (!/(?:^|[\r\n :])43[0-9a-f\s]/i.test(storedResp)) throw new Error("No valid stored-code response");
        storedCodes = parseDTCs(storedResp);
      } catch (error) {
        throw new Error(`Stored fault scan failed: ${String(error)}`);
      }
      try {
        const pendingResp = await transport.sendCommand("07", 6000);
        if (!/(?:^|[\r\n :])47[0-9a-f\s]/i.test(pendingResp)) throw new Error("No valid pending-code response");
        pendingCodes = parseDTCs(pendingResp);
      } catch (error) {
        throw new Error(`Pending fault scan failed: ${String(error)}`);
      }

      // Map codes to DTC objects and assign to ECM (ECU 01)
      const toDTC = (code: string, isPending: boolean): DTC => ({
        code,
        description: lookupDTCDescription(code, manufacturer),
        severity: isPending ? "warning" : codeSeverity(code),
        system: codeSystem(code),
        pending: isPending,
        storedAt: Date.now(),
        ecuAddress: "01",
        ecuName: "Engine Control Module",
        frequency: 1,
      });

      const allDtcs = [
        ...storedCodes.map((c) => toDTC(c, false)),
        ...pendingCodes
          .filter((c) => !storedCodes.includes(c))
          .map((c) => toDTC(c, true)),
      ];

      // Animate through ECU list — only ECU 01 gets real faults; rest are "not_found"
      for (let i = 0; i < ecuList.length; i++) {
        if (scanCancelledRef.current) throw new Error("Scan cancelled. Results are incomplete.");
        const addr = ecuList[i].address;
        setEcuScanResults((prev) =>
          prev.map((e) => (e.address === addr ? { ...e, status: "scanning" } : e))
        );
        await delay(200 + Math.random() * 100);

        const isEngineEcu = addr === "01" || addr === "0x12";
        const dtcs = isEngineEcu ? allDtcs : [];
        setEcuScanResults((prev) =>
          prev.map((e) =>
            e.address === addr
              ? {
                  ...e,
                  status: dtcs.length > 0 || isEngineEcu ? "found" : "not_found",
                  faultCount: dtcs.length,
                  dtcs,
                  info: unreadEcuInfo(),
                }
              : e
          )
        );
      }

      const finalResults = ecuList.map((ecu) => {
        const isEngine = ecu.address === "01" || ecu.address === "0x12";
        return {
          ...ecu,
          status: (isEngine ? "found" : "not_found") as EcuScanEntry["status"],
          faultCount: isEngine ? allDtcs.length : 0,
          dtcs: isEngine ? allDtcs : [],
          info: unreadEcuInfo(),
        };
      });
      setIsSystemScanning(false);
      await saveEcuResults(finalResults);
    } else {
      // ── Simulation fallback ────────────────────────────────────────────────
      const fullResults = buildEcuScanResults(manufacturer, liveDataRef.current);

      for (let i = 0; i < ecuList.length; i++) {
        if (scanCancelledRef.current) throw new Error("Scan cancelled. Results are incomplete.");
        const addr = ecuList[i].address;
        setEcuScanResults((prev) =>
          prev.map((e) => (e.address === addr ? { ...e, status: "scanning" } : e))
        );
        await delay(180 + Math.random() * 120);
        const result = fullResults.find((r) => r.address === addr);
        if (result) {
          setEcuScanResults((prev) =>
            prev.map((e) => (e.address === addr ? result : e))
          );
        }
      }

      setIsSystemScanning(false);
      await saveEcuResults(fullResults);
    }
    } finally {
      scanBusyRef.current = false;
      setIsSystemScanning(false);
      if (isLiveStreaming && transportRef.current) startWebLiveLoop();
    }
  }, [connectionStatus, vehicles, activeVehicleId, isLiveStreaming, startWebLiveLoop]);

  const clearAllECUs = useCallback(async () => {
    if (scanBusyRef.current) throw new Error("Wait for the scan to finish.");
    await saveEcuResults([]);
    setEcuScanResults([]);
    scanModeRef.current = null;
    setScanMode(null);
  }, []);

  /**
   * One-tap demo: seeds a sample VAG vehicle (if the garage is empty), runs the
   * simulated ELM327 handshake, populates a full ECU scan, and starts the live
   * data stream — so the entire app can be reviewed without real hardware.
   * Self-contained (uses refs) to avoid stale-closure sequencing issues.
   */
  const startDemo = useCallback(async () => {
    // 0. Defensively tear down any existing real transport / live stream so the
    //    demo never crosses over with a real adapter session.
    pollingActiveRef.current = false;
    stopWifiLatencyMonitor();
    if (streamIntervalRef.current) {
      clearInterval(streamIntervalRef.current);
      streamIntervalRef.current = null;
    }
    setIsLiveStreaming(false);
    if (transportRef.current) {
      try { transportRef.current.close(); } catch {}
      transportRef.current = null;
    }
    if (elm327Ref.current) {
      try { elm327Ref.current.disconnect(); } catch {}
      elm327Ref.current = null;
    }

    // 1. Ensure there is an active vehicle; seed a demo VAG vehicle if needed.
    let manufacturer: Manufacturer;
    const existing = vehiclesRef.current.find((v) => v.id === activeVehicleIdRef.current);
    if (existing) {
      manufacturer = existing.manufacturer ?? "generic";
    } else {
      const demoVehicle: Vehicle = {
        id: generateId(),
        year: "2018",
        make: "Volkswagen",
        model: "Golf GTI",
        vin: "WVWZZZ1KZAW000000",
        engine: "2.0 TSI (CCZB)",
        color: "Tornado Red",
        notes: "Demo vehicle — added automatically to preview the app.",
        manufacturer: "VAG",
        createdAt: Date.now(),
      };
      manufacturer = "VAG";
      const nextVehicles = [demoVehicle, ...vehiclesRef.current];
      vehiclesRef.current = nextVehicles;
      setVehicles(nextVehicles);
      await saveVehicles(nextVehicles);
      activeVehicleIdRef.current = demoVehicle.id;
      setActiveVehicleIdState(demoVehicle.id);
      await AsyncStorage.setItem("activeVehicleId", demoVehicle.id);
    }

    // 2. Simulated handshake + connection state.
    setConnectionStatus("connecting");
    setDetectedProtocol(null);
    setAdapterName("Simulated ELM327 (Demo)");
    await runSimulatedHandshake("Simulated ELM327 (Demo)");
    isRealModeRef.current = false;
    setIsRealAdapter(false);
    setConnectionMode("simulated");
    setConnectionStatus("connected");

    // 3. Build & briefly animate a full ECU scan for this manufacturer.
    scanModeRef.current = "simulated";
    setScanMode("simulated");
    const fullResults = buildEcuScanResults(manufacturer, liveDataRef.current);
    setIsSystemScanning(true);
    setEcuScanResults(fullResults.map((e) => ({ ...e, status: "pending", faultCount: 0, dtcs: [] })));
    const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
    for (let i = 0; i < fullResults.length; i++) {
      const addr = fullResults[i].address;
      setEcuScanResults((prev) => prev.map((e) => (e.address === addr ? { ...e, status: "scanning" } : e)));
      await delay(120);
      setEcuScanResults((prev) => prev.map((e) => (e.address === addr ? fullResults[i] : e)));
    }
    setIsSystemScanning(false);
    await saveEcuResults(fullResults);

    // 4. Start the simulated live data stream.
    startLiveStream();
  }, [runSimulatedHandshake, startLiveStream, stopWifiLatencyMonitor]);

  const dtcs = ecuScanResults.flatMap((e) => e.dtcs);
  const isScanning = isSystemScanning;

  const generateReport = useCallback((): HealthReport | null => {
    if (!activeVehicleId) return null;
    const vehicle = vehicles.find((v) => v.id === activeVehicleId);
    if (!vehicle) return null;

    const allDtcs = ecuScanResults.flatMap((e) => e.dtcs);
    const criticalCount = allDtcs.filter((d) => d.severity === "critical").length;
    const warningCount = allDtcs.filter((d) => d.severity === "warning").length;
    const overallStatus = !scanMode && ecuScanResults.length ? "INCOMPLETE" : assessScan(ecuScanResults);
    const modeLabel = scanMode === "real" ? "real adapter" : scanMode === "simulated" ? "DEMO — simulated, not vehicle evidence" : "scan source unverified";

    const summary = `Vehicle health assessment for ${vehicle.year} ${vehicle.make} ${vehicle.model} [${vehicle.manufacturer}] (VIN: ${vehicle.vin || "N/A"}). Protocol: ${detectedProtocol ?? "Unknown"} (${modeLabel}). Overall status: ${overallStatus}. Scanned ${ecuScanResults.filter((e) => e.status === "found").length} ECUs. Found ${allDtcs.length} fault code(s): ${criticalCount} critical, ${warningCount} warning.${liveData ? ` Engine: ${Math.round(liveData.rpm)} RPM, coolant: ${Math.round(liveData.coolantTemp)}°C, battery: ${liveData.batteryVoltage.toFixed(1)}V.` : ""}`;

    const aiPayload = {
      schema_version: "2.0",
      report_type: "vehicle_health",
      generated_at: new Date().toISOString(),
      connection_mode: scanMode ?? "unknown",
      vehicle: {
        year: vehicle.year,
        make: vehicle.make,
        model: vehicle.model,
        vin: vehicle.vin,
        engine: vehicle.engine,
        manufacturer_group: vehicle.manufacturer,
      },
      diagnostic_protocol: detectedProtocol ?? "unknown",
      overall_status: overallStatus,
      ecu_scan_summary: {
        total_ecus_scanned: ecuScanResults.length,
        ecus_found: ecuScanResults.filter((e) => e.status === "found").length,
        ecus_with_faults: ecuScanResults.filter((e) => e.faultCount > 0).length,
      },
      ecu_details: ecuScanResults.filter((e) => e.status === "found").map((e) => ({
        address: e.address,
        name: e.name,
        system: e.system,
        part_number: e.info.partNumber,
        software_version: e.info.softwareVersion,
        coding: e.info.coding,
        fault_count: e.faultCount,
        fault_codes: e.dtcs.map((d) => ({
          code: d.code,
          description: d.description,
          severity: d.severity,
          system: d.system,
          is_pending: d.pending,
          frequency: d.frequency ?? 0,
          vag_address: d.vagAddress,
          bmw_hex_code: d.bmwHexCode,
          freeze_frame: d.freezeFrame,
        })),
      })),
      live_data_snapshot: liveData,
      recommendations:
        criticalCount > 0
          ? ["Immediate service required — critical fault codes detected"]
          : warningCount > 0
          ? ["Schedule service appointment — warning fault codes present"]
           : [overallStatus === "NO FAULTS DETECTED"
             ? "No faults detected in checked systems. This is not a full mechanical assessment."
             : "Complete a successful diagnostic scan before drawing conclusions about vehicle condition."],
    };

    const report: HealthReport = {
      status: overallStatus,
      vehicleSnapshot: { ...vehicle },
      id: generateId(),
      vehicleId: activeVehicleId,
      generatedAt: Date.now(),
      dtcs: allDtcs,
      liveData: liveData ?? ({} as LiveData),
      summary,
      aiPayload,
    };

    const next = [report, ...reports];
    setReports(next);
    void saveReports(next).catch(() => Alert.alert("Report not saved", "Storage failed. Share this report now to keep a copy."));
    return report;
  }, [activeVehicleId, vehicles, ecuScanResults, liveData, detectedProtocol, reports, connectionMode, scanMode]);

  const clearEngineCodes = useCallback(async () => {
    if (scanBusyRef.current) throw new Error("Wait for the current scan to finish.");
    const commander = elm327Ref.current ?? transportRef.current;
    if (!commander || connectionStatus !== "connected") throw new Error("Connect a real adapter first.");
    if ((liveDataRef.current?.speed ?? 0) > 0 || (liveDataRef.current?.rpm ?? 0) > 0) {
      throw new Error("Stop the vehicle and switch the engine off before clearing codes.");
    }
    scanBusyRef.current = true;
    setIsSystemScanning(true);
    pollingActiveRef.current = false;
    pollGenerationRef.current++;
    try {
      while (nativePollBusyRef.current || webPollBusyRef.current) {
        await new Promise<void>((resolve) => setTimeout(resolve, 50));
      }
      if (commander !== (elm327Ref.current ?? transportRef.current)) throw new Error("The adapter disconnected.");
      await clearEngineFaults(commander, async () => {
        const before = generateReport();
        if (!before) throw new Error("Select the connected vehicle before clearing.");
        await saveReports([before, ...reports]);
      });
    } finally {
      scanBusyRef.current = false;
      setIsSystemScanning(false);
      if (isLiveStreaming && transportRef.current) startWebLiveLoop();
    }
    await scanAllECUs();
  }, [connectionStatus, generateReport, reports, scanAllECUs, isLiveStreaming, startWebLiveLoop]);

  const deleteReport = useCallback(
    async (id: string) => {
      const next = reports.filter((r) => r.id !== id);
      setReports(next);
      await saveReports(next);
    },
    [reports]
  );

  return (
    <OBDContext.Provider
      value={{
        connectionStatus,
        adapterName,
        detectedProtocol,
        protocolSteps,
        isRealAdapter,
        connect,
        connectBluetooth,
        disconnect,
        connectionMode,
        wifiLatencyMs,
        connectionWarning,
        discoveredAdapters,
        isAdapterScanning,
        scanForAdapters,
        bleAvailable: isBleAvailable(),
        bluetoothPermission,
        bluetoothPermissionMessage,
        vehicles,
        activeVehicleId,
        setActiveVehicleId,
        addVehicle,
        updateVehicle,
        deleteVehicle,
        liveData,
        rawPidData,
        sensorUpdatedAt,
        rawPidHex,
        isLiveStreaming,
        startLiveStream,
        stopLiveStream,
        pollIntervalMs,
        setPollIntervalMs: (ms: 200 | 500 | 1000) => setPollIntervalMs(ms),
        ecuScanResults,
        isSystemScanning,
        scanAllECUs,
        cancelScan: () => { scanCancelledRef.current = true; },
        clearAllECUs,
        clearEngineCodes,
        startDemo,
        dtcs,
        isScanning,
        reports,
        generateReport,
        deleteReport,
      }}
    >
      {children}
    </OBDContext.Provider>
  );
}

export function useOBD() {
  const ctx = useContext(OBDContext);
  if (!ctx) throw new Error("useOBD must be used within OBDProvider");
  return ctx;
}
