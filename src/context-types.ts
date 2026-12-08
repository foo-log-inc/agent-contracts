import type { ContextType, ScopeNodeType } from "./types.js";

/**
 * The values of two enumerations of the Contracts, for the code that walks them at run time (the generated types are
 * only types). The compiler checks that each list holds every member of its type and nothing else, so a list cannot
 * fall out of step with the Contract (contracts/common.yaml `ContextType`, contracts/extension.contract.yaml `scope`).
 */

export const CONTEXT_TYPES = [
  "agent",
  "task",
  "artifact",
  "tool",
  "validation",
  "handoff_type",
  "workflow",
  "policy",
  "guardrail",
  "guardrail_policy",
  "system",
  "navigation_index",
] as const satisfies readonly ContextType[];

export const ITERABLE_CONTEXT_TYPES = CONTEXT_TYPES.filter(
  (t): t is Exclude<ContextType, "system" | "navigation_index"> => t !== "system" && t !== "navigation_index",
);

export const SCOPE_NODE_TYPES = [
  "root",
  "system",
  "agent",
  "task",
  "execution_step",
  "artifact",
  "tool",
  "tool_command",
  "validation",
  "handoff_type",
  "workflow",
  "workflow_step",
  "policy",
  "guardrail",
  "guardrail_policy",
  "rule",
  "escalation_criterion",
  "prerequisite",
] as const satisfies readonly ScopeNodeType[];

// Every member of the type is in its list.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
export const CONTEXT_TYPES_ARE_ALL_MEMBERS: Same<ContextType, (typeof CONTEXT_TYPES)[number]> = true;
export const SCOPE_NODE_TYPES_ARE_ALL_MEMBERS: Same<ScopeNodeType, (typeof SCOPE_NODE_TYPES)[number]> = true;
