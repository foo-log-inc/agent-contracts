import type { Helper } from "ssot-contracts/render";

/**
 * The helpers a template can call that the Render Runtime registers, besides the standard helpers of ssot-contracts and the helpers
 * that the Renderer Contract declares (renderers/template.yaml `helpers`: the operations of the Contracts).
 * None of them depends on the time, random numbers or the environment.
 */
export const templateHelpers: Record<string, Helper> = {};

function registerHelper(name: string, helper: Helper): void {
  templateHelpers[name] = helper;
}

// The tables of the phases of the document: the context of the system holds them (the operation overviewFlowchart of agent.dsl).
registerHelper("overviewFlowchart", (...args: unknown[]) => (args[args.length - 1] as { data: { root: Record<string, unknown> } }).data.root["overviewFlowchart"]);

// The tables of the enforcement of the active guardrail policy: the context of the system of a render with bindings holds them
// (the operation systemContext of agent.team); another context has none, and the helper gives nothing.
registerHelper("guardrailCoverageMatrix", function (this: Record<string, unknown>) { return this["guardrailCoverageMatrix"]; });
registerHelper("taskGuardrailMatrix", function (this: Record<string, unknown>) { return this["taskGuardrailMatrix"]; });
