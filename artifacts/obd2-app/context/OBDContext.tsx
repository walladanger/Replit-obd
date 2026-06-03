import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

export interface Vehicle {
  id: string;
  year: string;
  make: string;
  model: string;
  vin: string;
  engine: string;
  color: string;
  notes: string;
  createdAt: number;
}

export interface DTC {
  code: string;
  description: string;
  severity: "critical" | "warning" | "info";
  system: string;
  pending: boolean;
  storedAt: number;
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

  // DTCs
  dtcs: DTC[];
  scanDTCs: () => Promise<void>;
  clearDTCs: () => Promise<void>;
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
  };

  const clamp = (v: number, min: number, max: number) =>
    Math.max(min, Math.min(max, v));
  const jitter = (v: number, delta: number) =>
    v + (Math.random() - 0.5) * 2 * delta;

  return {
    rpm: clamp(jitter(prev.rpm, 80), 650, 6500),
    speed: clamp(jitter(prev.speed, 3), 0, 200),
    coolantTemp: clamp(jitter(prev.coolantTemp, 1), 75, 110),
    throttlePosition: clamp(jitter(prev.throttlePosition, 2), 10, 100),
    fuelTrimShortTerm: clamp(jitter(prev.fuelTrimShortTerm, 1), -10, 10),
    fuelTrimLongTerm: clamp(jitter(prev.fuelTrimLongTerm, 0.5), -10, 10),
    intakeManifoldPressure: clamp(
      jitter(prev.intakeManifoldPressure, 3),
      30,
      200
    ),
    airflowRate: clamp(jitter(prev.airflowRate, 0.5), 1, 50),
    engineLoad: clamp(jitter(prev.engineLoad, 2), 10, 100),
    batteryVoltage: clamp(jitter(prev.batteryVoltage, 0.05), 11.5, 15.0),
    oxygenSensor: clamp(jitter(prev.oxygenSensor, 0.05), 0.0, 1.0),
    timingAdvance: clamp(jitter(prev.timingAdvance, 1), -10, 40),
  };
}

const SAMPLE_DTCS: DTC[] = [
  {
    code: "P0300",
    description: "Random/Multiple Cylinder Misfire Detected",
    severity: "critical",
    system: "Ignition",
    pending: false,
    storedAt: Date.now() - 86400000,
  },
  {
    code: "P0171",
    description: "System Too Lean (Bank 1)",
    severity: "warning",
    system: "Fuel System",
    pending: false,
    storedAt: Date.now() - 172800000,
  },
  {
    code: "P0420",
    description: "Catalyst System Efficiency Below Threshold (Bank 1)",
    severity: "warning",
    system: "Emission",
    pending: true,
    storedAt: Date.now() - 3600000,
  },
];

export function OBDProvider({ children }: { children: React.ReactNode }) {
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>("disconnected");
  const [adapterName, setAdapterName] = useState<string | null>(null);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [activeVehicleId, setActiveVehicleIdState] = useState<string | null>(
    null
  );
  const [liveData, setLiveData] = useState<LiveData | null>(null);
  const [isLiveStreaming, setIsLiveStreaming] = useState(false);
  const [dtcs, setDtcs] = useState<DTC[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [reports, setReports] = useState<HealthReport[]>([]);

  const liveDataRef = useRef<LiveData | null>(null);
  const streamIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    loadFromStorage();
  }, []);

  const loadFromStorage = async () => {
    try {
      const [vData, aId, rData, dData] = await Promise.all([
        AsyncStorage.getItem("vehicles"),
        AsyncStorage.getItem("activeVehicleId"),
        AsyncStorage.getItem("reports"),
        AsyncStorage.getItem("dtcs"),
      ]);
      if (vData) setVehicles(JSON.parse(vData));
      if (aId) setActiveVehicleIdState(aId);
      if (rData) setReports(JSON.parse(rData));
      if (dData) setDtcs(JSON.parse(dData));
    } catch {}
  };

  const saveVehicles = async (v: Vehicle[]) => {
    await AsyncStorage.setItem("vehicles", JSON.stringify(v));
  };
  const saveReports = async (r: HealthReport[]) => {
    await AsyncStorage.setItem("reports", JSON.stringify(r));
  };
  const saveDtcs = async (d: DTC[]) => {
    await AsyncStorage.setItem("dtcs", JSON.stringify(d));
  };

  const connect = useCallback(async (name: string) => {
    setConnectionStatus("connecting");
    setAdapterName(name);
    await new Promise((r) => setTimeout(r, 2000));
    setConnectionStatus("connected");
  }, []);

  const disconnect = useCallback(() => {
    setConnectionStatus("disconnected");
    setAdapterName(null);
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
        if (newActive)
          await AsyncStorage.setItem("activeVehicleId", newActive);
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

  useEffect(() => {
    liveDataRef.current = liveData;
  }, [liveData]);

  const stopLiveStream = useCallback(() => {
    setIsLiveStreaming(false);
    if (streamIntervalRef.current) {
      clearInterval(streamIntervalRef.current);
      streamIntervalRef.current = null;
    }
  }, []);

  const scanDTCs = useCallback(async () => {
    setIsScanning(true);
    await new Promise((r) => setTimeout(r, 2500));
    const found = connectionStatus === "connected" ? SAMPLE_DTCS : [];
    setDtcs(found);
    await saveDtcs(found);
    setIsScanning(false);
  }, [connectionStatus]);

  const clearDTCs = useCallback(async () => {
    setIsScanning(true);
    await new Promise((r) => setTimeout(r, 1500));
    setDtcs([]);
    await saveDtcs([]);
    setIsScanning(false);
  }, []);

  const generateReport = useCallback((): HealthReport | null => {
    if (!activeVehicleId) return null;
    const vehicle = vehicles.find((v) => v.id === activeVehicleId);
    if (!vehicle) return null;

    const criticalCount = dtcs.filter((d) => d.severity === "critical").length;
    const warningCount = dtcs.filter((d) => d.severity === "warning").length;

    const overallStatus =
      criticalCount > 0
        ? "CRITICAL"
        : warningCount > 0
        ? "WARNING"
        : "HEALTHY";

    const summary = `Vehicle health assessment for ${vehicle.year} ${vehicle.make} ${vehicle.model} (VIN: ${vehicle.vin || "N/A"}). Overall status: ${overallStatus}. Found ${dtcs.length} fault code(s): ${criticalCount} critical, ${warningCount} warning. ${liveData ? `Engine running at ${Math.round(liveData.rpm)} RPM, coolant at ${Math.round(liveData.coolantTemp)}°C, battery ${liveData.batteryVoltage.toFixed(1)}V.` : ""}`;

    const aiPayload = {
      schema_version: "1.0",
      report_type: "vehicle_health",
      generated_at: new Date().toISOString(),
      vehicle: {
        year: vehicle.year,
        make: vehicle.make,
        model: vehicle.model,
        vin: vehicle.vin,
        engine: vehicle.engine,
      },
      overall_status: overallStatus,
      fault_codes: dtcs.map((d) => ({
        code: d.code,
        description: d.description,
        severity: d.severity,
        system: d.system,
        is_pending: d.pending,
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
      dtcs,
      liveData: liveData ?? ({} as LiveData),
      summary,
      aiPayload,
    };

    const next = [report, ...reports];
    setReports(next);
    saveReports(next);
    return report;
  }, [activeVehicleId, vehicles, dtcs, liveData, reports]);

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
        dtcs,
        scanDTCs,
        clearDTCs,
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
