/**
 * Format audit results for CLI output.
 */
import type { AuditRunResult } from "./auditor.js";
import type { OutputFormat } from "./types.js";
import { renderText, RENDERERS } from "../render-runtime/index.js";

/** The record that `--format json` prints for one audit result. */
function reportRecord(r: AuditRunResult): Record<string, unknown> {
  return {
    audit_type: r.auditType,
    task_id: r.taskId,
    status: r.status,
    ...(r.data === undefined ? {} : { data: r.data }),
    ...(r.errorMessage === undefined ? {} : { error: r.errorMessage }),
    follow_ups_used: r.followUpsUsed,
    retries_used: r.retriesUsed,
  };
}

export function formatAuditResult(r: AuditRunResult, format: OutputFormat): string {
  switch (format) {
    case "json":
      return renderText(RENDERERS.auditReportJson, { value: reportRecord(r) });
    case "markdown":
      return renderText(RENDERERS.auditReportMarkdown, r);
    default:
      return renderText(RENDERERS.auditReportText, r);
  }
}

export function formatAuditResults(results: AuditRunResult[], format: OutputFormat): string {
  if (format === "json") {
    return renderText(RENDERERS.auditReportJson, { value: results.map(reportRecord) });
  }
  return results.map((r) => formatAuditResult(r, format)).join("\n\n");
}

export function computeExitCode(results: AuditRunResult[], failOn?: string): number {
  for (const r of results) {
    if (r.status === "success") continue;
    if (r.status === "error") {
      if (r.errorMessage?.includes("not installed")) return 11;
      if (r.errorMessage?.includes("adapter") || r.errorMessage?.includes("API")) return 12;
    }
    return 1;
  }

  const severityRank: Record<string, number> = { info: 0, warning: 1, error: 2, critical: 3 };
  const threshold = severityRank[failOn ?? "critical"] ?? 3;

  for (const r of results) {
    if (r.data?.critical_gaps) {
      for (const gap of r.data.critical_gaps) {
        const rank = severityRank[gap.severity ?? ""] ?? 0;
        if (rank >= threshold) return 10;
      }
    }
  }
  return 0;
}
