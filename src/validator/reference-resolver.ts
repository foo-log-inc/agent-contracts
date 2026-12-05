import type { Dsl } from "../types.js";
import { resolveAllOf } from "../json-schema/resolve-all-of.js";

export interface ReferenceDiagnostic {
  path: string;
  message: string;
  code: string;
  severity: "error";
}

/**
 * The checks of the values that a reference names, and the handoff-schema integrity, of a parsed DSL. `validate`,
 * `lint` and `check` report these diagnostics; every one is an error. That a reference names an existing entity is
 * the Relations of the Contracts in contracts/ (`validateSchema` returns their diagnostics in `references`).
 */
export function checkReferences(dsl: Dsl): ReferenceDiagnostic[] {
  const diagnostics: ReferenceDiagnostic[] = [];

  function report(path: string, message: string, code: string) {
    diagnostics.push({ path, message, code, severity: "error" });
  }

  for (const [id, art] of Object.entries(dsl.artifacts)) {
    if (art.owner) {
      const ownerAgent = dsl.agents[art.owner];
      if (ownerAgent && ownerAgent.can_read_artifacts.length > 0 && !ownerAgent.can_read_artifacts.includes(id)) {
        report(
          `artifacts.${id}.owner`,
          `Agent "${art.owner}" owns artifact "${id}" but cannot read it (missing from can_read_artifacts)`,
          "artifact-owner-no-read",
        );
      }
    }
    for (const valId of art.required_validations) {
      const validation = dsl.validations[valId];
      if (validation?.executor_type === "tool" && validation.executor) {
        const tool = dsl.tools[validation.executor];
        if (tool && tool.invokable_by.length === 0) {
          report(
            `artifacts.${id}.required_validations`,
            `Validation "${valId}" uses tool "${validation.executor}" which has no agents in invokable_by`,
            "validation-executor-unreachable",
          );
        }
      }
    }
  }

  for (const [id, task] of Object.entries(dsl.tasks)) {
    const targetAgent = dsl.agents[task.target_agent];
    if (targetAgent) {
      if (!targetAgent.can_return_handoffs.includes(task.result_handoff)) {
        report(
          `tasks.${id}.result_handoff`,
          `Task result_handoff "${task.result_handoff}" is not in target agent "${task.target_agent}" can_return_handoffs`,
          "result-handoff-not-returnable",
        );
      }
      if (targetAgent.can_read_artifacts.length > 0) {
        for (let j = 0; j < task.input_artifacts.length; j++) {
          const inputId = task.input_artifacts[j];
          if (!targetAgent.can_read_artifacts.includes(inputId)) {
            report(
              `tasks.${id}.input_artifacts[${j}]`,
              `Input artifact "${inputId}" is not in target agent "${task.target_agent}" can_read_artifacts`,
              "input-artifact-not-readable",
            );
          }
        }
      }
    }
  }

  for (const [id, agent] of Object.entries(dsl.agents)) {
    if (agent.mode === "read-only" && agent.can_write_artifacts.length > 0) {
      report(
        `agents.${id}.can_write_artifacts`,
        `Agent "${id}" has mode "read-only" but can_write_artifacts is not empty`,
        "readonly-agent-has-writes",
      );
    }
    if (agent.prerequisites) {
      for (let j = 0; j < agent.prerequisites.length; j++) {
        const pre = agent.prerequisites[j];
        if (agent.can_read_artifacts.length > 0 && !agent.can_read_artifacts.includes(pre.target)) {
          report(
            `agents.${id}.prerequisites[${j}].target`,
            `Prerequisite target "${pre.target}" is not in agent "${id}" can_read_artifacts`,
            "prerequisite-not-readable",
          );
        }
      }
    }
  }

  function isSchemaObject(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  /** `required` vs. `properties` and empty `enum`s of one object schema, then of its nested objects and object `items`. */
  function checkHandoffSchema(schema: Record<string, unknown>, path: string) {
    const effectiveSchema = resolveAllOf(schema);
    const required = effectiveSchema.required;
    const properties = effectiveSchema.properties;
    if (!isSchemaObject(properties)) return;
    if (Array.isArray(required)) {
      for (let j = 0; j < required.length; j++) {
        const key = required[j];
        if (typeof key === "string" && !(key in properties)) {
          report(
            `${path}.required[${j}]`,
            `Handoff schema required field "${key}" is not a key in schema.properties`,
            "schema-required-not-in-properties",
          );
        }
      }
    }
    for (const [propKey, propSchema] of Object.entries(properties)) {
      if (!isSchemaObject(propSchema)) continue;
      const propPath = `${path}.properties.${propKey}`;
      const enumVal = propSchema.enum;
      if (Array.isArray(enumVal) && enumVal.length === 0) {
        report(propPath, `Handoff schema property "${propKey}" has an empty enum`, "schema-empty-enum");
      }
      if (propSchema.type === "object") checkHandoffSchema(propSchema, propPath);
      if (isSchemaObject(propSchema.items) && propSchema.items.type === "object") {
        checkHandoffSchema(propSchema.items, `${propPath}.items`);
      }
    }
  }

  for (const [kind, ht] of Object.entries(dsl.handoff_types)) {
    checkHandoffSchema(ht.schema as Record<string, unknown>, `handoff_types.${kind}.schema`);
  }

  return diagnostics;
}
