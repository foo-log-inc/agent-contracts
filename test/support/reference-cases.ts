import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The cases of the reference checks (test/fixtures/diagnostics/reference-table.json): for each Relation, the code and
 * the position the old check reported, and the edit of a valid document that breaks exactly that reference.
 */

type Edit = { set: string; value: unknown } | { delete: string };

export interface ReferenceCase {
  /** The number of the check in the table of the rules (docs/rules-mapping.md: 13 to 62, and 136 and 137). */
  no: number;
  /** Where the old check looked. */
  was: string;
  contract: string;
  relation: string;
  code: string;
  /** A pointer whose value is replaced by an unknown name. */
  break?: string;
  edit?: Edit[];
  /** The position the old check reported, in the notation of the diagnostics. */
  path: string;
}

export const referenceCases = JSON.parse(
  readFileSync(join(import.meta.dirname, "..", "fixtures", "diagnostics", "reference-table.json"), "utf8"),
) as ReferenceCase[];

export const relationKey = (contract: string, relation: string): string => `${contract}.${relation}`;

/** A valid document in which every reference that the table names resolves. */
export function validDocument(): Record<string, unknown> {
  return {
    version: 1,
    system: { id: "s", name: "S", default_workflow_order: ["w1"] },
    agents: {
      a1: {
        role_name: "A",
        purpose: "p",
        own_artifacts: ["art1"],
        can_read_artifacts: ["art1"],
        can_write_artifacts: ["art1"],
        can_execute_tools: ["tool1"],
        can_perform_validations: ["val1"],
        can_invoke_agents: ["a1"],
        can_return_handoffs: ["h1"],
        guardrails: ["g1"],
      },
    },
    artifacts: {
      art1: {
        type: "code",
        owner: "a1",
        producers: ["a1"],
        editors: ["a1"],
        consumers: ["a1"],
        required_validations: ["val1"],
        guardrails: ["g1"],
      },
    },
    tools: {
      tool1: { invokable_by: ["a1"], artifact_bindings: { slot: "art1" }, guardrails: ["g1"] },
      tool2: { extends: "tool1" },
    },
    validations: {
      val1: { target_artifact: "art1", kind: "schema", blocking: true, executor_type: "tool", executor: "tool1" },
      val2: { target_artifact: "art1", kind: "schema", blocking: true, executor_type: "agent", executor: "a1" },
    },
    tasks: {
      t1: {
        description: "d",
        target_agent: "a1",
        allowed_from_agents: ["a1"],
        workflow: "w1",
        input_artifacts: ["art1"],
        invocation_handoff: "h1",
        result_handoff: "h1",
        validations: ["val1"],
        guardrails: ["g1"],
      },
    },
    handoff_types: { h1: { version: 1, schema: {} } },
    workflow: {
      w1: {
        steps: [
          { type: "delegate", task: "t1", from_agent: "a1" },
          { type: "gate", gate_kind: "h1" },
          { type: "handoff", handoff_kind: "h1", task: "t1", from_agent: "a1" },
          { type: "validation", validation: "val1" },
          { type: "team_task", to_team: "other", workflow: "x", handoff: "h1", expects: "h1" },
        ],
      },
    },
    guardrails: { g1: { description: "d", scope: { agents: ["a1"], tasks: ["t1"], tools: ["tool1"], artifacts: ["art1"], workflows: ["w1"] } } },
    guardrail_policies: { p1: { rules: [{ guardrail: "g1", severity: "info", action: "info" }] } },
    imports: { other: { interface: "./other.yaml" } },
    team_interface: {
      version: 1,
      accepts: {
        workflows: {
          w1: { input_handoff: "h1", output_handoff: "h1" },
          w2: { internal_workflow: "w1", input_handoff: "h1", output_handoff: "h1" },
        },
      },
      exposes: { artifacts: ["art1"], rules: ["r1"] },
    },
    rule_documents: { d1: { title: "# T" } },
    rules: { r1: { name: "R", description: "d", severity: "mandatory", paragraphs: { p1: { target: "d1", order: 1, text: "t" } } } },
  };
}

const tokensOf = (pointer: string): string[] => pointer.slice(1).split("/");

function setAt(document: unknown, pointer: string, value: unknown): void {
  const tokens = tokensOf(pointer);
  const last = tokens.pop()!;
  let held = document as Record<string, unknown>;
  for (const token of tokens) held = held[token] as Record<string, unknown>;
  held[last] = value;
}

/** The valid document with the one reference of `row` broken. */
export function documentFor(row: ReferenceCase): Record<string, unknown> {
  const document = validDocument();
  if (row.break !== undefined) setAt(document, row.break, "ghost");
  for (const edit of row.edit ?? []) {
    if ("set" in edit) setAt(document, edit.set, edit.value);
    else delete document[tokensOf(edit.delete)[0]];
  }
  return document;
}
