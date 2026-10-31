import type { HealthReport } from "@/context/OBDContext";

export function shareableReport(report: HealthReport, redactVin: boolean) {
  const payload = report.aiPayload as { vehicle?: { vin?: string } };
  const vin = report.vehicleSnapshot?.vin || payload.vehicle?.vin;
  const serialized = JSON.stringify(report);
  return JSON.parse(redactVin && vin ? serialized.split(vin).join("[REDACTED]") : serialized) as HealthReport;
}

const escapeHtml = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (char) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]!),
);

export function reportHtml(report: HealthReport) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Diagnostic report</title>
  <style>body{font-family:Arial,sans-serif;padding:32px;color:#17202a}h1{font-size:24px}
  td,th{padding:10px;border:1px solid #ccd0d5;text-align:left}table{border-collapse:collapse;width:100%}
  p{line-height:1.6}footer{margin-top:32px;font-size:12px}</style></head><body>
  <h1>Vehicle diagnostic report</h1><p>${escapeHtml(new Date(report.generatedAt).toLocaleString())}</p>
  <h2>${escapeHtml(report.status ?? "UNVERIFIED")}</h2><p>${escapeHtml(report.summary)}</p>
  <table><thead><tr><th>Code</th><th>Module</th><th>Description</th></tr></thead><tbody>
  ${report.dtcs.map((fault) => `<tr><td>${escapeHtml(fault.code)}</td><td>${escapeHtml(fault.ecuName)}</td><td>${escapeHtml(fault.description)}</td></tr>`).join("")}
  </tbody></table><footer>Results cover only successfully checked systems. No fault codes does not establish mechanical safety. Clearing codes does not repair faults.</footer>
  </body></html>`;
}
