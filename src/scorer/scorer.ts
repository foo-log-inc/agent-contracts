import type { Dsl } from "../types.js";
import type { Int } from "ssot-contracts/bc-authoring";
import { Coverage } from "../generated/behaviors/foo.log.contracts.agent.coverage@1.0.0.js";
import type { ScoreResult } from "./types.js";

const OPTIONAL_ENTITY_FIELDS: Record<string, { section: string; fields: string[] }> = {
  agents: {
    section: "agents",
    fields: ["responsibilities", "constraints", "rules"],
  },
  tasks: {
    section: "tasks",
    fields: ["description", "responsibilities", "execution_steps", "completion_criteria"],
  },
  artifacts: {
    section: "artifacts",
    fields: ["description", "visibility"],
  },
  tools: {
    section: "tools",
    fields: ["description", "commands"],
  },
  workflow: {
    section: "workflow",
    fields: ["description", "trigger", "entry_conditions"],
  },
  guardrails: {
    section: "guardrails",
    fields: ["rationale", "tags"],
  },
};

function hasNonEmpty(obj: Record<string, unknown>, field: string): boolean {
  const val = obj[field];
  if (val === undefined || val === null) return false;
  if (typeof val === "string") return val.length > 0;
  if (Array.isArray(val)) return val.length > 0;
  return true;
}

function sectionFacts(dsl: Dsl) {
  return Object.values(OPTIONAL_ENTITY_FIELDS).map(({ section, fields }) => {
    const entities = Object.values((dsl as unknown as Record<string, Record<string, Record<string, unknown>>>)[section] ?? {});
    let filled = 0;
    for (const entity of entities) {
      for (const field of fields) if (hasNonEmpty(entity, field)) filled++;
    }
    return { id: section, filled: filled as Int, slots: (entities.length * fields.length) as Int };
  });
}

export function score(dsl: Dsl): ScoreResult {
  const policies = new Set<string>();
  for (const policy of Object.values(dsl.guardrail_policies)) {
    for (const rule of policy.rules) policies.add(rule.guardrail);
  }
  const referenced = new Set<string>();
  for (const wf of Object.values(dsl.workflow)) {
    for (const step of wf.steps) if (step.type === "validation") referenced.add(step.validation);
  }
  for (const task of Object.values(dsl.tasks)) {
    for (const id of task.validations) referenced.add(id);
  }

  const sections = { agents: dsl.agents, tasks: dsl.tasks, tools: dsl.tools, artifacts: dsl.artifacts };
  const targets: Record<string, Record<string, unknown>> = { ...sections, workflows: dsl.workflow };
  const scoped = new Map(Object.keys(sections).map(name => [name, new Set<string>()]));
  const scope = [];
  for (const [guardrail, rule] of Object.entries(dsl.guardrails)) {
    for (const [name, ids] of Object.entries(rule.scope)) {
      if (!Array.isArray(ids) || !Object.hasOwn(targets, name)) continue;
      for (const id of ids) {
        scoped.get(name)?.add(id);
        scope.push({ id: `${guardrail}.scope.${name}: ${id}`, covered: Object.hasOwn(targets[name], id) });
      }
    }
  }
  const entities = [];
  for (const [name, group] of Object.entries(sections)) {
    const bindings = scoped.get(name)!;
    for (const [id, entity] of Object.entries(group)) {
      entities.push({ id: `${name}.${id}`, covered: !!entity.guardrails?.length || bindings.has(id) });
    }
  }
  return Coverage.score({
    artifacts: Object.entries(dsl.artifacts).map(([id, a]) => ({ id, covered: a.required_validations.length > 0 })),
    tasks: Object.entries(dsl.tasks).map(([id, t]) => ({ id, covered: t.validations.length > 0 })),
    guardrails: Object.keys(dsl.guardrails).map(id => ({ id, covered: policies.has(id) })),
    validations: Object.entries(dsl.validations).filter(([, v]) => v.blocking).map(([id]) => ({ id, covered: referenced.has(id) })),
    sections: sectionFacts(dsl), scope, entities,
  });
}
