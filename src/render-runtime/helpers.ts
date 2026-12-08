import type { Helper } from "ssot-contracts/render";
import type { Dsl } from "../types.js";
import { generateSequenceDiagram } from "../renderer/sequence-diagram.js";

/**
 * The helpers a template can call that the Render Runtime registers, besides the standard helpers of ssot-contracts and the helpers
 * that the Renderer Contract declares (renderers/template.yaml `helpers`: the operations of the Contracts).
 * None of them depends on the time, random numbers or the environment.
 */
export const templateHelpers: Record<string, Helper> = {};

function registerHelper(name: string, helper: Helper): void {
  templateHelpers[name] = helper;
}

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
