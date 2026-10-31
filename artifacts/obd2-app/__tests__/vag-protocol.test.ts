import {
  vagCanIds,
  VAG_CAN_IDS,
  buildReadDtcCommand,
  buildClearDtcCommand,
  buildReadDataByIdentifierCommand,
  parseIsoTpPayload,
  parseNegativeResponse,
  parseUdsDtcResponse,
  decodeUdsDtc,
  VagProtocol,
  VagProtocolError,
  type RawCommander,
} from "../protocols/vagProtocol";

describe("vagCanIds", () => {
  it("maps powertrain modules to the legislated OBD range", () => {
    expect(vagCanIds("01")).toEqual({ request: 0x7e0, response: 0x7e8 });
    expect(vagCanIds("02")).toEqual({ request: 0x7e1, response: 0x7e9 });
  });

  it("uses the +0x6A offset for non-powertrain VAG UDS modules", () => {
    for (const [addr, ids] of Object.entries(VAG_CAN_IDS)) {
      if (addr === "01" || addr === "02" || addr === "25") continue;
      expect(ids.response).toBe(ids.request + 0x6a);
    }
  });

  it("returns null for an unknown module", () => {
    expect(vagCanIds("99")).toBeNull();
  });
});

describe("UDS request builders", () => {
  it("builds ReadDTCInformation.reportDTCByStatusMask", () => {
    expect(buildReadDtcCommand()).toBe("1902FF");
    expect(buildReadDtcCommand(0x08)).toBe("190208");
  });

  it("builds ClearDiagnosticInformation for all groups", () => {
    expect(buildClearDtcCommand()).toBe("14FFFFFF");
  });

  it("builds ReadDataByIdentifier with a 16-bit DID", () => {
    expect(buildReadDataByIdentifierCommand(0xf190)).toBe("22F190");
    expect(buildReadDataByIdentifierCommand(0x0405)).toBe("220405");
  });
});

describe("parseIsoTpPayload", () => {
  it("parses a single-frame response without spaces", () => {
    expect(parseIsoTpPayload("5902FF00\r\r>")).toEqual([0x59, 0x02, 0xff, 0x00]);
  });

  it("parses a single-frame response with spaces (ATS1)", () => {
    expect(parseIsoTpPayload("59 02 FF 00\r>")).toEqual([0x59, 0x02, 0xff, 0x00]);
  });

  it("reassembles an index-prefixed multi-frame response and trims to length", () => {
    const raw = "00A\r0:5902FFE1E0\r1:00081347000000\r>";
    // total length 0x0A = 10 bytes
    expect(parseIsoTpPayload(raw)).toEqual([
      0x59, 0x02, 0xff, 0xe1, 0xe0, 0x00, 0x08, 0x13, 0x47, 0x00,
    ]);
  });

  it("reassembles multi-frame with spaces", () => {
    const raw = "014\r0: 49 02 01 00 00 00\r1: 31 47 31 4A 43 35\r>";
    expect(parseIsoTpPayload(raw)).toEqual([
      0x49, 0x02, 0x01, 0x00, 0x00, 0x00, 0x31, 0x47, 0x31, 0x4a, 0x43, 0x35,
    ]);
  });

  it("returns [] for adapter non-data replies", () => {
    expect(parseIsoTpPayload("NO DATA\r>")).toEqual([]);
    expect(parseIsoTpPayload("?\r>")).toEqual([]);
    expect(parseIsoTpPayload("UNABLE TO CONNECT\r>")).toEqual([]);
  });
});

describe("parseNegativeResponse", () => {
  it("recognises a UDS negative response with a known NRC", () => {
    expect(parseNegativeResponse([0x7f, 0x19, 0x31])).toEqual({
      service: 0x19,
      nrc: 0x31,
      name: "Request out of range",
    });
  });

  it("names an unknown NRC by its hex value", () => {
    expect(parseNegativeResponse([0x7f, 0x22, 0x42])).toEqual({
      service: 0x22,
      nrc: 0x42,
      name: "NRC 0x42",
    });
  });

  it("returns null for a positive response", () => {
    expect(parseNegativeResponse([0x59, 0x02, 0xff])).toBeNull();
  });
});

