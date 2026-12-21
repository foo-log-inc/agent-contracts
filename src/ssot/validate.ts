import type { Dsl } from "../types.js";
import { checkDocument, type DocumentCheck, type Command, type LintDiagnostic, type StructureDiagnostic } from "./index.js";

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
   * The diagnostics of the lint rules (lint and check report them): the invariants and Relations of the Contracts
   * that declare the stage `lint`. Empty when `success` is false, as `references`.
   */
  lint: LintDiagnostic[];
}

/**
 * Checks a DSL against the Contracts of contracts/ (src/ssot/): the structure, the extensions, the references and the
 * values that they name. The deprecated names of the members that declare the extensions are read as their new names
 * (`compose.rename` of the DSL binding in contracts/ssot.config.yaml), each with a warning.
 */
export async function validateSchema(data: Record<string, unknown>): Promise<SchemaValidationResult> {
  return schemaResult(await checkDocument("dsl", data));
}

export function schemaResult(structure: DocumentCheck): SchemaValidationResult {
  const diagnostics = structure.diagnostics;

  if (structure.value === undefined) return { success: false, diagnostics, references: structure.references, lint: structure.lint };

  const success = diagnostics.every((d) => d.severity === "warning");
  const value = structure.value as Dsl;
  return {
    success,
    data: value,
    diagnostics,
    references: success ? structure.references : { validate: [], lint: [] },
    lint: success ? structure.lint : [],
  };
}
