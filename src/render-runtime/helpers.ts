import type { Helper } from "ssot-contracts/render";
import type { Dsl } from "../types.js";
import { resolveAllOf } from "../json-schema/resolve-all-of.js";
import { generateSequenceDiagram } from "../renderer/sequence-diagram.js";
import { resolveHandoffPayload, buildHandoffEnvelope } from "../renderer/handoff-payload.js";

/**
 * The helpers a template can call (the Render Runtime registers these and no others).
 * None of them depends on the time, random numbers or the environment.
 */
export const templateHelpers: Record<string, Helper> = {};

function registerHelper(name: string, helper: Helper): void {
  templateHelpers[name] = helper;
}

interface PayloadFieldInfo {
  name: string;
  type: string;
  required: boolean;
  enum?: string;
}

registerHelper(
  "lookupPayloadFields",
  (schema: Record<string, unknown>): PayloadFieldInfo[] => {
    const effective = resolveAllOf(schema ?? {});
    const props = effective["properties"] as
      | Record<string, Record<string, unknown>>
      | undefined;
    if (!props) return [];
    const requiredSet = new Set(
      (effective["required"] as string[] | undefined) ?? [],
    );
    return Object.entries(props).map(([name, sub]) => {
      const enumVals = sub["enum"] as string[] | undefined;
      return {
        name,
        type: (sub["type"] as string) ?? "any",
        required: requiredSet.has(name),
        enum: enumVals ? enumVals.join(" | ") : undefined,
      };
    });
  },
);

registerHelper(
  "handoffPayload",
  (handoffType: Record<string, unknown> | null | undefined) => {
    return resolveHandoffPayload(handoffType ?? undefined);
  },
);

registerHelper(
  "handoffEnvelope",
  (
    handoffType: Record<string, unknown> | null | undefined,
    options?: { hash?: { id?: string } },
  ) => {
    const idOverride =
      typeof options?.hash?.id === "string" ? options.hash.id : undefined;
    return buildHandoffEnvelope(handoffType ?? undefined, idOverride);
  },
);

registerHelper(
  "groupBy",
  (arr: unknown, key: string): Record<string, unknown[]> => {
    if (!Array.isArray(arr)) return {};
    const result: Record<string, unknown[]> = {};
    for (const item of arr) {
      const k = String(
        (item as Record<string, unknown>)?.[key] ?? "undefined",
      );
      (result[k] ??= []).push(item);
    }
    return result;
  },
);

registerHelper(
  "filterByField",
  (arr: unknown, field: string, value: unknown): unknown[] => {
    if (!Array.isArray(arr)) return [];
    return arr.filter(
      (item) => (item as Record<string, unknown>)?.[field] === value,
    );
  },
);

registerHelper(
  "sequenceDiagram",
  function (this: Record<string, unknown>, ...args: unknown[]): string {
    const opts = args[args.length - 1] as { hash?: Record<string, unknown> };
    const positionalArgs = args.slice(0, -1);

    if (typeof positionalArgs[0] === "string" && positionalArgs[1]) {
      const workflowId = positionalArgs[0] as string;
      const dsl = positionalArgs[1] as Dsl;
      if (!dsl.workflow[workflowId]) return "";
      // The diagram reads the tasks that the steps name, by their IDs: those of the document.
      return generateSequenceDiagram(
        { ...dsl.workflow[workflowId], id: workflowId },
        Object.entries(dsl.tasks).map(([id, task]) => ({ ...task, id })),
        dsl,
      );
    }

    const workflow = this["workflow"] as Parameters<typeof generateSequenceDiagram>[0];
    const relatedTasks = this["relatedTasks"] as Parameters<typeof generateSequenceDiagram>[1];
    const dsl = (opts?.hash?.["dsl"] ?? this["dsl"]) as Parameters<typeof generateSequenceDiagram>[2];
    if (!workflow || !dsl) return "";
    return generateSequenceDiagram(workflow, relatedTasks ?? [], dsl);
  },
);

// The tables of the phases of the document: the context of the system holds them (the operation overviewFlowchart of agent.dsl).
registerHelper("overviewFlowchart", (...args: unknown[]) => (args[args.length - 1] as { data: { root: Record<string, unknown> } }).data.root["overviewFlowchart"]);

// The tables of the enforcement of the active guardrail policy: the context of the system of a render with bindings holds them
// (the operation systemContext of agent.team); another context has none, and the helper gives nothing.
registerHelper("guardrailCoverageMatrix", function (this: Record<string, unknown>) { return this["guardrailCoverageMatrix"]; });
registerHelper("taskGuardrailMatrix", function (this: Record<string, unknown>) { return this["taskGuardrailMatrix"]; });
