# OBD2 Diagnostics — Project Documentation

This folder is the source-of-truth reference for the OBD2 diagnostics app: how it
is built, how it talks to a real adapter, and how it decodes engine data and
fault codes. Everything here is derived directly from the app's source and is
meant to let a new developer (or a future you) rebuild or extend any part of the
app without re-reading the whole codebase.

## What this app is

An Android / Windows OBD2 diagnostics app built with **Expo / React Native**. It
connects to an ELM327-style OBD2 adapter over **Bluetooth Low Energy** (or
Wi-Fi), streams live engine sensor values onto an animated dashboard, scans
vehicle control modules for fault codes, and produces shareable health reports.
It has first-class support for **VAG** (VW / Audi / Škoda / SEAT) and **BMW**
vehicles, with a generic OBD-II fallback for everything else.

When no adapter is available it runs in **Demo / Simulated mode**, so the full UI
is usable without hardware.

## Document index

| Document | What it covers |
|---|---|
| [app-overview.md](./app-overview.md) | Architecture, screens, navigation, data model, persistence, tech stack, how to run and test. |
| [dashboard-ui.md](./dashboard-ui.md) | Exact visual spec of the live dashboard: layout, every gauge, colors, typography, sizing, and the gauge/badge animations. |
| [obd-codes.md](./obd-codes.md) | OBD-II PIDs and parse formulas, DTC decoding (J1979 + UDS), VAG & BMW fault-code tables, ECU address maps, measuring blocks, and the UDS/CAN reading flow. |
| [bluetooth-connection.md](./bluetooth-connection.md) | BLE discovery, GATT channel selection, the adaptive ATZ handshake, the ELM327 init sequence, the command queue, PID polling, timeouts, retries, and connection lifecycle. |

## Quick orientation — where things live

| Area | Path |
|---|---|
| Screens (Expo Router) | `app/` (tabs in `app/(tabs)/`) |
| App state + connection logic | `context/OBDContext.tsx` |
| ELM327 driver + transports | `services/elm327/` |
| Web Bluetooth transport | `services/webBluetooth.ts` |
| OBD-II PID table + parsers | `services/elm327/OBDPids.ts` |
| VAG CAN/UDS reader | `protocols/vagProtocol.ts` |
| VAG data (ECUs, fault codes, blocks) | `protocols/vag.ts` |
| BMW data (ECUs, fault codes, groups) | `protocols/bmw.ts` |
| Protocol selection + detection steps | `protocols/index.ts` |
| Gauge component | `components/GaugeWidget.tsx` |
| Color tokens | `constants/colors.ts` |
| Tests | `__tests__/` |

## Running and testing

```bash
# Run the app (managed by the Replit workflow, not bare pnpm dev)
pnpm --filter @workspace/obd2-app run dev

# Typecheck
pnpm --filter @workspace/obd2-app run typecheck

# Run the hardware-free component / protocol tests
pnpm --filter @workspace/obd2-app run test
```

> The import alias `@/` maps to `artifacts/obd2-app/`.
