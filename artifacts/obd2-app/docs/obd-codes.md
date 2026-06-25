# OBD Codes Reference

Covers live-data PIDs and their parse math, DTC decoding (both legislated J1979
and manufacturer UDS), the VAG and BMW fault-code/ECU tables, VAG measuring
blocks, BMW status groups, and the protocol-selection rules.

Source files: `services/elm327/OBDPids.ts`, `protocols/vagProtocol.ts`,
`protocols/vag.ts`, `protocols/bmw.ts`, `protocols/index.ts`.

## OBD-II Mode 01 PIDs (live data)

`services/elm327/OBDPids.ts` — `PIDS` map (all Mode `0x01`):

| Field | Mode | PID | Resp bytes |
|---|---|---|---|
| ENGINE_LOAD | 01 | 04 | 1 |
| COOLANT_TEMP | 01 | 05 | 1 |
| STFT_B1 (short fuel trim) | 01 | 06 | 1 |
| LTFT_B1 (long fuel trim) | 01 | 07 | 1 |
| INTAKE_MAP | 01 | 0B | 1 |
| RPM | 01 | 0C | 2 |
| SPEED | 01 | 0D | 1 |
| TIMING_ADVANCE | 01 | 0E | 1 |
| INTAKE_AIR_TEMP | 01 | 0F | 1 |
| MAF_AIRFLOW | 01 | 10 | 2 |
| THROTTLE_POS | 01 | 11 | 1 |
| O2_SENSOR_B1S1_VOLTAGE | 01 | 14 | 2 |
| CONTROL_MODULE_VOLTAGE | 01 | 42 | 2 |
| OIL_TEMP | 01 | 5C | 1 |

Command wire format: mode + PID as 2-char hex, no spaces, CR-terminated — e.g.
RPM = `010C\r`. The adapter runs with `ATH0` (headers off) and `ATS0` (spaces
off) so the response is a compact hex string.

### Parse formulas

`A`, `B` = first and second data bytes.

| Field | Formula | Result |
|---|---|---|
| RPM | `((A*256)+B)/4` | rev/min |
| Speed | `A` | km/h |
| Coolant temp | `A−40` | °C |
| Throttle | `(A/255)*100` | % |
| Engine load | `(A/255)*100` | % |
| Intake MAP | `A` | kPa |
| MAF airflow | `((A*256)+B)/100` | g/s |
| Timing advance | `A/2−64` | ° |
| Intake air temp | `A−40` | °C |
| Short fuel trim | `(A−128)/1.28` | % |
| Long fuel trim | `(A−128)/1.28` | % |
| Control module voltage | `((A*256)+B)/1000` | V |
| O2 sensor voltage | `A*0.005` | V |
| Oil temp | `A−40` | °C |

### Extracting data bytes — `extractDataBytes(response, mode, pid)`

1. Strip whitespace, uppercase the response.
2. Build the expected prefix `(mode+0x40 as 2-hex)(pid as 2-hex)` — e.g. for
   `010C` the response prefix is `410C`.
3. Find the prefix; read every following byte-pair as hex until a non-hex pair or
   end of string.
4. Returns `number[]`; returns `[]` on any failure or non-data reply
   (`NO DATA`, `UNABLE`, `ERROR`, `?`, missing prefix).

## DTC decoding

### Legislated 2-byte DTC — `decodeDTC(a, b)` (SAE J1979 / J2012)

```
system = ["P","C","B","U"][(a >> 6) & 0x03]   // Powertrain/Chassis/Body/Network
digit1 = (a >> 4) & 0x03                       // 0..3
digit2 = (a & 0x0F)        as hex
digit3 = (b >> 4) & 0x0F   as hex
digit4 = (b & 0x0F)        as hex
code   = system + digit1 + digit2 + digit3 + digit4
```

Example: `[0x01, 0x71] → "P0171"`.

### Mode 03 / 07 response — `parseDTCResponse(response)`

For legislated reads: stored DTCs = mode `03`, pending DTCs = mode `07`. The
response begins `43 XX …` (or `47 XX …`); data starts after the mode byte and
count byte. Each subsequent 2-byte pair becomes one DTC via `decodeDTC`. All-zero
pairs are skipped as padding.

### UDS 3-byte DTC (VAG modern modules) — `decodeUdsDtc(b0, b1, b2)`

The first two bytes carry the same SAE code (reuses `decodeDTC`); the third byte
is the manufacturer **failure-type byte** (e.g. `0x13` = circuit open). Parsed
from a `ReadDTCInformation.reportDTCByStatusMask` positive response (`59 02
<availabilityMask>` then 4-byte records of 3-byte DTC + 1-byte status) by
`parseUdsDtcResponse`.

ISO 14229 status-byte bits used:

| Bit | Meaning |
|---|---|
| `0x01` | testFailed |
| `0x04` | pending |
| `0x08` | confirmed |
| `0x80` | warningIndicatorRequested |

