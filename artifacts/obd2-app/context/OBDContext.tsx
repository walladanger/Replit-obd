import AsyncStorage from "@react-native-async-storage/async-storage";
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
  buildProtocolSteps,
  getManufacturerProtocol,
} from "@/protocols";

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
  id: string;
  vehicleId: string;
  generatedAt: number;
  dtcs: DTC[];
  liveData: LiveData;
  summary: string;
  aiPayload: object;
}

export type ConnectionStatus = "disconnected" | "connecting" | "connected";

interface OBDContextType {
  // Connection
  connectionStatus: ConnectionStatus;
  adapterName: string | null;
  detectedProtocol: string | null;
  protocolSteps: ProtocolDetectionStep[];
  connect: (name: string) => Promise<void>;
  disconnect: () => void;

  // Vehicles
  vehicles: Vehicle[];
  activeVehicleId: string | null;
  setActiveVehicleId: (id: string) => void;
  addVehicle: (v: Omit<Vehicle, "id" | "createdAt">) => void;
  updateVehicle: (id: string, v: Partial<Vehicle>) => void;
  deleteVehicle: (id: string) => void;

  // Live data
  liveData: LiveData | null;
  isLiveStreaming: boolean;
  startLiveStream: () => void;
  stopLiveStream: () => void;

