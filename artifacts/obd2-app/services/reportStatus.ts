export type ReportStatus = "NOT SCANNED" | "INCOMPLETE" | "FAULTS DETECTED" | "NO FAULTS DETECTED";

export function assessScan(entries: { status: string; faultCount: number }[]): ReportStatus {
  if (entries.length === 0) return "NOT SCANNED";
  if (entries.some((entry) => entry.status !== "found")) return "INCOMPLETE";
  return entries.some((entry) => entry.faultCount > 0) ? "FAULTS DETECTED" : "NO FAULTS DETECTED";
}