`pending` in the app = pending bit set AND confirmed bit clear.

## Protocol selection — `getManufacturerProtocol(manufacturer, year)`

| Manufacturer | Year | Protocol |
|---|---|---|
| VAG | ≥ 2004 | ISO 15765-4 CAN (11/500) |
| VAG | < 2004 | ISO 14230-4 KWP (5 baud) |
| BMW | ≥ 2007 | ISO 14229 UDS |
| BMW | < 2007 | ISO 15765-4 CAN (11/500) |
| generic | any | ISO 15765-4 CAN (11/500) |

Supported `ProtocolName` strings: `ISO 15765-4 CAN (11/500)`, `ISO 14230-4 KWP
(5 baud)`, `ISO 14229 UDS`, `SAE J1850 PWM`, `SAE J1850 VPW`, `ISO 9141-2`.

## VAG control modules (`protocols/vag.ts` — `VAG_ECUS`)

| Addr | Name | Short | System |
|---|---|---|---|
| 01 | Engine Control Module | ECM | Powertrain |
| 02 | Transmission Control | TCM | Powertrain |
| 03 | ABS / ESP Brakes | ABS | Chassis |
| 08 | HVAC Climate Control | HVAC | Body |
| 09 | Central Electronics | CEM | Body |
| 15 | Airbag / SRS | SRS | Safety |
| 16 | Steering Column | SCE | Chassis |
| 17 | Instrument Cluster | KOMBI | Body |
| 19 | CAN Gateway | GW | Network |
| 22 | All-Wheel Drive | 4WD | Drivetrain |
| 25 | Immobilizer | IMMO | Security |
| 44 | Steering Assistance | EPS | Chassis |
| 53 | Electronic Parking Brake | EPB | Chassis |
| 56 | Radio / Navigation | RADIO | Infotainment |

### VAG diagnostic CAN IDs (`protocols/vagProtocol.ts` — `VAG_CAN_IDS`)

Powertrain modules use the legislated OBD range (7E0/7E1 → +8). Every other
module uses the VAG UDS range where **response = request + 0x6A**.

| Addr | Request | Response |
|---|---|---|
| 01 Engine | 0x7E0 | 0x7E8 |
| 02 Transmission | 0x7E1 | 0x7E9 |
| 03 ABS/ESP | 0x713 | 0x77D |
| 08 HVAC | 0x746 | 0x7B0 |
| 09 Central elec. | 0x70E | 0x778 |
| 15 Airbag | 0x715 | 0x77F |
| 16 Steering column | 0x716 | 0x780 |
| 17 Cluster | 0x714 | 0x77E |
| 19 Gateway | 0x710 | 0x77A |
| 22 AWD | 0x744 | 0x7AE |
| 25 Immobilizer | 0x6B5 | 0x71F |
| 44 EPS | 0x712 | 0x77C |
| 53 EPB | 0x73B | 0x7A5 |
| 56 Radio/Nav | 0x767 | 0x7D1 |

### VAG fault codes (`VAG_FAULT_CODES`, sample)

Each entry maps a VAG numeric fault address to an SAE code, description, system,
and severity.

| VAG addr | SAE | Description | Severity |
|---|---|---|---|
| 16486 | P0102 | MAF Sensor: Signal Too Low (G70) | critical |
| 16487 | P0103 | MAF Sensor: Signal Too High (G70) | critical |
| 16555 | P0171 | Fuel Trim Bank 1: System Too Lean | warning |
| 16556 | P0172 | Fuel Trim Bank 1: System Too Rich | warning |
| 16684 | P0300 | Random/Multiple Cylinder Misfire | critical |
| 16685–16687 | P0301–P0303 | Cylinder 1/2/3 Misfire | critical |
| 16795 | P0411 | Secondary Air Injection: Incorrect Flow | warning |
| 16804 | P0420 | Catalyst Efficiency Below Threshold B1 | warning |
| 16825 | P0441 | EVAP: Incorrect Purge Flow | info |
| 17544/17545 | P1136/P1137 | Throttle Pot (G69) Signal Low/High | critical |
| 17964 | P1556 | Boost Pressure Control: Deviation | warning |
| 18010 | P1602 | Power Supply (B+) T30: Voltage Too Low | warning |
| 18048 | P1640 | Throttle Drive (J338): Malfunction | critical |
| 18057 | P1649 | Powertrain Bus: Missing Message from ABS | warning |
| 532 | P0128 | Coolant Below Thermostat Temp | info |
| 544 | P0340 | Camshaft Position (G40): Implausible | critical |
| 561 | P0357 | Ignition Coil 4 (N164): Open Circuit | warning |

Lookup: `getVagFaultByAddress(address)`.

### VAG measuring blocks (`VAG_MEASURING_BLOCKS`)

