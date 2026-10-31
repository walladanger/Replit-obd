import { reportHtml, shareableReport } from "@/services/reportExport";
import type { HealthReport } from "@/context/OBDContext";

const report = {
  generatedAt: 1, summary: "VIN: TESTVIN <script>", dtcs: [],
  aiPayload: { vehicle: { vin: "TESTVIN" } },
} as unknown as HealthReport;

it("redacts VIN in both summary and structured payload without changing the original", () => {
  expect(JSON.stringify(shareableReport(report, true))).not.toContain("TESTVIN");
  expect(report.summary).toContain("TESTVIN");
});
it("retains VIN only when requested", () => {
  expect(JSON.stringify(shareableReport(report, false))).toContain("TESTVIN");
});
it("escapes text in printable reports", () => {
  expect(reportHtml(report)).toContain("&lt;script&gt;");
  expect(reportHtml(report)).not.toContain("<script>");
});
