import { describe, it, expect } from "vitest";
import { parse } from "yaml";
import { contractTexts } from "./support/contract-texts.js";
import { applyDefaults, checkDocument } from "../src/ssot/index.js";
import { templateRenderer } from "../src/render-runtime/index.js";
import type { Dsl } from "../src/types.js";
import { contextOf, dslOf } from "./support/dsl.js";

const CONTRACTS = contractTexts();

/**
 * The rules of the team (the top-level `rules` of a DSL, foo.log.contracts.agent.team-rule) and the documents their paragraphs are written
 * into (`rule_documents`, foo.log.contracts.agent.rule-document): what a DSL may write in them, the references of a paragraph, the
 * extensions of a rule of the team, the defaults, the one definition of the members of a rule, and the helper
 * ruleDocuments (the operation ruleDocuments of foo.log.contracts.agent.dsl), which lists the paragraphs of each document.
 */

type Json = Record<string, unknown>;

/** A DSL with two documents and three rules of the team, that satisfies the Contracts. */
function document(): Json {
  return {
    version: 1,
    system: { id: "team-a", name: "Team A", default_workflow_order: [] },
    rule_documents: {
      "claude-md": { title: "# Rules\n" },
      "agents-md": { title: "# Agents" },
    },
    rules: {
      "R-1": {
        name: "Rule one",
        description: "d1",
        severity: "mandatory",
        paragraphs: {
          // The same order as R-2.a, and written before it: the document order keeps z first, though "a" < "z".
          z: { target: "claude-md", order: 2, text: "  - indented one\n    - indented two" },
        },
      },
      "R-2": {
        name: "Rule two",
        description: "d2",
        severity: "recommended",
        // Written in the order b, a: the order 10 comes after the order 2 as numbers (as strings, "10" < "2").
        paragraphs: {
          b: { target: "claude-md", order: 10, text: "- ten" },
          a: { target: "claude-md", order: 2, text: "- two" },
          c: { target: "agents-md", order: 1, text: "- agents" },
        },
      },
      "R-3": { name: "Rule three", description: "d3", severity: "optional" },
    },
  };
}

const at = (dsl: Json, ...path: string[]): Json => path.reduce<Json>((held, key) => held[key] as Json, dsl);

const rows = async (dsl: Json): Promise<string[]> => {
  const { diagnostics, references } = await checkDocument("dsl", dsl);
  return [...diagnostics, ...references.validate].map((d) => `${d.code} ${d.path}${d.severity === "warning" ? " (warning)" : ""}`).sort();
};