describe("decodeUdsDtc", () => {
  it("decodes the SAE code from the first two bytes and keeps the failure-type byte", () => {
    expect(decodeUdsDtc(0x01, 0x71, 0x13)).toEqual({
      code: "P0171",
      failureTypeByte: 0x13,
    });
  });

  it("decodes a chassis (C) category code", () => {
    // high two bits = 01 → "C"
    expect(decodeUdsDtc(0x40, 0x01, 0x00).code).toBe("C0001");
  });
});

describe("parseUdsDtcResponse", () => {
  it("parses confirmed and pending DTCs with status flags", () => {
    // 59 02 FF | 01 07 13 (P0107, ftb 13, status 08=confirmed)
    //         | 00 68 13 (P0068, ftb 13, status 04=pending)
    const bytes = [0x59, 0x02, 0xff, 0x01, 0x07, 0x13, 0x08, 0x00, 0x68, 0x13, 0x04];
    const dtcs = parseUdsDtcResponse(bytes);
    expect(dtcs).toHaveLength(2);
    expect(dtcs[0]).toMatchObject({
      code: "P0107",
      failureTypeByte: 0x13,
      confirmed: true,
      pending: false,
    });
    expect(dtcs[1]).toMatchObject({
      code: "P0068",
      confirmed: false,
      pending: true,
    });
  });

  it("skips all-zero padding records", () => {
    const bytes = [0x59, 0x02, 0xff, 0x00, 0x00, 0x00, 0x00];
    expect(parseUdsDtcResponse(bytes)).toEqual([]);
  });

  it("returns [] when the payload is not a reportDTCByStatusMask response", () => {
    expect(parseUdsDtcResponse([0x62, 0xf1, 0x90])).toEqual([]);
  });
});

// ─── Live reader against a scripted fake adapter ──────────────────────────────

class FakeAdapter implements RawCommander {
  sent: string[] = [];
  constructor(private readonly script: Record<string, string>) {}
  async sendCommand(cmd: string): Promise<string> {
    this.sent.push(cmd);
    if (cmd in this.script) return this.script[cmd];
    return "OK\r>"; // AT setup commands
  }
}

