import { describe, it, expect } from "vitest";
import { checkDocument, diagnosticPath } from "../src/ssot/index.js";
import { SCOPE_NODE_TYPES } from "../src/context-types.js";
import { validDocument } from "./support/reference-cases.js";

/**
 * The checks of the extensions (the `x-*` members of the elements of a DSL and the declarations in `extensions`):
 * an undeclared extension, an extension outside its scope, a value that breaks the schema of its declaration, and a
 * required extension that an element lacks. The checks are the Relations and the invariants of the Contracts that
 * host the extensions (foo.log.contracts.agent.extension-usage-<node type> for the members, and the entity Contracts for the elements);
 * each of the node types that the scope of a declaration names has them. The document holds an element of every node
 * type, and each case puts the fault on the element of one type.
 */

/** The element of every node type, as a JSON Pointer of the document of `document()`. */
const NODES: Record<(typeof SCOPE_NODE_TYPES)[number], string> = {
  root: "",
  system: "/system",
  agent: "/agents/a1",
  rule: "/agents/a1/rules/0",
  escalation_criterion: "/agents/a1/escalation_criteria/0",
  prerequisite: "/agents/a1/prerequisites/0",
  task: "/tasks/t1",
  execution_step: "/tasks/t1/execution_steps/0",
  artifact: "/artifacts/art1",
  tool: "/tools/tool1",
  tool_command: "/tools/tool1/commands/0",
  validation: "/validations/val1",
  handoff_type: "/handoff_types/h1",
  workflow: "/workflow/w1",
  workflow_step: "/workflow/w1/steps/0",
  policy: "/policies/p1",
  guardrail: "/guardrails/g1",
  guardrail_policy: "/guardrail_policies/p1",
};

type Json = Record<string, unknown>;

/** A document with an element of every node type, that satisfies the Contracts. */
function document(): Json {
  const dsl = validDocument() as Json;
  const agents = dsl["agents"] as Record<string, Json>;
  agents["a1"]["rules"] = [{ id: "r1", description: "d", severity: "mandatory" }];
  agents["a1"]["escalation_criteria"] = [{ condition: "c", action: "stop_and_report" }];
  agents["a1"]["prerequisites"] = [{ action: "read", target: "art1", required: true }];
  (dsl["tasks"] as Record<string, Json>)["t1"]["execution_steps"] = [{ id: "s1", action: "do" }];
  (dsl["tools"] as Record<string, Json>)["tool1"]["commands"] = [{ command: "run", category: "build" }];
  dsl["policies"] = { p1: { when: { artifact_type: "code" } } };
  // One element of each node type: a second tool, validation or step would be a second element of its type.
  delete (dsl["tools"] as Json)["tool2"];
  delete (dsl["validations"] as Json)["val2"];
  (at(dsl, "/workflow/w1") as { steps: Json[] }).steps.splice(1);
  return dsl;
}

function at(dsl: Json, pointer: string): Json {
  let held: unknown = dsl;
  for (const token of pointer === "" ? [] : pointer.slice(1).split("/")) held = (held as Record<string, unknown>)[token];
  return held as Json;
}

const rows = async (dsl: Json): Promise<string[]> => {
  const { diagnostics, references } = await checkDocument("dsl", dsl);
  return [...diagnostics, ...references.validate].map((d) => `${d.code} ${d.path}${d.severity === "warning" ? " (warning)" : ""}`).sort();
};

/** The path of a member of the element at `pointer`, in the notation of the diagnostics. */
const memberPath = (dsl: Json, pointer: string, member: string): string => diagnosticPath(`${pointer}/${member}`, dsl);

