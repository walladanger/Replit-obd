# Bluetooth & ELM327 Connection Process

How the app discovers adapters, opens a link, performs the adaptive ELM327
handshake, runs the init sequence, serializes commands, polls live PIDs, and
manages the connection lifecycle.

Source files: `context/OBDContext.tsx`, `services/elm327/*`, `services/webBluetooth.ts`.

## Transports

The app speaks to an adapter through three interchangeable transports behind one
interface (`ITransport` in `services/elm327/types.ts`):

1. **Native BLE** (`BleTransport.ts`) — `react-native-ble-plx` GATT. Used on device.
2. **Wi-Fi** (`WifiTransport.ts`) — TCP socket via `react-native-tcp-socket`.
3. **Web Bluetooth** (`services/webBluetooth.ts`) — `OBDTransport` for browser/PWA.

**Native BLE** and **Wi-Fi** implement the `ITransport` interface and are driven
by the `ELM327` class (`services/elm327/ELM327.ts`). **Web Bluetooth** is
different: its `OBDTransport` is a self-contained class (own `sendCommand`,
`close`, write-mode toggle, and a `BLEResponseAssembler`) that the context drives
**directly** — it is *not* an `ITransport` and does not go through `ELM327`. The
two paths share the same buffering/soft-resolve logic but are separate
implementations, so timeouts differ between them (see §7).

> **BLE only — no Classic Bluetooth / RFCOMM / SPP.** Everything goes over GATT
> write + notify characteristics. There is no `BluetoothSocket`.

## 1. Device discovery

Native scan: `BleManager.startDeviceScan(null, …)` — **no service-UUID filter** at
the OS level (many clone adapters omit their service UUID from advertisements);
filtering is done in the callback.

**Include a device if either is true:**

1. Its advertised service UUIDs contain a known OBD service UUID, or
2. Its name / localName matches (case-insensitive) one of:
   `OBD, ELM, OBDLINK, VEEPEAK, BAFX, VLINK, SCAN, KIWI, PLX, TONOKI`.

Known OBD **service** UUIDs:

```
0000FFF0-0000-1000-8000-00805F9B34FB   FFF0 — Veepeak, BAFX, KONNWEI
0000FFE0-0000-1000-8000-00805F9B34FB   FFE0 — HM-10 single-characteristic
6E400001-B5A3-F393-E0A9-E50E24DCCA9E   Nordic UART (NUS)
E7810A71-73AE-499D-8C15-FAA9AEF0C3F2   OBDLink MX+ / Carista
```

- **Scan duration:** 5000 ms, then `stopDeviceScan()`.
- **Dedupe:** by device id; latest RSSI wins.
- **Sort:** RSSI descending.
- A **Wi-Fi stub** entry (host `192.168.0.10`, port `35000`) is always appended last.

**Android permissions:** API ≥ 31 → `BLUETOOTH_SCAN` + `BLUETOOTH_CONNECT`;
API < 31 → `ACCESS_FINE_LOCATION`. If denied, BLE is skipped and only the Wi-Fi
stub / Demo mode are offered.

**Availability guard:** `BleManager` is a lazy module-level singleton, guarded by
`Platform.OS !== "web"` and a try/catch around `require('react-native-ble-plx')`.
If unavailable (e.g. Expo Go without a dev client), `isBleAvailable()` is false.

## 2. GATT channel selection

After `connectToDevice()` + `discoverAllServicesAndCharacteristics()`, all
characteristics are flattened into `CharCaps[]` (`uuid, serviceUUID, write,
writeWithoutResponse, notify, indicate`).

**Write characteristic (`selectWriteChar`)** — candidates have `write ||
writeWithoutResponse`; scored: known TX UUID **+100**, `writeWithoutResponse`
**+10**, `write` **+5**; highest wins.

**Notify characteristics (`selectNotifyChars`)** — candidates have `notify ||
indicate`; preferentially restricted to the **same service** as the write char
(prevents cross-service noise contaminating the buffer), falling back to all
notifiable chars; known RX UUIDs sorted first.

