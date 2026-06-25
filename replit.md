# OBD2 Diagnostics

An Android/Windows OBD2 diagnostics app (Expo/React Native) for VAG (VW/Audi/Škoda/SEAT) and BMW vehicles: it connects to an ELM327 adapter over Bluetooth LE or Wi-Fi, streams live engine data onto an animated dashboard, scans control modules for fault codes, and generates shareable health reports — with a full simulation mode when no hardware is present.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/obd2-app run test` — run the OBD2 app's jest-expo component tests (hardware-free)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

The OBD2 app lives in `artifacts/obd2-app/`. Import alias `@/` → `artifacts/obd2-app/`.

- **Full app documentation:** `artifacts/obd2-app/docs/` (start at `docs/README.md`)
- Screens (Expo Router): `artifacts/obd2-app/app/` (tabs in `app/(tabs)/`)
- App state + connection logic: `artifacts/obd2-app/context/OBDContext.tsx` (also the source of truth for `LiveData`, `Vehicle`, `DTC`, `EcuScanEntry`, `HealthReport` types)
- ELM327 driver + transports: `artifacts/obd2-app/services/elm327/`
- OBD-II PID table + parsers: `artifacts/obd2-app/services/elm327/OBDPids.ts`
- VAG CAN/UDS reader: `artifacts/obd2-app/protocols/vagProtocol.ts`
- VAG/BMW data (ECUs, fault codes, blocks): `artifacts/obd2-app/protocols/vag.ts`, `protocols/bmw.ts`
- Color tokens: `artifacts/obd2-app/constants/colors.ts`
- Tests: `artifacts/obd2-app/__tests__/`

## Architecture decisions

- **One context owns everything** (`OBDContext.tsx`): connection, live data, scans, vehicles, reports — behind a single interface spanning three data sources (native ELM327, Web Bluetooth, and simulation).
- **BLE only, no Classic/SPP.** All adapter I/O is GATT write + notify; the adaptive ATZ handshake flips the GATT write mode to support single-characteristic HM-10/FFE0 clones.
- **Contract-first OBD reading.** Pure, hardware-free parse/decode functions (PIDs, J1979 + UDS DTCs, ISO-TP) are unit-tested with mocked transports; only the transport classes touch hardware.
- **Manufacturer drives behavior.** The active vehicle's `manufacturer` selects the protocol, ECU list, fault-code table, and dashboard gauge set.
- **VAG modules over UDS/CAN** target individual control modules (response = request + 0x6A) and always restore `ATSH7DF` after targeting so later generic OBD reads hit the right ECU.

## Product

- **Live dashboard** — real-time animated gauges of engine sensors; per-manufacturer gauge sets (VAG/BMW/generic); selectable poll interval; demo mode without hardware.
- **Adapter connection** — discover and connect to ELM327 adapters over Bluetooth LE or Wi-Fi, with a visible step-by-step handshake.
- **Fault scanning** — multi-ECU diagnostic scan with per-module status and decoded DTCs (severity + description) for VAG and BMW.
- **Vehicle garage** — manage multiple vehicles and pick the active one.
- **Health reports** — saved, shareable vehicle health snapshots with an AI payload.

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

_Populate as you build — sharp edges, "always run X before Y" rules._

## Pointers

- Full OBD2 app docs: `artifacts/obd2-app/docs/` — overview, dashboard UI spec, OBD codes reference, and the Bluetooth/ELM327 connection process
- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
