import type { ScoreResult } from "../scorer/index.js";

export type OutputFormat = "text" | "json";

export interface FormatOptions {
  format: OutputFormat;
  quiet: boolean;
}

/** A diagnostic as the CLI writes it: of the checks (code) or of a lint rule (ruleId). */
export interface CliDiagnostic {
  path: string;
  message: string;
  severity?: string;
  ruleId?: string;
  code?: string;
}

export function formatDiagnostics(
  diagnostics: CliDiagnostic[],
  options: FormatOptions,
): string {
  if (options.quiet && diagnostics.length === 0) return "";

  if (options.format === "json") {
    return JSON.stringify(diagnostics, null, 2);
  }

  return diagnostics
    .map((d) => {
      const severity = d.severity ?? d.code ?? "error";
      const rule = d.ruleId ?? d.code ?? "";
      return `${d.path}: ${severity} [${rule}] ${d.message}`;
    })
    .join("\n");
}

export function formatScoreText(result: ScoreResult): string {
  const lines: string[] = [];
  lines.push(`DSL Completeness Score: ${result.overall}/100`);
  lines.push("");
  for (const d of result.dimensions) {
    const detail = d.total > 0 ? ` (${d.score}/${d.total} ${d.id.split("-")[0]})` : "";
    lines.push(`  ${d.label.padEnd(40)} ${String(d.percent).padStart(3)}%${detail}`);
  }
  const allRecs = result.dimensions.flatMap((d) => d.recommendations);
  if (allRecs.length > 0) {
    lines.push("");
    lines.push("Recommendations:");
    for (const rec of allRecs) lines.push(`  - ${rec}`);
  }
  return lines.join("\n");
}