describe("extensions: the document of every node type", () => {
  it("has an element of every node type of the scope of an extension, and satisfies the Contracts", async () => {
    expect(Object.keys(NODES).sort()).toEqual([...SCOPE_NODE_TYPES].sort());
    expect(await rows(document())).toEqual([]);
  });

  it.each(Object.entries(NODES))("%s: a member that no declaration names is one undeclared-extension (a warning; an error when extensions_strict)", async (_type, pointer) => {
    const dsl = document();
    dsl["extensions"] = { "x-known": { type: "string" } };
    at(dsl, pointer)["x-nope"] = 1;
    expect(await rows(dsl)).toEqual([`undeclared-extension ${memberPath(dsl, pointer, "x-nope")} (warning)`]);
    dsl["extensions_strict"] = true;
    expect(await rows(dsl)).toEqual([`undeclared-extension ${memberPath(dsl, pointer, "x-nope")}`]);
  });

  it.each(Object.entries(NODES))("%s: an extension whose scope names the type is accepted, and one whose scope names another type is one extension-scope-mismatch", async (type, pointer) => {
    const other = type === "agent" ? "task" : "agent";
    const dsl = document();
    dsl["extensions"] = { "x-here": { type: "string", scope: [type] }, "x-there": { type: "string", scope: [other] }, "x-anywhere": { type: "string" } };
    at(dsl, pointer)["x-here"] = "a";
    at(dsl, pointer)["x-anywhere"] = "b";
    expect(await rows(dsl)).toEqual([]);
    at(dsl, pointer)["x-there"] = "c";
    expect(await rows(dsl)).toEqual([`extension-scope-mismatch ${memberPath(dsl, pointer, "x-there")}`]);
  });

  it.each(Object.entries(NODES))("%s: a value that breaks the schema of its declaration is one extension-schema-violation, and so is a declaration whose schema is not a JSON Schema", async (_type, pointer) => {
    const dsl = document();
    dsl["extensions"] = { "x-count": { type: "number", schema: { type: "number" } } };
    at(dsl, pointer)["x-count"] = "many";
    expect(await rows(dsl)).toEqual([`extension-schema-violation ${memberPath(dsl, pointer, "x-count")}`]);
    (dsl["extensions"] as Record<string, Json>)["x-count"].schema = { type: "not-a-type" };
    expect(await rows(dsl)).toEqual([`extension-schema-violation ${memberPath(dsl, pointer, "x-count")}`]);
  });

  it.each(Object.entries(NODES))("%s: a required extension that the scope applies to is missing from the element, one extension-required-missing at the element", async (type, pointer) => {
    const dsl = document();
    dsl["extensions"] = { "x-need": { type: "string", required: true, scope: [type] } };
    expect(await rows(dsl)).toEqual([`extension-required-missing ${diagnosticPath(pointer, dsl)}`]);
    at(dsl, pointer)["x-need"] = "given";
    expect(await rows(dsl)).toEqual([]);
  });

  it("a required extension without a scope applies to every node type, and one that names another type applies to none of these", async () => {
    const dsl = document();
    dsl["extensions"] = { "x-all": { type: "string", required: true } };
    const found = await rows(dsl);
    expect(found).toHaveLength(SCOPE_NODE_TYPES.length);
    expect(found.every((row) => row.startsWith("extension-required-missing "))).toBe(true);
    dsl["extensions"] = { "x-none": { type: "string", required: true, scope: ["no-such-type"] } };
    expect((await checkDocument("dsl", dsl)).diagnostics.map((d) => d.code)).toEqual(["schema-validation"]);
  });

  it("a rule of a task is not a node of the extensions: its members and the extensions that it lacks are not checked", async () => {
    const dsl = document();
    (dsl["tasks"] as Record<string, Json>)["t1"]["rules"] = [{ id: "r2", description: "d", severity: "optional", "x-loose": 1 }];
    (dsl["tasks"] as Record<string, Json>)["t1"]["escalation_criteria"] = [{ condition: "c", action: "stop_and_report", "x-loose": 1 }];
    dsl["extensions"] = { "x-rule-need": { type: "string", required: true, scope: ["rule", "escalation_criterion"] } };
    (at(dsl, "/agents/a1")["rules"] as Json[])[0]["x-rule-need"] = "a";
    (at(dsl, "/agents/a1")["escalation_criteria"] as Json[])[0]["x-rule-need"] = "a";
    expect(await rows(dsl)).toEqual([]);
  });

  it("the deprecated spellings x-extensions and x-extensions-strict are read as extensions and extensions_strict, with a warning each", async () => {
    const dsl = document();
    dsl["x-extensions"] = { "x-old": { type: "string" } };
    dsl["x-extensions-strict"] = true;
    at(dsl, "/agents/a1")["x-old"] = "a";
    // `x-old` is declared (by x-extensions) and used: the strict mode (x-extensions-strict) reports nothing else.
    expect(await rows(dsl)).toEqual(["deprecated-property x-extensions (warning)", "deprecated-property x-extensions-strict (warning)"]);
  });
});
