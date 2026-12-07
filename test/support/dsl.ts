import type { Dsl } from "../../src/types.js";
import { applyDefaults, deriveDsl, type ConfigurationRun, type LintDiagnostic, type PromptContextKind } from "../../src/ssot/index.js";
import { validateSchema, type DiagnosticMessage } from "../../src/ssot/validate.js";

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
  return result.references.validate;
}

/**
 * The diagnostics of the lint rules that `lint` reports for a DSL (as `dslOf` returns it): the rules that the
 * Contracts state; only those of the rule `ruleId` when it is given. The DSL must pass
 * the structure checks, as it does for the command.
 */
export async function lintDiagnosticsOf(dsl: Dsl, ruleId?: string): Promise<LintDiagnostic[]> {
  const result = await validateSchema(structuredClone(dsl) as unknown as Record<string, unknown>);
  if (!result.success) {
    throw new Error(`The DSL does not pass the structure checks: ${JSON.stringify(result.diagnostics)}`);
  }
  return ruleId === undefined ? result.lint : result.lint.filter((d) => d.ruleId === ruleId);
}

/**
 * The context of the templates of the element `id` of `kind` of a DSL (`system` for the system): the output of the
 * operation of the Contract of the kind (deriveDsl), with the defaults of the Schemas applied to the DSL. With
 * `configuration`, the context of the system of the render of that configuration (its bindings).
 */
export async function contextOf(dsl: Dsl, kind: PromptContextKind, id: string, configuration?: ConfigurationRun): Promise<any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const context = (await deriveDsl(dsl, [kind], configuration)).contexts[kind]?.[kind === "system" ? "system" : id];
  if (context === undefined) throw new Error(`The derivation of the DSL has no context of ${kind} "${id}"`);
  return context;
}
