import { describe, it, expect } from "vitest";
import { applyDefaults, checkDocument, diagnosticPath } from "../src/ssot/index.js";

/**
 * The route to ssot-contracts (src/ssot/): the diagnostics a Contract declares (`x-ssot-violation`), the paths in the
 * notation of the diagnostics, and the document read back with the defaults of the Schemas, in the order of the
 * Schemas.
 */
function document(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: 1,
    system: { id: "s", name: "S", default_workflow_order: ["w"] },
    agents: { a: { role_name: "A", purpose: "p" } },
    workflow: { w: { steps: [{ type: "delegate", task: "t", from_agent: "a" }] } },
    ...overrides,
  };
}

const rowsOf = async (doc: unknown): Promise<string[]> =>
  (await checkDocument("dsl", doc)).diagnostics.map((d) => `${d.code} ${d.path}${d.severity ? ` (${d.severity})` : ""}`).sort();

describe("src/ssot: the diagnostics the Contracts declare", () => {
  it("a document that satisfies the Contracts has no diagnostic and a value", async () => {
    const checked = await checkDocument("dsl", document());
    expect(checked.diagnostics).toEqual([]);
    expect(checked.value).toBeDefined();
  });

  it("an unknown member is one unknown-property at the member, and the document stays readable", async () => {
    const doc = document({ agents: { a: { role_name: "A", purpose: "p", surprise: 1 } } });
    expect(await rowsOf(doc)).toEqual(["unknown-property agents.a.surprise"]);
    expect((await checkDocument("dsl", doc)).value).toBeDefined();
  });

  it("an x- member is accepted", async () => {
    expect(await rowsOf(document({ agents: { a: { role_name: "A", purpose: "p", "x-note": 1 } } }))).toEqual([]);
  });

  it("an extension whose key does not start with x- is one x-extension-key-prefix at the key", async () => {
    expect(await rowsOf(document({ extensions: { flags: { type: "string" } } }))).toEqual(["x-extension-key-prefix extensions.flags"]);
  });

  it("a decision step without routing_key and on is one decision-missing-routing-key at the step", async () => {
    const doc = document({ workflow: { w: { steps: [{ type: "decision", branches: {} }] } } });
    expect(await rowsOf(doc)).toEqual(["decision-missing-routing-key workflow.w.steps[0]"]);
    const routed = document({ workflow: { w: { steps: [{ type: "decision", branches: {}, on: "k" }] } } });
    expect(await rowsOf(routed)).toEqual([]);
  });

  it("only the shape of the type of a step is checked: an unknown member of a delegate step is one row", async () => {
    const doc = document({ workflow: { w: { steps: [{ type: "delegate", task: "t", from_agent: "a", gate_kind: "g" }] } } });
    expect(await rowsOf(doc)).toEqual(["unknown-property workflow.w.steps[0].gate_kind"]);
  });

  it("a step of an unknown type is one schema-validation at its type, and the value is withheld", async () => {
    const doc = document({ workflow: { w: { steps: [{ type: "bogus" }] } } });
    expect(await rowsOf(doc)).toEqual(["schema-validation workflow.w.steps[0].type"]);
    expect((await checkDocument("dsl", doc)).value).toBeUndefined();
  });

  it("a missing required member is a schema-validation at the element, with no row for an identity", async () => {
    const doc = document({ system: { name: "S", default_workflow_order: [] } });
    expect(await rowsOf(doc)).toEqual(["schema-validation system"]);
  });

  it("the configuration and a binding are checked by their Contracts", async () => {
    const config = await checkDocument("config", { dsl: "d.yaml" });
    expect(config.diagnostics).toEqual([]);
    expect(config.value).toMatchObject({ dsl: "d.yaml", renders: [], bindings: [] });
    const both = await checkDocument("config", { dsl: "d.yaml", teams: {} });
    expect(both.diagnostics.length).toBeGreaterThan(0);
    expect(both.value).toBeUndefined();
    expect((await checkDocument("binding", { software: "x", version: 1 })).diagnostics).toEqual([]);
    expect((await checkDocument("binding", { version: 1 })).value).toBeUndefined();
  });
});