Known **TX** UUIDs: `FFF2`, `FFE1`, NUS `6E400002…`, OBDLink `BE15BEE0…`.
Known **RX** UUIDs: `FFF1`, `FFE1` (same char as TX on single-char HM-10), NUS
`6E400003…`, OBDLink `BE15BEE0…`.

If either selection is empty, the connection aborts with a human-readable GATT
layout dump (`diagnostics`) of every discovered service/char and its flags.

Initial write mode is seeded from `writeChar.writeWithoutResponse`, then possibly
overridden by the ATZ handshake.

**Notifications:** `onData()` subscribes to **every** notify characteristic via
`monitorCharacteristicForService`; all feed the same callback (captures responses
even on an unexpected char). BLE values arrive Base64 and are `atob()`-decoded.

## 3. Initialization sequence (`ELM327.initialize()`)

### Step 1 — ATD (factory defaults, non-fatal)

```
→ ATD\r     timeout 1500 ms   (.catch(() => {}) — failure ignored)
```

Unsticks adapters carrying stale baud/protocol settings that would corrupt ATZ.

### Step 2 — Adaptive ATZ handshake (`probeAtzReset`)

Up to **3 attempts**. Each: flush the link, wait a **50 ms** drain window, then
send `ATZ` (timeout **6000 ms** on the native ELM327 path; **5000 ms** on the Web
Bluetooth path). A response is only accepted if it contains a non-whitespace,
non-`>` character (a bare `>` echo from the flush is rejected).

```
Attempt 1 — preferred write mode (from characteristic capability)
  flush "\r" (no waiter) → sleep 50 ms → ATZ  → meaningful? done
  ↓ fail, sleep 400 ms
Attempt 2 — same write mode (catches first-command-swallowed on settling links)
  flush → 50 ms → ATZ → meaningful? done
  ↓ fail, sleep 400 ms + FLIP write mode
Attempt 3 — alternate write mode (write-with-response ↔ without-response)
  flush → 50 ms → ATZ → meaningful? done
  ↓ fail → throw AtzHandshakeError (lists modes tried)
```

The winning write mode persists for the session. This is what makes
single-characteristic HM-10 / FFE0+FFE1 clones work — many only answer in the
"other" GATT write mode.

### Steps 3–7 — standard ELM init

```
→ ATE0\r    echo off            timeout 3000 ms
→ ATL0\r    linefeeds off       timeout 3000 ms
→ ATS0\r    spaces off          timeout 3000 ms
→ ATH0\r    headers off         timeout 3000 ms
→ ATSP0\r   auto-select proto   timeout 3000 ms
→ ATAT2\r   adaptive timing     timeout 1500 ms (.catch(() => {}) — non-fatal)
```

`ATAT2` makes the ELM chip learn ECU latency and trim its wait window, speeding up
polling; old clones answer `?` and init continues. The version string from ATZ is
cleaned and returned — it becomes the adapter name shown in the ConnectionBadge.

> The Web Bluetooth path adds `0100` (bus init, 8000 ms) and `ATRV` (voltage)
> steps and surfaces them in the on-screen handshake step list (see
> `buildProtocolSteps` in `protocols/index.ts`).

## 4. Command queue / serialization

The `ELM327` class enforces **one command at a time** via a single response slot
(`responseResolve` / `responseReject`) — there is no queue:

- If a command is already in flight, `sendCommand` **rejects immediately** with
  "Command already in flight". (Safe because callers `await` sequentially.)
- Clears the buffer, registers the resolver, starts a hard timeout, writes `cmd + "\r"`.

**Response assembly (`handleChunk`):**

