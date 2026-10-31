import { assessScan } from "@/services/reportStatus";

describe("report completeness", () => {
  it("never calls an unscanned vehicle healthy", () => {
    expect(assessScan([])).toBe("NOT SCANNED");
  });
  it.each(["pending", "scanning", "not_found"])("marks %s incomplete", (status) => {
    expect(assessScan([{ status, faultCount: 0 }])).toBe("INCOMPLETE");
  });
  it("reports faults without inferring safety from severity", () => {
    expect(assessScan([{ status: "found", faultCount: 1 }])).toBe("FAULTS DETECTED");
  });
  it("limits clean results to checked systems", () => {
    expect(assessScan([{ status: "found", faultCount: 0 }])).toBe("NO FAULTS DETECTED");
  });
});
