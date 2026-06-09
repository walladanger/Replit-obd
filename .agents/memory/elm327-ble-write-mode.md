---
name: ELM327 BLE write-mode handshake
description: Why the BLE ATZ handshake must adapt the GATT write mode at runtime, and the flush-echo pitfall.
---

# Adaptive ATZ write mode for BLE ELM327 clones

Single-characteristic HM-10 / FFE0+FFE1 ELM327 clones only answer in ONE GATT
write mode — either "write without response" or acknowledged "write with
response". The transport picks one at connect time from the characteristic's
advertised capability; if it guesses wrong, the first ATZ never reaches the chip
and the connection dies at "Adapter did not respond to ATZ (reset)".

**Rule:** the first reset handshake must be self-correcting — try the preferred
write mode, then retry in the *other* mode, and keep whichever answers selected
for the rest of the session.

**Why:** the advertised GATT capability is not a reliable indicator of which
write mode the firmware actually services on these clones.

**How to apply:** the shared `probeAtzReset` helper drives this for BOTH the
native ELM327 path and the web (OBDContext) path; transports expose
`getWriteWithoutResponse` / `setWriteWithoutResponse` (and `flush`) so the mode
can flip at runtime. These are optional on `ITransport`/`OBDTransport` — Wi-Fi
omits them and just does same-mode retries.

## Flush-echo pitfall

The handshake writes a lone CR ("flush") to wake the line. The adapter may echo
a bare ">" prompt. Both response assemblers DROP bytes when no command waiter is
registered, so an echo arriving before ATZ registration is harmless — but one
arriving just AFTER registration can satisfy the ATZ waiter with a prompt-only
response. Guard deterministically: drain briefly after flush AND reject any
ATZ response that is only prompt/whitespace (a real ATZ always returns the
firmware ID string), retrying instead of treating it as success.
