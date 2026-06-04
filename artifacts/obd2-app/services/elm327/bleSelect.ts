/**
 * Pure, hardware-free helpers for choosing the right GATT characteristics on an
 * ELM327 BLE adapter.
 *
 * Cheap ELM327 clones are wildly inconsistent: they use different service /
 * characteristic UUIDs, sometimes reverse the TX (write) and RX (notify) roles,
 * and many only accept "write without response". Rather than matching a fixed
 * table of UUIDs, we discover every characteristic on the device and pick the
 * write/notify characteristics by their *capabilities*. The known UUID lists are
 * kept only as a preference hint for ordering, never as a hard requirement.
 *
 * These functions are independent of the transport (react-native-ble-plx on
 * native, the Web Bluetooth API on Chrome) so they can be unit-tested without
 * any hardware.
 */

/** Normalized capability view of a single GATT characteristic. */
export interface CharCaps {
  uuid: string;
  serviceUUID?: string;
  /** Writable with a response (acknowledged write). */
  write: boolean;
  /** Writable without a response (command write). */
  writeWithoutResponse: boolean;
  notify: boolean;
  indicate: boolean;
}

const lc = (u: string) => u.toLowerCase();

/** Known service UUIDs advertised by common ELM327 BLE clones (lowercase). */
export const KNOWN_OBD_SERVICE_UUIDS = [
  "0000fff0-0000-1000-8000-00805f9b34fb", // FFF0 — Veepeak, BAFX, KONNWEI, etc.
  "0000ffe0-0000-1000-8000-00805f9b34fb", // FFE0 — HM-10 style single characteristic
  "6e400001-b5a3-f393-e0a9-e50e24dcca9e", // Nordic UART Service (NUS)
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2", // OBDLink MX+ / some Carista adapters
];

/** Known write (TX) characteristic UUIDs — used only as an ordering hint. */
const KNOWN_TX_UUIDS = [
  "0000fff2-0000-1000-8000-00805f9b34fb",
  "0000ffe1-0000-1000-8000-00805f9b34fb",
  "6e400002-b5a3-f393-e0a9-e50e24dcca9e",
  "be15bee0-6186-407e-8381-0bd89c4d8df4",
];

/** Known notify (RX) characteristic UUIDs — used only as an ordering hint. */
const KNOWN_RX_UUIDS = [
  "0000fff1-0000-1000-8000-00805f9b34fb",
  "0000ffe1-0000-1000-8000-00805f9b34fb",
  "6e400003-b5a3-f393-e0a9-e50e24dcca9e",
  "be15bee0-6186-407e-8381-0bd89c4d8df4",
];

/**
 * Collapse the standardized 128-bit base UUID
 * ("0000XXXX-0000-1000-8000-00805f9b34fb") down to its 16-bit short form for
 * readability; custom UUIDs are returned unchanged (uppercased short form).
 */
export function shortUuid(uuid: string): string {
  const m = /^0000([0-9a-f]{4})-0000-1000-8000-00805f9b34fb$/i.exec(uuid);
  return m ? m[1].toUpperCase() : uuid;
}

/** True if `uuid` looks like a known ELM327 OBD service (full or 16-bit form). */
export function isKnownObdService(uuid: string): boolean {
  if (KNOWN_OBD_SERVICE_UUIDS.includes(lc(uuid))) return true;
  const target = shortUuid(uuid).toUpperCase();
  return KNOWN_OBD_SERVICE_UUIDS.some((k) => shortUuid(k).toUpperCase() === target);
}

/**
 * Pick the best characteristic to write commands to. Returns null if nothing on
 * the device is writable. Prefers a known TX UUID, then "write without response"
 * (which most ELM327 clones require), then plain write.
 */
export function selectWriteChar<T extends CharCaps>(chars: T[]): T | null {
  const writable = chars.filter((c) => c.write || c.writeWithoutResponse);
  if (writable.length === 0) return null;
  const score = (c: T) => {
    let s = 0;
    if (KNOWN_TX_UUIDS.includes(lc(c.uuid))) s += 100;
    if (c.writeWithoutResponse) s += 10;
    if (c.write) s += 5;
    return s;
  };
  return writable.reduce((best, c) => (score(c) > score(best) ? c : best), writable[0]);
}

/**
 * Return the characteristics that can deliver responses (notify or indicate),
 * known RX UUIDs first.
 *
 * When `preferServiceUUID` is given (the write characteristic's service), notify
 * characteristics in that same service are used if any exist — this avoids
 * subscribing to unrelated notifications on multi-service devices that could
 * contaminate the response buffer. If the write service has no notify
 * characteristic, we fall back to every notifiable characteristic so adapters
 * that split TX/RX across services still work.
 */
export function selectNotifyChars<T extends CharCaps>(
  chars: T[],
  preferServiceUUID?: string
): T[] {
  const notifiable = chars.filter((c) => c.notify || c.indicate);
  const scoped =
    preferServiceUUID != null
      ? notifiable.filter(
          (c) => c.serviceUUID != null && lc(c.serviceUUID) === lc(preferServiceUUID)
        )
      : [];
  const pool = scoped.length > 0 ? scoped : notifiable;
  return [...pool].sort((a, b) => {
    const ak = KNOWN_RX_UUIDS.includes(lc(a.uuid)) ? 0 : 1;
    const bk = KNOWN_RX_UUIDS.includes(lc(b.uuid)) ? 0 : 1;
    return ak - bk;
  });
}

/** Whether to use "write without response" for the chosen write characteristic. */
export function shouldWriteWithoutResponse(c: CharCaps | null): boolean {
  return !!c && c.writeWithoutResponse;
}

/**
 * Human-readable summary of the discovered GATT layout, grouped by service, for
 * surfacing in on-device error messages when a connection can't be established.
 */
export function describeGatt(chars: CharCaps[]): string {
  if (chars.length === 0) return "No GATT characteristics were discovered on this device.";
  const byService = new Map<string, string[]>();
  for (const c of chars) {
    const svc = c.serviceUUID ? shortUuid(c.serviceUUID) : "?";
    const caps: string[] = [];
    if (c.write) caps.push("write");
    if (c.writeWithoutResponse) caps.push("writeNR");
    if (c.notify) caps.push("notify");
    if (c.indicate) caps.push("indicate");
    const entry = `${shortUuid(c.uuid)}[${caps.join(",") || "none"}]`;
    const list = byService.get(svc) ?? [];
    list.push(entry);
    byService.set(svc, list);
  }
  return [...byService.entries()]
    .map(([svc, list]) => `svc ${svc}: ${list.join(" ")}`)
    .join("; ");
}
