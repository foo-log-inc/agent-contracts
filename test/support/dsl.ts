import type { Dsl } from "../../src/types.js";
import { applyDefaults } from "../../src/ssot/index.js";
import { checkReferences, validateSchema, type DiagnosticMessage } from "../../src/validator/index.js";

/**
 * A DSL value with the defaults of the Schemas of the Contracts applied (the typed value that the code under test
 * reads). The value is not checked: the tests that check a DSL call validateSchema.
 */
export function dslOf(raw: unknown): Dsl {
  return applyDefaults("dsl", raw) as Dsl;
}

/**
 * The reference diagnostics that `validate` reports for a DSL (as `dslOf` returns it): the unresolved references of
 * the Relations of the Contracts, then the checks of the values that the references name. The DSL must pass the
 * structure checks, as it does for the command.
 */
export async function referenceDiagnosticsOf(dsl: Dsl): Promise<DiagnosticMessage[]> {
  const result = await validateSchema(structuredClone(dsl) as unknown as Record<string, unknown>);
  if (!result.success) {
    throw new Error(`The DSL does not pass the structure checks: ${JSON.stringify(result.diagnostics)}`);
  }
  return [...result.references.validate, ...checkReferences(result.data!)];
}
