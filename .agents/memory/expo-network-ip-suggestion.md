---
name: expo-network IP/subnet suggestion
description: How to suggest a LAN device IP with expo-network, which exposes no gateway/subnet-mask API.
---

# Suggesting an adapter IP from the phone's Wi-Fi network

`expo-network` (SDK 54, `~8.0.x`) only exposes `getIpAddressAsync()` (the device's own
IPv4) and `getNetworkStateAsync()`. There is **no** API for the gateway or subnet mask.

**Why:** to suggest which LAN IP a peer device (e.g. a Wi-Fi OBD2 ELM327 adapter on its
own hotspot) lives at, you must infer it from the device's own IP, not query it.

**How to apply:**
- Derive the `/24` subnet from the device IP (first three octets) and assume the peer is on
  the same subnet. Reorder/highlight known presets whose subnet matches.
- Guess the gateway as `${subnet}.1` and offer it as an extra hint — it is only a guess.
- Reject loopback (`127.`), unspecified (`0.`), and link-local APIPA (`169.254.`) before
  deriving a subnet; on web preview `getIpAddressAsync` may return `0.0.0.0` or throw, so
  always wrap in try/catch and fall back to the static presets.
- Keep the pure logic in a side-effect-free helper (no native imports) so it is unit-testable
  without jest mocks; component tests that open the panel must still `jest.mock("expo-network")`
  to avoid act() warnings from the late async state update.