VCDS-style 4-field measuring groups, keyed by ECU address. Engine (`01`) has
groups 1 (Engine Basics), 2 (Throttle & Load), 3 (Fuel Injection), 4 (Oil &
Ignition), 10 (Idle Regulation), 20 (Fuel Trims). Transmission (`02`) has group 1
(Gearbox Status). ABS (`03`) has groups 1 (Wheel Speeds) and 2 (Brake Pressures).
Each field carries `label, unit, min, max`, optional `warningThreshold`,
`criticalThreshold`, `decimalPlaces`. Helpers: `getDefaultMeasuringBlock`,
`getAvailableGroups`.

## BMW control modules (`protocols/bmw.ts` — `BMW_ECUS`)

| Addr | Name | Short | System |
|---|---|---|---|
| 0x12 | Digital Motor Electronics | DME | Powertrain |
| 0x18 | Electronic Gear Selection | EGS | Powertrain |
| 0x34 | Dynamic Stability Control | DSC | Chassis |
| 0x60 | Advanced Crash Safety | ACSM | Safety |
| 0x62 | Footwell Module | FRM | Body |
| 0x14 | Integrated HVAC | IHK | Body |
| 0x6F | Electric Power Steering | EPS | Chassis |
| 0x80 | Instrument Cluster | KOMBI | Body |
| 0x00 | Car Access System | CAS | Security |
| 0x0A | Door Module Driver | TM-F | Body |

### BMW fault codes (`BMW_FAULT_CODES`, sample)

BMW uses hex fault codes (not SAE P-codes).

| Hex | Description | Severity |
|---|---|---|
| 29CD / 29D0 | Camshaft Sensor B1 / B2: Plausibility Fault | critical |
| 2A67 | VANOS Intake (B1): Actuation Fault | critical |
| 2A68 | VANOS Exhaust (B1): Actuation Fault | warning |
| 2A82 / 2A87 | O2 Sensor B1 S1 / B2 S1: Signal Fault | warning |
| 2A9E / 2AA0 | Catalytic Converter B1 / B2: Efficiency Low | warning |
| 2AAE / 2AAF | Fuel Injector Cyl 1 / Cyl 2: Malfunction | critical |
| 2B1A | High-Pressure Fuel Pump: Pressure Too Low | critical |
| 2BD6 | Throttle Valve Actuator: Position Sensor Fault | critical |
| 2BE7 | Charge Air Temp: Plausibility Fault | warning |
| 2BEF | Wastegate Valve: Duty Cycle Deviation | warning |
| 2C08 | CAN Message Timeout: DSC Controller | info |
| 2C1F | Terminal 30: Voltage Too Low | warning |

Lookup: `getBmwFaultByHex(hexCode)` (case-insensitive).

### BMW status groups (`BMW_STATUS_GROUPS`)

4-field live groups keyed by ECU address. DME (`0x12`): Engine Temperatures,
Engine Performance, Fuel & Lambda, Pressure & Voltage. EGS (`0x18`): Gearbox
Status. DSC (`0x34`): Wheel Speeds, Dynamics. Same field shape as VAG blocks.

## VAG real reading flow (UDS over CAN) — `protocols/vagProtocol.ts`

`VagProtocol` wraps any `RawCommander` (the `ELM327` class or the Web transport).

1. **`configure()`** — `ATSP6` (CAN 11-bit/500k), `ATCAF1` (auto-formatting /
   ISO-TP on), `ATE0`, `ATS0`, `ATH0`. Idempotent.
2. **`targetModule(addr)`** — `ATSH<req>` (set header) + `ATCRA<resp>` (receive
   filter) from `VAG_CAN_IDS`.
3. **Request** — send a UDS payload; the adapter handles ISO-TP segmentation /
   flow control. `parseIsoTpPayload` flattens single- and multi-frame replies
   (index-prefixed `0:`, `1:` lines, trimmed to the declared length).
4. **`resetTargeting()`** — **always** restores `ATSH7DF` + clears `ATCRA` in a
   `finally`. Critical: without it the adapter stays pinned to the last module's
   request ID and later generic OBD reads (live PID polling, mode 03/07) go to the
   wrong ECU.

UDS service IDs used: ReadDTCInformation `0x19` (sub-function
reportDTCByStatusMask `0x02`), ReadDataByIdentifier `0x22`,
ClearDiagnosticInformation `0x14`, DiagnosticSessionControl `0x10`, TesterPresent
`0x3E`. Negative responses (`0x7F service NRC`) are decoded with names via
`parseNegativeResponse`; NRC `0x78` ("response pending") is retried once.

Scanning helpers: `readModuleDtcs` (throws on NRC), `scanModule` (never throws —
returns `responded` + `dtcs`), `scanModules` (sequential), `clearModuleDtcs`,
`readDataByIdentifier`.

> BMW UDS CAN targeting is **data-only** today (ECU/fault tables exist, but there
> is no `BmwProtocol` reader class equivalent to `VagProtocol`).
