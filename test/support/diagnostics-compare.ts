import type { Entry } from "../../scripts/diagnostics-baseline.js";
import { elementPositionOf } from "./contracts.js";

/**
 * Comparison of the diagnostics of one (input, command) pair with its baseline.
 *
 * Rules:
 * 1. The exit codes are equal.
 * 2. The rows other than schema-validation are equal as multisets (the same row occurs the same number of times).
 * 3. The schema-validation rows are equal as sets of element positions.
 * 4. The order of the diagnostics and 5. their messages are not compared.
 * A row is (code or ruleId, path, severity).
 *
 * A required member that is missing belongs to the element that lacks it: zod reports it at the member (the message
 * ends with "received undefined"), JSON Schema at the element (the path of the parent). The comparison takes the
 * element for both, so that the position of the row is the same whichever processor reports it (the same rule as
 * test/contracts.test.ts).
 *
 * A pair whose command failed before producing a diagnostics array (error text) is equal to its baseline when it
 * failed in the same way: both have no array and the same exit code.
 */

export interface Row {
  id: string;
  path: string;
  severity: string;
}

export type DifferenceKind = "exit" | "extra" | "missing" | "failure";

export interface Difference {
  input: string;
  command: string;
  kind: DifferenceKind;
  /** The row of an extra or missing difference; the exit codes of an exit difference are in `detail` */
  row?: Row;
  detail?: string;
}

/** A difference the ssot-contracts rules make unavoidable, declared with its category and reason. */
export interface DeclaredDifference extends Difference {
  category: "D-1" | "D-2" | "D-3" | "D-4";
  reason: string;
}

export const SCHEMA_CODE = "schema-validation";

/** Position of the element a schema-validation row reports: the path cut at the longest select pattern of contracts/ssot.config.yaml. */
export function elementPosition(path: string): string {
  return elementPositionOf(path);
}

/** The path without its last token (`a.b[0].c` → `a.b[0]`, `a.b[0]` → `a.b`, `a` → ""). */
function parentPath(path: string): string {
  return path.replace(/(\[\d+\]|\.?[^.[\]]+)$/, "");
}

export function rowsOf(entry: Entry): Row[] {
  return (entry.diagnostics ?? []).map((d) => ({
    id: d.code ?? d.ruleId ?? "",
    path: d.code === SCHEMA_CODE && d.message.endsWith("received undefined") ? parentPath(d.path) : d.path,
    severity: d.severity ?? "",
  }));
}

export function rowKey(row: Row): string {
  return `${row.id}\u0000${row.path}\u0000${row.severity}`;
}

function counts(keys: string[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const key of keys) map.set(key, (map.get(key) ?? 0) + 1);
  return map;
}

function rowOfKey(key: string): Row {
  const [id, path, severity] = key.split("\u0000");
  return { id, path, severity };
}

export function compareEntries(baseline: Entry, actual: Entry): Difference[] {
  const where = { input: baseline.input, command: baseline.command };
  const differences: Difference[] = [];
  if (baseline.exitCode !== actual.exitCode) {
    differences.push({ ...where, kind: "exit", detail: `${baseline.exitCode} -> ${actual.exitCode}` });
  }
  if ((baseline.diagnostics === null) !== (actual.diagnostics === null)) {
    differences.push({ ...where, kind: "failure", detail: baseline.diagnostics === null ? "baseline failed" : "actual failed" });
    return differences;
  }

  const baselineRows = rowsOf(baseline);
  const actualRows = rowsOf(actual);

  const others = (rows: Row[]): string[] => rows.filter((r) => r.id !== SCHEMA_CODE).map(rowKey);
  const schemas = (rows: Row[]): string[] =>
    [...new Set(rows.filter((r) => r.id === SCHEMA_CODE).map((r) => elementPosition(r.path)))].map((position) =>
      rowKey({ id: SCHEMA_CODE, path: position, severity: "error" }),
    );

  for (const [select, multiset] of [
    [others, true],
    [schemas, false],
  ] as const) {
    const before = counts(select(baselineRows));
    const after = counts(select(actualRows));
    for (const key of new Set([...before.keys(), ...after.keys()])) {
      const delta = (after.get(key) ?? 0) - (before.get(key) ?? 0);
      if (!multiset && delta === 0) continue;
      for (let i = 0; i < Math.abs(delta); i++) {
        differences.push({ ...where, kind: delta > 0 ? "extra" : "missing", row: rowOfKey(key) });
      }
    }
  }
  return differences;
}

/** Stable text of a difference, for equality of the actual and the declared differences. */
export function differenceKey(d: Difference): string {
  const row = d.row ? `${d.row.id}|${d.row.path}|${d.row.severity}` : "";
  return `${d.input}|${d.command}|${d.kind}|${row}|${d.kind === "exit" || d.kind === "failure" ? (d.detail ?? "") : ""}`;
}