  // ECU system scan
  ecuScanResults: EcuScanEntry[];
  isSystemScanning: boolean;
  scanAllECUs: () => Promise<void>;
  clearAllECUs: () => Promise<void>;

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
  // generic — single engine ECU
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

export function OBDProvider({ children }: { children: React.ReactNode }) {
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>("disconnected");
  const [adapterName, setAdapterName] = useState<string | null>(null);
  const [detectedProtocol, setDetectedProtocol] = useState<string | null>(null);
  const [protocolSteps, setProtocolSteps] = useState<ProtocolDetectionStep[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [activeVehicleId, setActiveVehicleIdState] = useState<string | null>(null);
  const [liveData, setLiveData] = useState<LiveData | null>(null);
  const [isLiveStreaming, setIsLiveStreaming] = useState(false);
  const [ecuScanResults, setEcuScanResults] = useState<EcuScanEntry[]>([]);
  const [isSystemScanning, setIsSystemScanning] = useState(false);
  const [reports, setReports] = useState<HealthReport[]>([]);

  const liveDataRef = useRef<LiveData | null>(null);
  const streamIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const vehiclesRef = useRef<Vehicle[]>([]);
  const activeVehicleIdRef = useRef<string | null>(null);

  useEffect(() => { vehiclesRef.current = vehicles; }, [vehicles]);
  useEffect(() => { activeVehicleIdRef.current = activeVehicleId; }, [activeVehicleId]);

  useEffect(() => { loadFromStorage(); }, []);

  const loadFromStorage = async () => {
    try {
      const [vData, aId, rData, ecuData] = await Promise.all([
        AsyncStorage.getItem("vehicles"),
        AsyncStorage.getItem("activeVehicleId"),
        AsyncStorage.getItem("reports"),
        AsyncStorage.getItem("ecuScanResults"),
      ]);
      if (vData) {
        const parsed = JSON.parse(vData).map((v: any) => ({
          ...v,
          manufacturer: v.manufacturer ?? "generic",
        }));
        setVehicles(parsed);
      }
      if (aId) setActiveVehicleIdState(aId);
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
    await AsyncStorage.setItem("ecuScanResults", JSON.stringify(e));
  };

  const connect = useCallback(async (name: string) => {
    setConnectionStatus("connecting");
    setAdapterName(name);
    setDetectedProtocol(null);

    const steps = buildProtocolSteps(name);
    setProtocolSteps(steps);

    const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

    const updateStep = (id: string, status: ProtocolDetectionStep["status"], text?: string) => {
      setProtocolSteps((prev) =>
        prev.map((s) => (s.id === id ? { ...s, status, ...(text ? { text } : {}) } : s))
      );
    };

    updateStep("connect", "done");
    await delay(300);
    updateStep("reset", "running");
    await delay(600);
    updateStep("reset", "done", "ATZ — ELM327 v2.2 OK");
    await delay(200);
    updateStep("elm", "running");
    await delay(500);
    updateStep("elm", "done", "ELM327 v2.2 identified");
    await delay(200);
    updateStep("headers", "running");
    await delay(400);
    updateStep("headers", "done", "Headers enabled");
    await delay(200);
    updateStep("protocol", "running");
    await delay(500);
    updateStep("protocol", "done", "ATSP0 — Auto-detect active");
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

    setConnectionStatus("connected");
  }, []);

  const disconnect = useCallback(() => {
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
  }, []);

  const setActiveVehicleId = useCallback(async (id: string) => {
    setActiveVehicleIdState(id);
    await AsyncStorage.setItem("activeVehicleId", id);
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
      const next = vehicles.filter((x) => x.id !== id);
      setVehicles(next);
      await saveVehicles(next);
      if (activeVehicleId === id) {
        const newActive = next[0]?.id ?? null;
        setActiveVehicleIdState(newActive);
        if (newActive) await AsyncStorage.setItem("activeVehicleId", newActive);
        else await AsyncStorage.removeItem("activeVehicleId");
      }
    },
    [vehicles, activeVehicleId]
  );

  const startLiveStream = useCallback(() => {
    if (isLiveStreaming) return;
    setIsLiveStreaming(true);
    setLiveData(simulateLiveData(null));
    streamIntervalRef.current = setInterval(() => {
      const next = simulateLiveData(liveDataRef.current);
      liveDataRef.current = next;
      setLiveData(next);
    }, 500);
  }, [isLiveStreaming]);

  useEffect(() => { liveDataRef.current = liveData; }, [liveData]);

  const stopLiveStream = useCallback(() => {
    setIsLiveStreaming(false);
    if (streamIntervalRef.current) {
      clearInterval(streamIntervalRef.current);
      streamIntervalRef.current = null;
    }
  }, []);

  const scanAllECUs = useCallback(async () => {
    if (connectionStatus !== "connected") return;
    const activeVehicle = vehicles.find((v) => v.id === activeVehicleId);
    const manufacturer = activeVehicle?.manufacturer ?? "generic";
    const ecuList = manufacturer === "VAG" ? VAG_ECUS : manufacturer === "BMW" ? BMW_ECUS : [{ address: "01", name: "Engine Control Module", shortName: "ECM", system: "Powertrain" }];

    setIsSystemScanning(true);
    // Init all as pending
    const initial: EcuScanEntry[] = ecuList.map((ecu) => ({
      ...ecu,
      status: "pending",
      faultCount: 0,
      dtcs: [],
      info: generateEcuInfo(ecu.address),
    }));
    setEcuScanResults(initial);

    const fullResults = buildEcuScanResults(manufacturer, liveDataRef.current);
    const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

    for (let i = 0; i < ecuList.length; i++) {
      const addr = ecuList[i].address;
      // Mark as scanning
      setEcuScanResults((prev) =>
        prev.map((e) => (e.address === addr ? { ...e, status: "scanning" } : e))
      );
      await delay(180 + Math.random() * 120);
      // Apply final result
      const result = fullResults.find((r) => r.address === addr);
      if (result) {
        setEcuScanResults((prev) =>
          prev.map((e) => (e.address === addr ? result : e))
        );
      }
    }

    setIsSystemScanning(false);
    await saveEcuResults(fullResults);
  }, [connectionStatus, vehicles, activeVehicleId]);

  const clearAllECUs = useCallback(async () => {
    const cleared = ecuScanResults.map((e) => ({ ...e, dtcs: [], faultCount: 0 }));
    setEcuScanResults(cleared);
    await saveEcuResults(cleared);
  }, [ecuScanResults]);

  // Flat DTC list aggregated from all ECU scans (for reports)
  const dtcs = ecuScanResults.flatMap((e) => e.dtcs);
  const isScanning = isSystemScanning;

  const generateReport = useCallback((): HealthReport | null => {
    if (!activeVehicleId) return null;
    const vehicle = vehicles.find((v) => v.id === activeVehicleId);
    if (!vehicle) return null;

    const allDtcs = ecuScanResults.flatMap((e) => e.dtcs);
    const criticalCount = allDtcs.filter((d) => d.severity === "critical").length;
    const warningCount = allDtcs.filter((d) => d.severity === "warning").length;
    const overallStatus = criticalCount > 0 ? "CRITICAL" : warningCount > 0 ? "WARNING" : "HEALTHY";

    const summary = `Vehicle health assessment for ${vehicle.year} ${vehicle.make} ${vehicle.model} [${vehicle.manufacturer}] (VIN: ${vehicle.vin || "N/A"}). Protocol: ${detectedProtocol ?? "Unknown"}. Overall status: ${overallStatus}. Scanned ${ecuScanResults.filter((e) => e.status === "found").length} ECUs. Found ${allDtcs.length} fault code(s): ${criticalCount} critical, ${warningCount} warning.${liveData ? ` Engine: ${Math.round(liveData.rpm)} RPM, coolant: ${Math.round(liveData.coolantTemp)}°C, battery: ${liveData.batteryVoltage.toFixed(1)}V.` : ""}`;

    const aiPayload = {
      schema_version: "2.0",
      report_type: "vehicle_health",
      generated_at: new Date().toISOString(),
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
          : ["Vehicle appears healthy — routine maintenance recommended"],
    };

    const report: HealthReport = {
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
    saveReports(next);
    return report;
  }, [activeVehicleId, vehicles, ecuScanResults, liveData, reports, detectedProtocol]);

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
        connect,
        disconnect,
        vehicles,
        activeVehicleId,
        setActiveVehicleId,
        addVehicle,
        updateVehicle,
        deleteVehicle,
        liveData,
        isLiveStreaming,
        startLiveStream,
        stopLiveStream,
        ecuScanResults,
        isSystemScanning,
        scanAllECUs,
        clearAllECUs,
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
