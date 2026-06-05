---
name: VAG control-module reading over ELM327
description: How real per-module VAG diagnostics work on a generic ELM327, and the adapter-state pitfall.
---

# Reading VAG control modules over a generic ELM327

Legislated OBD-II only reaches the engine ECU (broadcast 7DF / 7E0). Reaching an
individual VAG module (ABS, airbag, gateway, …) needs CAN protocol 6 + UDS:

- `ATSP6`, `ATCAF1` (auto ISO-TP framing + flow control), `ATS0`, `ATH0`.
- Per module: `ATSH<reqId>` (transmit header) + `ATCRA<respId>` (receive filter).
- UDS services: ReadDTCInformation `19 02 <mask>`, ClearDiagnosticInformation
  `14 FFFFFF`, ReadDataByIdentifier `22 <DID>`.

CAN ID convention (VCDS module address → request/response):
- Powertrain (01 engine, 02 trans) use the OBD range 7E0/7E1, response = req+8.
- Every other module uses the VAG UDS range where **response = request + 0x6A**
  (e.g. gateway 19 → 0x710/0x77A, ABS 03 → 0x713/0x77D).

UDS DTC = 3 bytes: first two are the SAE J2012 code (same P/C/B/U mapping as a
2-byte legislated DTC, so `decodeDTC(b0,b1)` is reusable), third is the
failure-type byte. A 1-byte ISO 14229 status follows each DTC (bit3 confirmed,
bit2 pending).

## Pitfall: restore adapter state after targeting a module

**Why:** after `ATSH<module>` the adapter stays pinned to that module's request
ID. If you don't reset it, later generic reads (live PID polling, mode 03/07)
go to the wrong ECU and fail or return misleading data. A code review caught
this leaking after a full VAG scan.

**How to apply:** after every targeted read (and at the end of a multi-module
scan) send `ATSH7DF` (OBD functional broadcast) + `ATCRA` (clear filter) to
restore the baseline. Reader lives in `protocols/vagProtocol.ts`; pure helpers
(CAN map, request builders, ISO-TP/CAF reassembly, DTC decode) are unit-tested
hardware-free against a scripted fake commander.
