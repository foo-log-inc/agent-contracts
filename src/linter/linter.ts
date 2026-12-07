import type { Dsl } from "../types.js";
import type { LintRule, LintDiagnostic } from "./types.js";
import { mergeIntegrityRule } from "./rules/merge-integrity.js";
import { artifactRequiredValidationWiringRule } from "./rules/artifact-required-validation-wiring.js";
import { semanticValidationPhaseCoverageRule } from "./rules/semantic-validation-phase-coverage.js";
import { entityNoGuardrailsRule } from "./rules/entity-guardrail-binding.js";
import {
  agentKeyCasingRule,
  taskKeyCasingRule,
  artifactKeyCasingRule,
  toolKeyCasingRule,
  validationKeyCasingRule,
  handoffTypeKeyCasingRule,
  policyKeyCasingRule,
} from "./rules/key-casing.js";
import { bindingCompletenessRule } from "./rules/binding-completeness.js";
import { bindingDirectionMatchRule } from "./rules/binding-direction-match.js";
import { slotDeclarationExistsRule } from "./rules/slot-declaration-exists.js";
import { artifactDataflowRule } from "./rules/artifact-dataflow.js";
import { componentContractBindingRule } from "./rules/component-contract-binding.js";

/**
 * The lint rules that read the whole DSL, the files that tools name, or the effects of the tools. The lint rules of
 * one element are invariants and Relations of the Contracts (contracts/, stage `lint` of `x-diagnostics`).
 */
const builtinRules: LintRule[] = [
  mergeIntegrityRule,
  artifactRequiredValidationWiringRule,
  semanticValidationPhaseCoverageRule,
  entityNoGuardrailsRule,
  bindingCompletenessRule,
  bindingDirectionMatchRule,
  slotDeclarationExistsRule,
  artifactDataflowRule,
  componentContractBindingRule,
  agentKeyCasingRule,
  taskKeyCasingRule,
  artifactKeyCasingRule,
  toolKeyCasingRule,
  validationKeyCasingRule,
  handoffTypeKeyCasingRule,
  policyKeyCasingRule,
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
