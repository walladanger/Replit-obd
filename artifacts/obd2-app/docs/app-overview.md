# App Overview

## Purpose

A cross-platform (Android / Windows) OBD2 diagnostics app for **VAG** and **BMW**
vehicles, with a generic OBD-II fallback. It connects to an ELM327-style adapter
over Bluetooth Low Energy or Wi-Fi, streams live engine data, scans control
modules for diagnostic trouble codes (DTCs), and generates health reports. A
fully functional **simulation mode** runs the entire UI with no hardware.

## Tech stack

- **Expo / React Native** with **Expo Router** (file-based navigation)
- **TypeScript** (strict)
- **react-native-ble-plx** — native BLE GATT transport
- **Web Bluetooth API** — alternate BLE transport (browser/PWA contexts)
- **react-native-tcp-socket** — Wi-Fi (TCP) adapter transport
- **@react-native-async-storage/async-storage** — local persistence
- **@expo-google-fonts/inter** — Inter font family
- **@tanstack/react-query** — async state plumbing
- Part of a **pnpm monorepo**; package name `@workspace/obd2-app`, import alias `@/` → `artifacts/obd2-app/`

## Navigation & screens

Expo Router with a bottom tab navigator. Routes:

```
app/
├── _layout.tsx           Root layout: providers (OBDProvider), fonts, error boundary
├── (tabs)/
│   ├── _layout.tsx       Bottom tab bar
│   ├── index.tsx         Dashboard — live gauges (see dashboard-ui.md)
│   ├── faults.tsx        Fault scan — per-ECU DTC scan results
│   ├── reports.tsx       Saved health reports
│   └── vehicles.tsx      Vehicle garage — add / edit / select active vehicle
├── connection.tsx        Adapter discovery & connection screen
└── +not-found.tsx        Fallback route
```

| Screen | Role |
|---|---|
| **Dashboard** (`index`) | Real-time gauge grid; start/stop live streaming; poll-interval selector. |
| **Faults** (`faults`) | Runs a full multi-ECU scan; lists each control module's status and DTCs. |
| **Reports** (`reports`) | Saved, shareable vehicle health reports with an AI payload. |
| **Vehicles** (`vehicles`) | CRUD for vehicles; sets the active vehicle (drives manufacturer-specific behavior). |
| **Connection** (`connection`) | Scans for BLE/Wi-Fi adapters, shows the live handshake step list, connects. |

## Central state — `context/OBDContext.tsx`

A single React context (`OBDProvider` / `useOBD`) owns all connection and data
state. It exposes connection status, the active adapter, live data, scan results,
vehicles, reports, and all the actions (`connect`, `disconnect`, `startLiveStream`,
`stopLiveStream`, `scanAllECUs`, vehicle CRUD, report generation).

It supports three data sources behind one interface:

1. **Native ELM327** (`isRealModeRef`) — BLE or Wi-Fi via the `ELM327` class.
2. **Web Bluetooth** (`transportRef`) — the `OBDTransport` from `services/webBluetooth.ts`.
3. **Simulation** — `simulateLiveData()` generates plausible, drifting values.

### Connection modes

- `connectionMode: "real" | "simulated"`
- `connectionStatus: "disconnected" | "connecting" | "connected"`
- The active vehicle's `manufacturer` (`"VAG" | "BMW" | "generic"`) selects the
  protocol, the ECU list, the fault-code table, and the dashboard gauge set.

## Data model (core types)

From `context/OBDContext.tsx`:

```ts
interface Vehicle {
  id: string; year: string; make: string; model: string;
  vin: string; engine: string; color: string; notes: string;
  manufacturer: Manufacturer;            // "VAG" | "BMW" | "generic"
  createdAt: number;
}

interface LiveData {
  rpm: number; speed: number; coolantTemp: number; throttlePosition: number;
  fuelTrimShortTerm: number; fuelTrimLongTerm: number;
  intakeManifoldPressure: number; airflowRate: number; engineLoad: number;
  batteryVoltage: number; oxygenSensor: number; timingAdvance: number;
  intakeAirTemp?: number; oilTemp?: number; boostPressure?: number; lambda?: number;
}

interface DTC {
  code: string;                          // e.g. "P0171"
  description: string;
  severity: "critical" | "warning" | "info";
  system: string; pending: boolean; storedAt: number;
  ecuAddress?: string; ecuName?: string;
  vagAddress?: number; bmwHexCode?: string;
  frequency?: number; freezeFrame?: FreezeFrame;
}

interface EcuScanEntry {
  address: string; name: string; shortName: string; system: string;
  status: "pending" | "scanning" | "found" | "not_found";
  faultCount: number; dtcs: DTC[]; info: EcuInfo;
}

interface HealthReport {
  id: string; vehicleId: string; generatedAt: number;
  dtcs: DTC[]; liveData: LiveData; summary: string; aiPayload: object;
}

interface DiscoveredAdapter {
  id: string; name: string; type: "ble" | "wifi";
  rssi?: number; serviceUUIDs?: string[];
}
```

## Persistence (AsyncStorage)

Persisted across app restarts:

- **Vehicles** and the **active vehicle id**
- **Health reports**
- **ECU scan results**

Connection state, live data, and adapter state are **in-memory only** — there is
no auto-reconnect on app resume; the user reconnects from the Connection screen.

## How to run & test

```bash
pnpm --filter @workspace/obd2-app run dev        # run (via Replit workflow)
pnpm --filter @workspace/obd2-app run typecheck  # strict typecheck
pnpm --filter @workspace/obd2-app run test       # jest-expo hardware-free tests
```

The test suite is hardware-free: BLE, Web Bluetooth, Wi-Fi, the ATZ handshake,
channel selection, the VAG UDS protocol, and the response assemblers are all
covered with mocked transports.
