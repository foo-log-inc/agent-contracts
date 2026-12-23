import type { Int } from "ssot-contracts/bc-authoring";
import { BindingCheck } from "../generated/behaviors/foo.log.contracts.agent.binding-check@1.0.0.js";
import type { Dsl, SoftwareBinding, GuardrailPolicy } from "../types.js";
import type { ResolvedCheck, GenerateDiagnostic } from "./types.js";

export interface ResolveChecksResult {
  resolved: ResolvedCheck[];
  diagnostics: GenerateDiagnostic[];
}

export function resolveChecks(
  dsl: Dsl,
  binding: SoftwareBinding,
  policy: GuardrailPolicy,
): ResolveChecksResult {
  const resolved: ResolvedCheck[] = [];
  const diagnostics: GenerateDiagnostic[] = [];

  const guardrailImpl = binding.guardrail_impl ?? {};

  const implementations = Object.keys(guardrailImpl).map(id => ({
    id, defined: Object.hasOwn(dsl.guardrails, id) && Boolean(dsl.guardrails[id]),
  }));
  if (!implementations.length) return { resolved, diagnostics };
  const rules = policy.rules.map(({ guardrail: id }, position) => ({ id, position: position as Int }));
  for (const { id, position, path, message, severity } of BindingCheck.resolve({
    software: binding.software, rules, implementations,
  })) {
    if (position < 0) {
      diagnostics.push({ path, message, severity: severity as GenerateDiagnostic["severity"] });
      continue;
    }
    const impl = guardrailImpl[id];
    for (const check of impl.checks) {
      resolved.push({
        guardrail_id: id,
        guardrail: dsl.guardrails[id],
        policy_rule: policy.rules[position],
        check,
      });
    }
  }
  return { resolved, diagnostics };
}