describe("src/ssot: the path of a diagnostic", () => {
  const doc = { workflow: { w: { steps: [{ task: "t" }] } }, "a.b": [[1]] };

  it("writes an index of an array as [n] and a member as .name", () => {
    expect(diagnosticPath("/workflow/w/steps/0/task", doc)).toBe("workflow.w.steps[0].task");
    expect(diagnosticPath("/workflow/w/steps/0", doc)).toBe("workflow.w.steps[0]");
    expect(diagnosticPath("/a.b/0/0", doc)).toBe("a.b[0][0]");
  });

  it("is empty for the document, and takes a member as a member where the value is missing", () => {
    expect(diagnosticPath("", doc)).toBe("");
    expect(diagnosticPath("/workflow/nobody/0", doc)).toBe("workflow.nobody.0");
  });

  it("decodes ~1 and ~0", () => {
    expect(diagnosticPath("/a~1b/c~0d", { "a/b": { "c~d": 1 } })).toBe("a/b.c~d");
  });
});

describe("src/ssot: the value with the defaults, in the order of the Schemas", () => {
  it("applies the defaults and puts the members in the order of the Schema, the others after in the written order", () => {
    const value = applyDefaults("dsl", {
      "x-first": 1,
      system: { name: "S", id: "s", default_workflow_order: [] },
      version: 1,
      agents: { a: { "x-note": 1, purpose: "p", role_name: "A" } },
    }) as Record<string, Record<string, unknown>>;
    expect(Object.keys(value).slice(0, 4)).toEqual(["version", "system", "agents", "tasks"]);
    expect(Object.keys(value).at(-1)).toBe("x-first");
    expect(Object.keys(value["system"])).toEqual(["id", "name", "default_workflow_order", "states"]);
    expect(Object.keys((value["agents"] as Record<string, Record<string, unknown>>)["a"])).toEqual([
      "role_name",
      "purpose",
      "own_artifacts",
      "can_read_artifacts",
      "can_write_artifacts",
      "can_execute_tools",
      "can_perform_validations",
      "can_invoke_agents",
      "can_return_handoffs",
      "x-note",
    ]);
  });

  it("orders the members of a step by the shape of its type", () => {
    const value = applyDefaults("dsl", {
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: [] },
      workflow: { w: { steps: [{ from_agent: "a", task: "t", type: "delegate", description: "d" }] } },
    }) as { workflow: { w: { steps: Record<string, unknown>[] } } };
    expect(Object.keys(value.workflow.w.steps[0])).toEqual(["type", "description", "task", "from_agent"]);
  });

  it("does not change the document it is given", () => {
    const given = { version: 1, system: { id: "s", name: "S", default_workflow_order: [] } };
    applyDefaults("dsl", given);
    expect(given).toEqual({ version: 1, system: { id: "s", name: "S", default_workflow_order: [] } });
  });
});

