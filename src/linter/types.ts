import type { Dsl } from "../types.js";
import type { LintDiagnostic } from "../ssot/diagnostics.js";

export type { LintDiagnostic, Severity } from "../ssot/diagnostics.js";

export interface LintRule {
  id: string;
  description: string;
  run(dsl: Dsl): LintDiagnostic[];
}
