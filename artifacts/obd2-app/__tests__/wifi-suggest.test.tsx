import { subnetOf, suggestWifiHosts } from "@/services/elm327";

const PRESETS = ["192.168.0.10", "192.168.4.1", "192.168.1.5"];

describe("subnetOf", () => {
  it("returns the /24 prefix for a normal LAN address", () => {
    expect(subnetOf("192.168.4.5")).toBe("192.168.4");
    expect(subnetOf("10.0.0.42")).toBe("10.0.0");
  });

  it("trims surrounding whitespace", () => {
    expect(subnetOf("  192.168.1.5  ")).toBe("192.168.1");
  });

  it("rejects malformed, out-of-range, or non-LAN addresses", () => {
    expect(subnetOf("")).toBeNull();
    expect(subnetOf(null)).toBeNull();
    expect(subnetOf(undefined)).toBeNull();
    expect(subnetOf("not-an-ip")).toBeNull();
    expect(subnetOf("999.1.1.1")).toBeNull();
    expect(subnetOf("127.0.0.1")).toBeNull(); // loopback
    expect(subnetOf("0.0.0.0")).toBeNull(); // unspecified
    expect(subnetOf("169.254.1.1")).toBeNull(); // link-local APIPA
  });
});

describe("suggestWifiHosts", () => {
  it("falls back to the original preset order when the IP is unavailable", () => {
    const r = suggestWifiHosts(null, PRESETS);
    expect(r.presets).toEqual(PRESETS);
    expect(r.matchedPreset).toBeNull();
    expect(r.suggestedGateway).toBeNull();
    expect(r.subnet).toBeNull();
  });

  it("reorders the matching preset to the front and marks it", () => {
    const r = suggestWifiHosts("192.168.1.77", PRESETS);
    expect(r.subnet).toBe("192.168.1");
    expect(r.matchedPreset).toBe("192.168.1.5");
    expect(r.presets[0]).toBe("192.168.1.5");
    expect(r.presets).toHaveLength(PRESETS.length);
    // No extra gateway chip: the gateway (.1) is not the matched preset but it is
    // still suggested because it isn't among the presets in this subnet.
    expect(r.suggestedGateway).toBe("192.168.1.1");
  });

  it("does not suggest a gateway chip when the gateway is already a matching preset", () => {
    const r = suggestWifiHosts("192.168.4.20", PRESETS);
    expect(r.subnet).toBe("192.168.4");
    expect(r.matchedPreset).toBe("192.168.4.1");
    expect(r.presets[0]).toBe("192.168.4.1");
    expect(r.suggestedGateway).toBeNull();
  });

  it("suggests the gateway when no preset matches the subnet", () => {
    const r = suggestWifiHosts("10.0.0.5", PRESETS);
    expect(r.subnet).toBe("10.0.0");
    expect(r.matchedPreset).toBeNull();
    expect(r.suggestedGateway).toBe("10.0.0.1");
    // Order is preserved when nothing matches.
    expect(r.presets).toEqual(PRESETS);
  });
});