describe("src/ssot: the unresolved references the Relations of the Contracts report", () => {
  /** The references both commands report, as `<code> <path>`. */
  const referencesOf = async (doc: unknown): Promise<string[]> => {
    const { references } = await checkDocument("dsl", doc);
    expect(references.lint).toEqual(references.validate);
    return references.validate.map((d) => `${d.code} ${d.path}`).sort();
  };

  it("a step that names a task that the document lacks is reported, and a document whose references all resolve has none", async () => {
    expect(await referencesOf(document())).toEqual(["reference-not-found workflow.w.steps[0].task"]);
    const resolved = document({
      agents: { a: { role_name: "A", purpose: "p", can_return_handoffs: ["h"] } },
      tasks: {
        t: {
          description: "d",
          target_agent: "a",
          workflow: "w",
          input_artifacts: [],
          invocation_handoff: "h",
          result_handoff: "h",
        },
      },
      handoff_types: { h: { version: 1, schema: {} } },
    });
    expect(await referencesOf(resolved)).toEqual([]);
  });

  it("an unresolved reference in an array is reported at the array (no index), one in a member at the member", async () => {
    const doc = document({
      agents: { a: { role_name: "A", purpose: "p", can_invoke_agents: ["a", "ghost"] } },
      artifacts: { art: { type: "code", owner: "nobody" } },
    });
    expect(await referencesOf(doc)).toEqual([
      "reference-not-found artifacts.art.owner",
      "reference-not-found workflow.w.steps[0].task",
      "reference-not-found agents.a.can_invoke_agents",
    ].sort());
  });

  it("a reference in a map of references is reported at the map, one in an array of objects at its index", async () => {
    const doc = document({
      tools: { t: { artifact_bindings: { slot: "ghost" } } },
      guardrails: { g: { description: "d", scope: {} } },
      guardrail_policies: { p: { rules: [{ guardrail: "g", severity: "info", action: "info" }, { guardrail: "ghost", severity: "info", action: "info" }] } },
      team_interface: { version: 1, accepts: { workflows: {} }, exposes: { artifacts: ["ghost"] } },
    });
    const rows = await referencesOf(doc);
    expect(rows).toContain("reference-not-found tools.t.artifact_bindings");
    expect(rows).toContain("guardrail-policy-ref-not-found guardrail_policies.p.rules[1].guardrail");
    expect(rows).toContain("team-interface-artifact-not-found team_interface.exposes.artifacts[0]");
  });

  it("the key of a workflow that team_interface accepts is reported at its internal_workflow", async () => {
    const doc = document({
      handoff_types: { h: { version: 1, schema: {} } },
      team_interface: {
        version: 1,
        accepts: { workflows: { ghost: { input_handoff: "h", output_handoff: "h" }, w: { internal_workflow: "gone", input_handoff: "h", output_handoff: "h" } } },
      },
    });
    const rows = await referencesOf(doc);
    expect(rows).toContain("team-interface-workflow-not-found team_interface.accepts.workflows.ghost.internal_workflow");
    expect(rows).toContain("team-interface-workflow-not-found team_interface.accepts.workflows.w.internal_workflow");
  });

  it("the code of a team_task step depends on whether the document has imports", async () => {
    const step = { type: "team_task", to_team: "t2", workflow: "x", handoff: "h", expects: "h" };
    const withoutImports = document({ handoff_types: { h: { version: 1, schema: {} } }, workflow: { w: { steps: [step] } } });
    expect(await referencesOf(withoutImports)).toEqual(["team-task-missing-imports workflow.w.steps[0].to_team"]);
    const withImports = { ...withoutImports, imports: { other: { interface: "./o.yaml" } } };
    expect(await referencesOf(withImports)).toEqual(["team-import-not-found workflow.w.steps[0].to_team"]);
  });

  it("a name that the order of the workflows lists twice is not a diagnostic", async () => {
    const doc = document({ system: { id: "s", name: "S", default_workflow_order: ["w", "w"] } });
    const checked = await checkDocument("dsl", doc);
    expect(checked.diagnostics).toEqual([]);
    expect(checked.value).toBeDefined();
  });

  it("a document with a structural fault reports no reference", async () => {
    const doc = document({ agents: { a: { role_name: "A", purpose: "p", can_invoke_agents: ["ghost"], surprise: 1 } } });
    const checked = await checkDocument("dsl", doc);
    expect(checked.diagnostics.map((d) => d.code)).toEqual(["unknown-property"]);
    expect(checked.references).toEqual({ validate: [], lint: [] });
  });
});

describe("src/ssot: an element that a binding with `members` cannot take", () => {
  // The bindings of the artifacts, the tools, the declarations of the extensions and the prerequisites add a member
  // that holds the name of the element (`x-ssot-id`, `x-ssot-agent`), which the invariants read. ssot-contracts stops
  // with a member-conflict when the element is not an object, or already has the member.

  it("an element that is not an object is one schema-validation at the element, and the other faults of the document are still reported", async () => {
    const doc = document({
      agents: { a: { role_name: "A", purpose: "p", surprise: 1, prerequisites: ["read art"] } },
      artifacts: { empty: null, text: "spec" },
      tools: { broken: 5 },
      extensions: { "x-null": null, "x-text": "string" },
    });
    expect(await rowsOf(doc)).toEqual([
      "schema-validation agents.a.prerequisites[0]",
      "schema-validation artifacts.empty",
      "schema-validation artifacts.text",
      "schema-validation extensions.x-null",
      "schema-validation extensions.x-text",
      "schema-validation tools.broken",
      "unknown-property agents.a.surprise",
    ]);
    expect((await checkDocument("dsl", doc)).value).toBeUndefined();
  });

  it("an element that has the member of its name already is one schema-validation at the element", async () => {
    const doc = document({ artifacts: { a: { type: "code", "x-ssot-id": "mine" } } });
    const checked = await checkDocument("dsl", doc);
    expect(checked.diagnostics.map((d) => `${d.code} ${d.path}`)).toEqual(["schema-validation artifacts.a"]);
    expect(checked.value).toBeUndefined();
  });

  it("the document the caller gave is not changed", async () => {
    const doc = document({ artifacts: { empty: null } });
    const before = JSON.stringify(doc);
    await checkDocument("dsl", doc);
    expect(JSON.stringify(doc)).toBe(before);
  });
});