describe("VagProtocol", () => {
  it.each(["7F1911", "7F1933", "5902FF01", "620190", "NO DATA"])(
    "does not report rejected or incomplete reply %s as a clean module",
    async (reply) => {
      const fake = new FakeAdapter({ "1902FF": reply });
      const result = await new VagProtocol(fake).scanModule("03");
      expect(result).toMatchObject({ responded: false, dtcs: [] });
      expect(result.error).toBeTruthy();
      expect(fake.sent.slice(-2)).toEqual(["ATSH7DF", "ATCRA"]);
    }
  );

  it("rejects unsupported clone setup commands", async () => {
    const fake = new FakeAdapter({ ATCAF1: "?" });
    await expect(new VagProtocol(fake).configure()).rejects.toThrow("ATCAF1");
    expect(fake.sent).not.toContain("1902FF");
  });

  it("restores targeting after a receive-filter setup rejection", async () => {
    const fake = new FakeAdapter({ ATCRA77D: "?" });
    const result = await new VagProtocol(fake).scanModule("03");
    expect(result.responded).toBe(false);
    expect(fake.sent).not.toContain("1902FF");
    expect(fake.sent.slice(-2)).toEqual(["ATSH7DF", "ATCRA"]);
  });

  it("configures the adapter for CAN with auto-formatting", async () => {
    const fake = new FakeAdapter({});
    const vag = new VagProtocol(fake);
    await vag.configure();
    expect(fake.sent).toEqual(["ATSP6", "ATCAF1", "ATE0", "ATS0", "ATH0"]);
  });

  it("targets a module's CAN IDs then reads and decodes its DTCs", async () => {
    const fake = new FakeAdapter({
      "1902FF": "5902FF010713080068130400000000\r>",
    });
    const vag = new VagProtocol(fake);
    const dtcs = await vag.readModuleDtcs("03");

    expect(fake.sent).toContain("ATSH713"); // ABS request ID
    expect(fake.sent).toContain("ATCRA77D"); // ABS response ID
    expect(fake.sent).toContain("1902FF");
    // Adapter restored to the OBD broadcast header + open filter afterwards.
    expect(fake.sent[fake.sent.length - 2]).toBe("ATSH7DF");
    expect(fake.sent[fake.sent.length - 1]).toBe("ATCRA");

    expect(dtcs.map((d) => d.code)).toEqual(["P0107", "P0068"]);
    expect(dtcs[0].confirmed).toBe(true);
    expect(dtcs[1].pending).toBe(true);
  });

  it("restores the default OBD header after scanning so later reads aren't pinned", async () => {
    const fake = new FakeAdapter({ "1902FF": "5902FF00000000\r>" });
    const vag = new VagProtocol(fake);
    await vag.scanModules(["01", "56"]);
    // The last module targeted is 56 (ATSH767); the adapter must not be left
    // pinned there — the final commands restore the broadcast header.
    expect(fake.sent[fake.sent.length - 2]).toBe("ATSH7DF");
    expect(fake.sent[fake.sent.length - 1]).toBe("ATCRA");
    expect(fake.sent[fake.sent.length - 1]).not.toBe("ATSH767");
  });

  it("throws on a UDS negative response", async () => {
    const fake = new FakeAdapter({ "1902FF": "7F1931\r>" });
    const vag = new VagProtocol(fake);
    await expect(vag.readModuleDtcs("03")).rejects.toBeInstanceOf(VagProtocolError);
  });

  it("throws for an unknown module address", async () => {
    const fake = new FakeAdapter({});
    const vag = new VagProtocol(fake);
    await expect(vag.readModuleDtcs("99")).rejects.toBeInstanceOf(VagProtocolError);
  });

  it("scanModule reports a silent module as not responded without throwing", async () => {
    const fake = new FakeAdapter({ "1902FF": "NO DATA\r>" });
    const vag = new VagProtocol(fake);
    const result = await vag.scanModule("15");
    expect(result).toMatchObject({ address: "15", responded: false, dtcs: [] });
    expect(result.error).toBeTruthy();
  });

  it("scanModule reports a present, fault-free module as responded", async () => {
    const fake = new FakeAdapter({ "1902FF": "5902FF00000000\r>" });
    const vag = new VagProtocol(fake);
    const result = await vag.scanModule("17");
    expect(result).toEqual({ address: "17", responded: true, dtcs: [] });
  });

  it("scanModules walks a list of addresses", async () => {
    const fake = new FakeAdapter({ "1902FF": "5902FF00000000\r>" });
    const vag = new VagProtocol(fake);
    const results = await vag.scanModules(["01", "03", "19"]);
    expect(results.map((r) => r.address)).toEqual(["01", "03", "19"]);
    expect(results.every((r) => r.responded)).toBe(true);
  });

  it("clearModuleDtcs returns true on a UDS positive response (0x54)", async () => {
    const fake = new FakeAdapter({ "14FFFFFF": "54\r>" });
    const vag = new VagProtocol(fake);
    expect(await vag.clearModuleDtcs("01")).toBe(true);
  });

  it("clearModuleDtcs returns false on a negative response", async () => {
    const fake = new FakeAdapter({ "14FFFFFF": "7F1422\r>" });
    const vag = new VagProtocol(fake);
    expect(await vag.clearModuleDtcs("01")).toBe(false);
  });

  it("readDataByIdentifier returns the data bytes after the echoed DID", async () => {
    const fake = new FakeAdapter({ "22F190": "62F19057565A5A\r>" });
    const vag = new VagProtocol(fake);
    expect(await vag.readDataByIdentifier("01", 0xf190)).toEqual([
      0x57, 0x56, 0x5a, 0x5a,
    ]);
  });
});
