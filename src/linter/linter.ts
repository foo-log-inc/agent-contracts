import type { Dsl } from "../types.js";
import type { LintRule, LintDiagnostic } from "./types.js";
import { bindingCompletenessRule } from "./rules/binding-completeness.js";
import { bindingDirectionMatchRule } from "./rules/binding-direction-match.js";
import { slotDeclarationExistsRule } from "./rules/slot-declaration-exists.js";
import { artifactDataflowRule } from "./rules/artifact-dataflow.js";
import { componentContractBindingRule } from "./rules/component-contract-binding.js";

/**
 * The lint rules that read the files that tools name (cli_contract, component_contract) or the effects of the tools,
 * which are derived from those files. The other lint rules are invariants and Relations of the Contracts
 * (contracts/, stage `lint` of `x-diagnostics`).
 */
const builtinRules: LintRule[] = [
  bindingCompletenessRule,
  bindingDirectionMatchRule,
  slotDeclarationExistsRule,
  artifactDataflowRule,
  componentContractBindingRule,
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