describe("team rules: the rules and rule_documents of a DSL", () => {
  it("a DSL with rules and rule_documents has no fault", async () => {
    expect(await rows(document())).toEqual([]);
  });

  for (const member of ["name", "description", "severity"]) {
    it(`a rule of the team without ${member} breaks the Schema`, async () => {
      const dsl = document();
      delete at(dsl, "rules", "R-3")[member];
      const { diagnostics, value } = await checkDocument("dsl", dsl);
      expect(diagnostics.map((d) => `${d.code} ${d.path}`)).toEqual(["schema-validation rules.R-3"]);
      expect(value).toBeUndefined();
    });
  }

  it("a rule of the team does not need an id (its key is its ID)", async () => {
    const dsl = document();
    at(dsl, "rules", "R-3")["id"] = "R-3";
    expect(await rows(dsl)).toEqual([]);
  });

  it("a member that a rule of the team does not declare is unknown-property", async () => {
    const dsl = document();
    at(dsl, "rules", "R-3")["owner"] = "x";
    expect(await rows(dsl)).toEqual(["unknown-property rules.R-3.owner"]);
  });

  it("a document of rule_documents without title breaks the Schema", async () => {
    const dsl = document();
    delete at(dsl, "rule_documents", "agents-md")["title"];
    expect(await rows(dsl)).toEqual(["schema-validation rule_documents.agents-md"]);
  });

  it("a paragraph without its target, order or text breaks the Schema, and its order is a number", async () => {
    for (const member of ["target", "order", "text"]) {
      const dsl = document();
      delete at(dsl, "rules", "R-2", "paragraphs", "b")[member];
      expect(await rows(dsl), member).toEqual(["schema-validation rules.R-2.paragraphs.b"]);
    }
    const dsl = document();
    at(dsl, "rules", "R-2", "paragraphs", "b")["order"] = "10";
    expect(await rows(dsl)).toEqual(["schema-validation rules.R-2.paragraphs.b.order"]);
  });

  it("the target of a paragraph that rule_documents does not hold is reference-not-found (validate and lint)", async () => {
    const dsl = document();
    at(dsl, "rules", "R-2", "paragraphs", "b")["target"] = "readme-md";
    const checked = await checkDocument("dsl", dsl);
    expect(checked.diagnostics).toEqual([]);
    for (const command of ["validate", "lint"] as const) {
      expect(checked.references[command].map((d) => ({ code: d.code, path: d.path, message: d.message, severity: d.severity }))).toEqual([
        { code: "reference-not-found", path: "rules.R-2.paragraphs.b.target", message: 'Reference "readme-md" not found in rule_documents', severity: "error" },
      ]);
    }
  });

  it("a rule of an agent or of a task with paragraphs is unknown-property", async () => {
    const dsl = document();
    const rule = { id: "r1", description: "d", severity: "mandatory", paragraphs: { p: { target: "claude-md", order: 1, text: "t" } } };
    dsl["agents"] = { a1: { role_name: "A", purpose: "p", rules: [rule] } };
    dsl["tasks"] = {
      t1: { description: "d", target_agent: "a1", workflow: "w", input_artifacts: [], invocation_handoff: "h", result_handoff: "h", rules: [structuredClone(rule)] },
    };
    expect((await checkDocument("dsl", dsl)).diagnostics.map((d) => `${d.code} ${d.path}`).sort()).toEqual([
      "unknown-property agents.a1.rules[0].paragraphs",
      "unknown-property tasks.t1.rules[0].paragraphs",
    ]);
  });

  it("with extensions_strict, an undeclared x- member of a rule of the team is undeclared-extension; a declared one with the scope rule is not", async () => {
    const dsl = document();
    at(dsl, "rules", "R-3")["x-owner"] = "ops";
    expect(await rows(dsl)).toEqual([]);
    dsl["extensions_strict"] = true;
    expect(await rows(dsl)).toEqual(["undeclared-extension rules.R-3.x-owner"]);
    dsl["extensions"] = { "x-owner": { type: "string", scope: ["rule"] } };
    expect(await rows(dsl)).toEqual([]);
    dsl["extensions"] = { "x-owner": { type: "string", scope: ["agent"] } };
    expect(await rows(dsl)).toEqual(["extension-scope-mismatch rules.R-3.x-owner"]);
  });

  it("rules and rule_documents have no default: a DSL without them is read without them", () => {
    const value = applyDefaults("dsl", { version: 1, system: { id: "s", name: "S", default_workflow_order: [] } }) as Json;
    expect(value).not.toHaveProperty("rules");
    expect(value).not.toHaveProperty("rule_documents");
    expect(value).toHaveProperty("agents", {});
  });
});

