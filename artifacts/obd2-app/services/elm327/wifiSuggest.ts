/**
 * wifiSuggest — pure helpers for suggesting the right Wi-Fi adapter IP based on
 * the phone's current network.
 *
 * Wi-Fi ELM327 adapters create a hotspot and live on a small /24 subnet. Once the
 * phone has joined that hotspot we can read its own IPv4 address and infer which of
 * the well-known preset IPs is reachable, and offer the likely gateway as a hint.
 *
 * These functions are intentionally side-effect free so they can be unit tested
 * without any native modules.
 */

/**
 * Derive the /24 subnet prefix (first three octets) from an IPv4 address, e.g.
 * "192.168.4.5" -> "192.168.4". Returns null for anything that is not a usable
 * LAN address (malformed, loopback, unspecified, or link-local APIPA).
 */
export function subnetOf(ip: string | null | undefined): string | null {
  if (!ip) return null;
  const m = ip.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const octets = [m[1], m[2], m[3], m[4]].map(Number);
  if (octets.some((o) => o < 0 || o > 255)) return null;
  const [a, b] = octets;
  if (a === 0 || a === 127) return null; // unspecified / loopback
  if (a === 169 && b === 254) return null; // link-local (APIPA)
  return `${octets[0]}.${octets[1]}.${octets[2]}`;
}

/**
 * Common host octets to probe within the detected /24, beyond the matched preset
 * and the guessed gateway. ELM327 Wi-Fi dongles overwhelmingly sit on `.1` or
 * `.10`; the rest are pragmatic fallbacks seen in the wild. Kept short so the
 * sequential probe stays fast and time-boxed.
 */
export const WIFI_PROBE_HOST_OCTETS = [1, 10, 5, 100, 254] as const;

export interface WifiHostSuggestion {
  /** Presets reordered so subnet matches come first. Falls back to the input order. */
  presets: string[];
  /** The preset that matches the device's subnet, if any. */
  matchedPreset: string | null;
  /** Likely gateway IP for the subnet, offered as an extra chip when not already a preset. */
  suggestedGateway: string | null;
  /** The /24 subnet prefix derived from the device IP, e.g. "192.168.4". */
  subnet: string | null;
}

/**
 * Given the device's IPv4 address and the static preset list, reorder the presets so
 * subnet matches surface first and surface the likely gateway as an extra suggestion.
 *
 * Falls back gracefully (original preset order, no suggestion) when the device IP is
 * unavailable or not a usable LAN address.
 */
export function suggestWifiHosts(
  deviceIp: string | null | undefined,
  presets: readonly string[],
): WifiHostSuggestion {
  const subnet = subnetOf(deviceIp);
  if (!subnet) {
    return { presets: [...presets], matchedPreset: null, suggestedGateway: null, subnet: null };
  }
  const matching = presets.filter((p) => subnetOf(p) === subnet);
  const rest = presets.filter((p) => subnetOf(p) !== subnet);
  const gateway = `${subnet}.1`;
  const gatewayIsPreset = matching.includes(gateway);
  return {
    presets: [...matching, ...rest],
    matchedPreset: matching[0] ?? null,
    suggestedGateway: gatewayIsPreset ? null : gateway,
    subnet,
  };
}

/**
 * Build the ordered, de-duplicated list of candidate adapter IPs to actively
 * probe within the device's detected /24, so we can confirm the real adapter IP
 * instead of guessing. Order (most-likely first):
 *   1. the preset matching the joined subnet, if any
 *   2. the guessed gateway `${subnet}.1`
 *   3. a small set of common host octets in the same /24
 *
 * The device's own address is never probed. Returns an empty list when no usable
 * /24 can be derived (e.g. web preview or unavailable network info), signalling
 * the caller to fall back to the static-preset chooser.
 */
export function wifiProbeCandidates(
  deviceIp: string | null | undefined,
  presets: readonly string[],
): string[] {
  const { matchedPreset, subnet } = suggestWifiHosts(deviceIp, presets);
  if (!subnet) return [];
  const self = deviceIp ? deviceIp.trim() : null;
  const ordered: string[] = [];
  const push = (ip: string | null) => {
    if (ip && ip !== self && !ordered.includes(ip)) ordered.push(ip);
  };
  push(matchedPreset);
  push(`${subnet}.1`);
  for (const octet of WIFI_PROBE_HOST_OCTETS) push(`${subnet}.${octet}`);
  return ordered;
}
