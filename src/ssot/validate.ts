import type { Dsl } from "../types.js";
import { lint } from "../linter/linter.js";
import { checkDocument, type Command, type LintDiagnostic, type StructureDiagnostic } from "./index.js";

export type DiagnosticMessage = StructureDiagnostic;

export interface SchemaValidationResult {
  success: boolean;
  data?: Dsl;
  /** The faults of the structure (Schemas, extensions, the exclusion of the contracts of a tool) and the warnings. */
  diagnostics: DiagnosticMessage[];
  /**
   * The faults of the references of the DSL, for each command that reports them: the unresolved references (the
   * Relations of the Contracts), the values that the references name (the invariants of the Contracts) and the
   * handoff schemas. Empty when `success` is false: a DSL with a structural fault is reported by `diagnostics` alone.
   */
  references: Record<Command, DiagnosticMessage[]>;
  /**
   * The diagnostics of the lint rules (lint and check report them): the rules that the Contracts state, then the rules
   * of src/linter/ that read the whole DSL. Empty when `success` is false, as `references`.
   */
  lint: LintDiagnostic[];
}

/**
 * Checks a DSL against the Contracts of contracts/ (src/ssot/): the structure, the extensions, the references and the
 * values that they name. The deprecated spellings `x-extensions` and `x-extensions-strict` are the members
 * `extensions` and `extensions_strict` when the DSL does not hold those (a warning for each, and the member is added to
 * `data`): the Contracts bind the declarations of `extensions`, so an alias of the member has to be applied to the
 * document before it is bound, which no Contract states.
 */
export async function validateSchema(data: Record<string, unknown>): Promise<SchemaValidationResult> {
  const deprecationWarnings: DiagnosticMessage[] = [];

  if ("x-extensions" in data && !("extensions" in data)) {
    data["extensions"] = data["x-extensions"];
    deprecationWarnings.push({
      path: "x-extensions",
      message: '"x-extensions" is deprecated. Use "extensions" instead.',
      code: "deprecated-property",
      severity: "warning",
    });
  }

  if ("x-extensions-strict" in data && !("extensions_strict" in data)) {
    data["extensions_strict"] = data["x-extensions-strict"];
    deprecationWarnings.push({
      path: "x-extensions-strict",
      message: '"x-extensions-strict" is deprecated. Use "extensions_strict" instead.',
      code: "deprecated-property",
      severity: "warning",
    });
  }

  const structure = await checkDocument("dsl", data);
  const diagnostics = [...deprecationWarnings, ...structure.diagnostics];

  if (structure.value === undefined) return { success: false, diagnostics, references: structure.references, lint: structure.lint };

  const success = diagnostics.every((d) => d.severity === "warning");
  const value = structure.value as Dsl;
  return {
    success,
    data: value,
    diagnostics,
    references: success ? structure.references : { validate: [], lint: [] },
    lint: success ? [...structure.lint, ...lint(value)] : [],
  };
}
