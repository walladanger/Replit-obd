import {
  CharCaps,
  describeGatt,
  isKnownObdService,
  selectNotifyChars,
  selectWriteChar,
  shortUuid,
  shouldWriteWithoutResponse,
} from "@/services/elm327/bleSelect";

const cap = (uuid: string, p: Partial<CharCaps> = {}): CharCaps => ({
  uuid,
  write: false,
  writeWithoutResponse: false,
  notify: false,
  indicate: false,
  ...p,
});

const FFF0 = "0000fff0-0000-1000-8000-00805f9b34fb";
const FFF1 = "0000fff1-0000-1000-8000-00805f9b34fb";
const FFF2 = "0000fff2-0000-1000-8000-00805f9b34fb";
const FFE0 = "0000ffe0-0000-1000-8000-00805f9b34fb";

describe("selectWriteChar", () => {
  it("returns null when nothing is writable", () => {
    expect(selectWriteChar([cap(FFF1, { notify: true })])).toBeNull();
  });

  it("picks the only writable characteristic", () => {
    const c = cap(FFF2, { write: true });
    expect(selectWriteChar([cap(FFF1, { notify: true }), c])).toBe(c);
  });

  it("prefers a known TX UUID over an unknown writable one", () => {
    const unknown = cap("0000abcd-0000-1000-8000-00805f9b34fb", {
      write: true,
      writeWithoutResponse: true,
    });
    const knownTx = cap(FFF2, { write: true });
    expect(selectWriteChar([unknown, knownTx])).toBe(knownTx);
  });

  it("prefers write-without-response among otherwise-equal unknown chars", () => {
    const withResponse = cap("0000aaaa-0000-1000-8000-00805f9b34fb", {
      write: true,
    });
    const withoutResponse = cap("0000bbbb-0000-1000-8000-00805f9b34fb", {
      writeWithoutResponse: true,
    });
    expect(selectWriteChar([withResponse, withoutResponse])).toBe(withoutResponse);
  });
});

describe("selectNotifyChars", () => {
  it("returns every notify/indicate characteristic", () => {
    const chars = [
      cap(FFF2, { write: true }),
      cap(FFF1, { notify: true }),
      cap("0000cccc-0000-1000-8000-00805f9b34fb", { indicate: true }),
    ];
    const result = selectNotifyChars(chars);
    expect(result).toHaveLength(2);
    expect(result.map((c) => c.uuid)).toContain(FFF1);
  });

  it("orders known RX UUIDs first", () => {
    const unknown = cap("0000dddd-0000-1000-8000-00805f9b34fb", { notify: true });
    const knownRx = cap(FFF1, { notify: true });
    const result = selectNotifyChars([unknown, knownRx]);
    expect(result[0]).toBe(knownRx);
  });

  it("returns an empty array when nothing notifies", () => {
    expect(selectNotifyChars([cap(FFF2, { write: true })])).toEqual([]);
  });

  it("restricts to the write char's service when given and matches exist", () => {
    const inService = cap(FFF1, { notify: true, serviceUUID: FFF0 });
    const otherService = cap("0000eeee-0000-1000-8000-00805f9b34fb", {
      notify: true,
      serviceUUID: FFE0,
    });
    const result = selectNotifyChars([inService, otherService], FFF0);
    expect(result).toHaveLength(1);
    expect(result[0]).toBe(inService);
  });

  it("falls back to all notify chars when the write service has none", () => {
    const otherService = cap("0000eeee-0000-1000-8000-00805f9b34fb", {
      notify: true,
      serviceUUID: FFE0,
    });
    const result = selectNotifyChars([otherService], FFF0);
    expect(result).toHaveLength(1);
    expect(result[0]).toBe(otherService);
  });
});

describe("shouldWriteWithoutResponse", () => {
  it("is true only when the chosen char supports write-without-response", () => {
    expect(shouldWriteWithoutResponse(cap(FFF2, { writeWithoutResponse: true }))).toBe(true);
    expect(shouldWriteWithoutResponse(cap(FFF2, { write: true }))).toBe(false);
    expect(shouldWriteWithoutResponse(null)).toBe(false);
  });
});

describe("shortUuid", () => {
  it("collapses the standard 128-bit base to its 16-bit form", () => {
    expect(shortUuid(FFF0)).toBe("FFF0");
  });

  it("leaves custom UUIDs unchanged", () => {
    const nus = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
    expect(shortUuid(nus)).toBe(nus);
  });
});

describe("isKnownObdService", () => {
  it("matches full and short forms of known services", () => {
    expect(isKnownObdService(FFF0)).toBe(true);
    expect(isKnownObdService("FFF0")).toBe(true);
    expect(isKnownObdService(FFE0)).toBe(true);
    expect(isKnownObdService("6e400001-b5a3-f393-e0a9-e50e24dcca9e")).toBe(true);
  });

  it("rejects unrelated services", () => {
    expect(isKnownObdService("0000180f-0000-1000-8000-00805f9b34fb")).toBe(false);
  });
});

describe("describeGatt", () => {
  it("summarises discovered characteristics grouped by service", () => {
    const chars = [
      cap(FFF2, { serviceUUID: FFF0, writeWithoutResponse: true }),
      cap(FFF1, { serviceUUID: FFF0, notify: true }),
    ];
    const summary = describeGatt(chars);
    expect(summary).toContain("svc FFF0");
    expect(summary).toContain("FFF2[writeNR]");
    expect(summary).toContain("FFF1[notify]");
  });

  it("reports when nothing was discovered", () => {
    expect(describeGatt([])).toMatch(/No GATT characteristics/);
  });
});
