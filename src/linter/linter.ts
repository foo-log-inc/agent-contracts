import type { Dsl } from "../types.js";
import type { LintRule, LintDiagnostic } from "./types.js";
import { bindingCompletenessRule } from "./rules/binding-completeness.js";
import { bindingDirectionMatchRule } from "./rules/binding-direction-match.js";
import { slotDeclarationExistsRule } from "./rules/slot-declaration-exists.js";
import { artifactDataflowRule } from "./rules/artifact-dataflow.js";

/**
 * The lint rules that read the cli_contract files that tools name or the effects of the tools,
 * which are derived from those files. The other lint rules are invariants and Relations of the Contracts
 * (contracts/, stage `lint` of `x-diagnostics`).
 */
const builtinRules: LintRule[] = [
  bindingCompletenessRule,
  bindingDirectionMatchRule,
  slotDeclarationExistsRule,
  artifactDataflowRule,
];

export function lint(
  dsl: Dsl,
  rules: LintRule[] = builtinRules,
): LintDiagnostic[] {
  const diagnostics: LintDiagnostic[] = [];
  for (const rule of rules) {
    diagnostics.push(...rule.run(dsl));
  }
  return diagnostics;
}
