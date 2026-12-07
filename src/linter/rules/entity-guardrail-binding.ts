import type { Dsl } from "../../types.js";
import type { LintRule, LintDiagnostic } from "../types.js";

export const entityNoGuardrailsRule: LintRule = {
  id: "entity-no-guardrails",
  description:
    "Entity has no effective guardrails (neither entity-side nor scope-side)",

  run(dsl: Dsl): LintDiagnostic[] {
    const diagnostics: LintDiagnostic[] = [];

    const scopeBindings: Record<string, Set<string>> = {
      agents: new Set<string>(),
      tasks: new Set<string>(),
      tools: new Set<string>(),
      artifacts: new Set<string>(),
    };
    for (const guardrail of Object.values(dsl.guardrails)) {
      for (const key of Object.keys(scopeBindings)) {
        const ids = guardrail.scope[key as keyof typeof guardrail.scope] as string[] | undefined;
        if (ids) {
          for (const id of ids) scopeBindings[key].add(id);
        }
      }
    }

    const sections: Array<{ name: string; entities: Record<string, { guardrails?: string[] }> }> = [
      { name: "agents", entities: dsl.agents },
      { name: "tasks", entities: dsl.tasks },
      { name: "tools", entities: dsl.tools },
      { name: "artifacts", entities: dsl.artifacts },
    ];

    for (const { name, entities } of sections) {
      for (const [entityId, entity] of Object.entries(entities)) {
        const hasEntitySide = (entity.guardrails ?? []).length > 0;
        const hasScopeSide = scopeBindings[name].has(entityId);
        if (!hasEntitySide && !hasScopeSide) {
          diagnostics.push({
            ruleId: "entity-no-guardrails",
            severity: "info",
            path: `${name}.${entityId}`,
            message: `${name.slice(0, -1)} "${entityId}" has no effective guardrails`,
          });
        }
      }
    }

    return diagnostics;
  },
};