1. If no command is in flight → **drop the chunk and clear the buffer** (unsolicited
   chatter can't bleed into the next response).
2. Append chunk to buffer.
3. If buffer contains `>` (ELM prompt) → `settle()` immediately.
4. Else reset a **600 ms** quiet timer (`SOFT_RESOLVE_QUIET_MS`); when it fires it
   only `settle()`s if the buffer contains a CR/LF (`/[\r\n]/`) **and** has
   non-empty trimmed content (handles clones that omit the `>` prompt without
   resolving on a partial mid-line fragment). The Web Bluetooth `BLEResponseAssembler`
   uses the identical condition.

`settle()` clears timers, snapshots + clears the buffer, nulls the resolver, and
resolves. The hard timeout rejects and nulls the resolver; a late response then
arrives with no waiter and is dropped.

## 5. PID polling

### Native path (`pollRealLiveData` + `ELM327.readLiveData`)

```
startLiveStream()  → pollRealLiveData() once
                   → setInterval(pollRealLiveData, pollIntervalMs)
pollRealLiveData() → ELM327.readLiveData()  (sends all PIDs sequentially)
                   → merge with previous liveData (missing PID keeps prior value)
                   → setLiveData(merged) → re-render
                   → also updates rawPidData + rawPidHex
                   → on error: keep previous data
```

- Per-PID timeout inside `readLiveData`: **2000 ms**; a timed-out PID is omitted
  and its previous value carries forward.
- **Poll interval:** 200 / 500 / **1000** ms selectable; default **500 ms**.
  Changing it while streaming restarts the interval.

### Web Bluetooth path

A direct async loop over a fixed `LIVE_POLL_SEQUENCE` of PID strings, parsed with
`parsePID` and pushed to `setLiveData` one field at a time. Between cycles it
awaits `pollIntervalMs`. The loop is gated by `pollingActiveRef`. `OBDTransport.sendCommand`
defaults to a **4000 ms** timeout (vs. the native `ELM327.sendCommand` default of
3000 ms).

## 6. DTC reads

`03` (stored) and `07` (pending) carry a longer timeout for multi-frame ISO-TP:
**5000 ms** on the native ELM327 path, **6000 ms** on the Web Bluetooth path. VAG
modules are read over UDS — see
[obd-codes.md](./obd-codes.md#vag-real-reading-flow-uds-over-can).

## 7. Timeouts & retries summary

Native ELM327 path (`services/elm327/`):

| Command | Timeout | On timeout |
|---|---|---|
| ATD | 1500 ms | Ignored |
| ATZ (each attempt) | 6000 ms | Next attempt / flip mode |
| ATE0/ATL0/ATS0/ATH0/ATSP0 | 3000 ms | Throws → init fails |
| ATAT2 | 1500 ms | Ignored |
| `sendCommand` default | 3000 ms | Rejects |
| Per-PID poll | 2000 ms | PID omitted; prior value kept |
| Mode 03 / 07 DTC | 5000 ms | Empty array |

Web Bluetooth path (`services/webBluetooth.ts` + `OBDContext`):

| Command | Timeout | On timeout |
|---|---|---|
| ATZ (each attempt) | 5000 ms | Next attempt / flip mode |
| `OBDTransport.sendCommand` default | 4000 ms | Rejects |
| Mode 03 / 07 DTC | 6000 ms | Empty array |
| Bus init `0100` | 8000 ms | Marked bus-init error; continues |

**Retries:** only ATZ retries (3 attempts, mode-flip). UDS "response pending"
(NRC `0x78`) retries once. No other command retries.

## 8. Reconnection

There is **no automatic reconnect / watchdog**. On a dropped link, the in-flight
command times out, the poll loop catches it and keeps going, but
`connectionStatus` stays `connected` until the user disconnects or retries. All
reconnects are manual via the Connection screen.

## 9. Lifecycle

**`connect(adapterOrName)`** — sets `connecting`; for a real adapter opens the
transport (`connectBleAdapter` / `connectWifiAdapter`), constructs `ELM327`, runs
the handshake; on success sets `real` + `connected` (and starts the Wi-Fi latency
monitor for Wi-Fi). On failure it tears down, falls back to `simulated` /
`disconnected`, and rethrows with the GATT `diagnostics` appended.

**`disconnect()`** in order: stop polling (`pollingActiveRef = false`); stop the
Wi-Fi latency monitor; `transport.close()` (web) and `elm327.disconnect()`
(native — cancels timers, nulls resolver, `cancelConnection()`, removes
subscriptions); reset all connection state; clear the stream interval; set
`liveData = null`.

**`startLiveStream()`** is a no-op if already streaming. **`stopLiveStream()`**
only clears the poll interval and leaves the last values on screen (does not
disconnect).

**Wi-Fi latency monitor:** pings `ATI` every 30 s, recording round-trip ms; a
transient failure keeps the previous reading to avoid flicker.
