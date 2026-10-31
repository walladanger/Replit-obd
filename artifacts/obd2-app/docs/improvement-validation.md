# Diagnostic improvements: validation and limits

## Delivered

- Removing saved results is separate from sending a generic engine-clear command.
- Engine clearing requires a real connection, a parked/engine-off check from available readings,
  explicit confirmation, a durable before-clear report, a positive ECU acknowledgment, and a rescan.
  It does not clear all manufacturer-specific modules.
- Native polling and scans coordinate access; browser polling uses one start/resume loop.
- Failed reads are not automatically clean scans; missing and stale gauge readings are marked.
- Saved scans are scoped to vehicle and real/demo source; old unverified scans remain unverified.
- Report statuses reflect coverage. Real scans no longer fabricate ECU identification.
- Saved adapters, Wi-Fi port entry, and native discovery retry are available.
- Reports support expanded details, comparisons, VIN-redacted sharing, JSON and printable PDF export.
- Sensor recordings retain timestamped RPM, speed and coolant readings, with an RPM trend and CSV sharing.
- Dashboard gauge visibility and metric/imperial speed and temperature preferences persist locally.

## Verification boundary

Automated tests use mocked adapters. No physical vehicle or adapter was attached during this work.
Native PDF sharing, Wi-Fi discovery, Bluetooth permissions, vehicle clearing, and reconnection still
require device-level acceptance testing. Browser previews do not establish those capabilities.

Full manufacturer-specific BMW module reading is not implemented. Generic engine OBD-II support
must not be advertised as full BMW diagnostics. Scope it to an identified model/year/chassis and
adapter, obtain protocol evidence, and verify against real hardware before expanding capability claims.

## Additional findings

GitHub reported dependency security alerts during pushes. Their runtime applicability and safe,
Expo-compatible remediation have not yet been assessed. Metro also reports patch-version alignment
warnings for Expo, expo-constants, and jest-expo; the running preview and typecheck succeeded.