describe("team rules: the members of a rule have one definition", () => {
  const contract = (file: string): Json => parse(CONTRACTS[`contracts/${file}`]!) as Json;

  it("common.yaml defines the members of a rule once (RuleFields), and no other definition declares them", () => {
    const defs = (parse(CONTRACTS["contracts/common.yaml"]!) as { $defs: Record<string, Json> }).$defs;
    expect(Object.keys(at(defs, "RuleFields", "properties"))).toEqual(["id", "name", "description", "severity", "detection_method", "escalation", "ref", "applies_to"]);
    expect(at(defs, "RuleFields")).not.toHaveProperty("required");
    const declaring = Object.entries(CONTRACTS).filter(([, text]) => /^\s+detection_method:/m.test(text)).map(([path]) => path);
    expect(declaring).toEqual(["contracts/common.yaml"]);
  });

  it("foo.log.contracts.agent.rule and foo.log.contracts.agent.team-rule extend foo.log.contracts.agent.rule-fields and add only what they require (and paragraphs, for a rule of the team)", () => {
    expect(contract("rule-fields.contract.yaml")["schema"]).toEqual({ $ref: "common.yaml#/$defs/RuleFields" });
    const rule = contract("rule.contract.yaml");
    expect(rule["extends"]).toBe("foo.log.contracts.agent.rule-fields@1.0.0");
    expect(rule["schema"]).toEqual({ required: ["id", "description", "severity"] });
    const teamRule = contract("team-rule.contract.yaml");
    expect(teamRule["extends"]).toBe("foo.log.contracts.agent.rule-fields@1.0.0");
    expect(Object.keys(teamRule["schema"] as Json).sort()).toEqual(["properties", "required"]);
    expect(at(teamRule, "schema", "required")).toEqual(["name", "description", "severity"]);
    expect(Object.keys(at(teamRule, "schema", "properties"))).toEqual(["paragraphs"]);
  });
});

describe("team rules: the helper ruleDocuments (the operation ruleDocuments of foo.log.contracts.agent.dsl)", () => {
  it("lists each document with its paragraphs in the ascending order of order as numbers, the same order in the order of the document, the texts joined by one line break", async () => {
    const dsl = dslOf(document());
    const render = await templateRenderer(dsl);
    const system = await contextOf(dsl, "system", "system");
    expect(JSON.parse(render("{{{json (ruleDocuments dsl)}}}", system))).toEqual([
      {
        target: "claude-md",
        title: "# Rules\n",
        text: "  - indented one\n    - indented two\n- two\n- ten",
        paragraphs: [
          { rule: "R-1", id: "z", order: 2, text: "  - indented one\n    - indented two" },
          { rule: "R-2", id: "a", order: 2, text: "- two" },
          { rule: "R-2", id: "b", order: 10, text: "- ten" },
        ],
      },
      { target: "agents-md", title: "# Agents", text: "- agents", paragraphs: [{ rule: "R-2", id: "c", order: 1, text: "- agents" }] },
    ]);
  });

  it("a template selects one document by its ID and writes its title and its text", async () => {
    const dsl = dslOf(document());
    const render = await templateRenderer(dsl);
    const system = await contextOf(dsl, "system", "system");
    const template = '{{#each (filterByField (ruleDocuments dsl) "target" "claude-md")}}{{{title}}}{{{text}}}{{/each}}';
    expect(render(template, system)).toBe("# Rules\n  - indented one\n    - indented two\n- two\n- ten");
    expect(render("{{#each (ruleDocuments)}}[{{target}}]{{/each}}", system)).toBe("[claude-md][agents-md]");
  });

  it("a document without paragraphs has an empty text, and a DSL without rule_documents has no document", async () => {
    const withEmpty = document();
    at(withEmpty, "rule_documents")["empty-md"] = { title: "# Empty" };
    const dsl = dslOf(withEmpty);
    const render = await templateRenderer(dsl);
    const system = await contextOf(dsl, "system", "system");
    expect(render('{{#each (filterByField (ruleDocuments dsl) "target" "empty-md")}}[{{title}}|{{text}}|{{size paragraphs}}]{{/each}}', system)).toBe("[# Empty||0]");
    const bare: Dsl = dslOf({ version: 1, system: { id: "s", name: "S", default_workflow_order: [] } });
    expect((await templateRenderer(bare))("{{size (ruleDocuments dsl)}}", await contextOf(bare, "system", "system"))).toBe("0");
  });
});
