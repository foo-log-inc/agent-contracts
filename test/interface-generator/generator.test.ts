import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import { describe, expect, it, vi } from "vitest";
import { generateInterface, defaultInterfaceOutput } from "../../src/interface-generator/index.js";
import { interfaceDiffers } from "../../src/interface-generator/generator.js";
import { runGenerateInterfaceCli } from "../../src/cli/commands/generate-interface.js";
import { type Dsl } from "../../src/types.js";
import { dslOf } from "../support/dsl.js";

function dslWithInterface(overrides: Partial<Record<string, unknown>> = {}): Dsl {
  const base = {
    version: 1,
    system: {
      id: "team-backend",
      name: "Backend Team",
      default_workflow_order: ["impl"],
    },
    agents: { a1: { role_name: "R", purpose: "P" } },
    artifacts: {
      spec: {
        type: "doc",
        owner: "a1",
        producers: ["a1"],
        editors: ["a1"],
        consumers: ["a1"],
        states: ["draft", "approved"],
        description: "Specification artifact",
      },
    },
    handoff_types: {
      in: { version: 1, schema: { type: "object" }, description: "Inbound" },
      out: { version: 1, schema: { type: "object" } },
      unused: { version: 1, schema: { type: "object" } },
    },
    workflow: {
      impl: {
        steps: [{ type: "handoff" as const, handoff_kind: "task-delegation" }],
      },
    },
    team_interface: {
      version: 3,
      description: "Public contract",
      accepts: {
        workflows: {
          implement: {
            internal_workflow: "impl",
            input_handoff: "in",
            output_handoff: "out",
          },
        },
      },
      exposes: { artifacts: ["spec"] },
      constraints: ["must include acceptance_criteria"],
    },
  };
  return dslOf({ ...base, ...overrides } as Record<string, unknown>);
}

describe("generateInterface", () => {
  it("比較では生成日時とキー順を無視し、内容の差を検出する", () => {
    const dsl = dslWithInterface();
    const { content } = generateInterface({ dsl, dryRun: true, format: "yaml" });
    const doc = Object.fromEntries(Object.entries(parseYaml(content)).reverse());
    doc.generated_at = "2000-01-01T00:00:00Z";
    expect(interfaceDiffers(dsl, JSON.stringify(doc))).toBe(false);
    expect(interfaceDiffers(dsl, JSON.stringify({ ...doc, version: 4 }))).toBe(true);
    expect(interfaceDiffers(dsl, "[")).toBe(true);
  });

  it("generates YAML with team_id, team_name, version, and generated_at", () => {
    const dsl = dslWithInterface();
    const { content } = generateInterface({ dsl, dryRun: true, format: "yaml" });
    const doc = parseYaml(content) as Record<string, unknown>;
    expect(doc.team_id).toBe("team-backend");
    expect(doc.team_name).toBe("Backend Team");
    expect(doc.version).toBe(3);
    expect(typeof doc.generated_at).toBe("string");
    expect(doc.generated_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("generates JSON when format is json", () => {
    const dsl = dslWithInterface();
    const { content } = generateInterface({ dsl, dryRun: true, format: "json" });
    const doc = JSON.parse(content) as Record<string, unknown>;
    expect(doc.team_id).toBe("team-backend");
    expect(doc.version).toBe(3);
  });

  it("includes only handoff_types referenced by accepted workflows", () => {
    const dsl = dslWithInterface();
    const { content } = generateInterface({ dsl, dryRun: true, format: "yaml" });
    const doc = parseYaml(content) as Record<string, unknown>;
    const ht = doc.handoff_types as Record<string, unknown>;
    expect(Object.keys(ht).sort()).toEqual(["in", "out"]);
    expect(ht.unused).toBeUndefined();
  });

  it("includes exposed artifacts with type, description, and states", () => {
    const dsl = dslWithInterface();
    const { content } = generateInterface({ dsl, dryRun: true, format: "yaml" });
    const doc = parseYaml(content) as Record<string, unknown>;
    const exposed = (doc.exposes as { artifacts: Record<string, unknown> }).artifacts
      .spec as Record<string, unknown>;
    expect(exposed.type).toBe("doc");
    expect(exposed.description).toBe("Specification artifact");
    expect(exposed.states).toEqual(["draft", "approved"]);
  });

  it("includes constraints from team_interface", () => {
    const dsl = dslWithInterface();
    const { content } = generateInterface({ dsl, dryRun: true, format: "yaml" });
    const doc = parseYaml(content) as Record<string, unknown>;
    expect(doc.constraints).toEqual(["must include acceptance_criteria"]);
  });

  it("throws when DSL has no team_interface", () => {
    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: [] },
    });
    expect(() =>
      generateInterface({ dsl, dryRun: true, format: "yaml" }),
    ).toThrow("DSL has no team_interface section");
  });

  it("omits handoff_types when no workflows are accepted", () => {
    const dsl = dslWithInterface({
      team_interface: { version: 1 },
    });
    const { content } = generateInterface({ dsl, dryRun: true, format: "yaml" });
    const doc = parseYaml(content) as Record<string, unknown>;
    expect(doc.handoff_types).toBeUndefined();
  });

  it("omits exposes when no artifacts are exposed", () => {
    const dsl = dslWithInterface({
      team_interface: {
        version: 1,
        accepts: {
          workflows: {
            w: {
              internal_workflow: "impl",
              input_handoff: "in",
              output_handoff: "out",
            },
          },
        },
      },
    });
    const { content } = generateInterface({ dsl, dryRun: true, format: "yaml" });
    const doc = parseYaml(content) as Record<string, unknown>;
    expect(doc.exposes).toBeUndefined();
    expect(doc.handoff_types).toBeDefined();
  });

  describe("exposes.rules: the index of the rules of the team that the interface exposes", () => {
    const rules = {
      "RULE-B": { name: "Rule B", description: "the text of B", severity: "mandatory", paragraphs: { p: { target: "doc", order: 1, text: "the paragraph of B" } } },
      "a/b~c": { name: "Rule with / and ~", description: "the text of a/b~c", severity: "recommended" },
      "RULE-A": { name: "Rule A", description: "the text of A", severity: "optional" },
    };
    const withRules = (exposes: Record<string, unknown>): Dsl =>
      dslWithInterface({
        rules,
        rule_documents: { doc: { title: "# Doc" } },
        team_interface: { version: 1, exposes },
      });

    it("lists each exposed rule by its ID, in the order of the names, with its name as the summary and the JSON Pointer of its definition", () => {
      const dsl = withRules({ artifacts: ["spec"], rules: ["a/b~c", "RULE-B", "RULE-A"] });
      const yaml = parseYaml(generateInterface({ dsl, dryRun: true, format: "yaml" }).content) as Record<string, unknown>;
      const expected = {
        "RULE-A": { summary: "Rule A", pointer: "/rules/RULE-A" },
        "RULE-B": { summary: "Rule B", pointer: "/rules/RULE-B" },
        "a/b~c": { summary: "Rule with / and ~", pointer: "/rules/a~1b~0c" },
      };
      expect((yaml.exposes as Record<string, unknown>).rules).toEqual(expected);
      expect(Object.keys((yaml.exposes as Record<string, unknown>).artifacts as object)).toEqual(["spec"]);
      // The JSON keeps the order of the members as the generator gives them: the IDs in the order of the names.
      const json = JSON.parse(generateInterface({ dsl, dryRun: true, format: "json" }).content) as { exposes: { rules: Record<string, unknown> } };
      expect(Object.keys(json.exposes.rules)).toEqual(["RULE-A", "RULE-B", "a/b~c"]);
      expect(json.exposes.rules).toEqual(expected);
    });

    it("writes no text of a rule (its description and its paragraphs), and no rule that is not exposed", () => {
      const content = generateInterface({ dsl: withRules({ artifacts: [], rules: ["RULE-B"] }), dryRun: true, format: "yaml" }).content;
      expect(content).not.toContain("the text of");
      expect(content).not.toContain("the paragraph of B");
      expect(content).not.toContain("RULE-A");
      expect((parseYaml(content) as { exposes: unknown }).exposes).toEqual({ rules: { "RULE-B": { summary: "Rule B", pointer: "/rules/RULE-B" } } });
    });

    it("leaves the interface as it was when exposes.rules is absent or empty", () => {
      const without = generateInterface({ dsl: withRules({ artifacts: ["spec"] }), dryRun: true, format: "yaml" }).content;
      const empty = generateInterface({ dsl: withRules({ artifacts: ["spec"], rules: [] }), dryRun: true, format: "yaml" }).content;
      const before = generateInterface({ dsl: dslWithInterface({ team_interface: { version: 1, exposes: { artifacts: ["spec"] } } }), dryRun: true, format: "yaml" }).content;
      const withoutTime = (content: string): string => content.replace(/^generated_at: .*\n/m, "");
      expect(withoutTime(without)).toBe(withoutTime(before));
      expect(withoutTime(empty)).toBe(withoutTime(before));
      expect((parseYaml(without) as { exposes: unknown }).exposes).toEqual({ artifacts: { spec: { type: "doc", description: "Specification artifact", states: ["draft", "approved"] } } });
    });
  });

  it("ends the YAML content with exactly one line break (no empty line at the end)", () => {
    const { content } = generateInterface({ dsl: dslWithInterface(), dryRun: true, format: "yaml" });
    expect(content.endsWith("\n")).toBe(true);
    expect(content.endsWith("\n\n")).toBe(false);
  });

  it("ends the JSON content with exactly one line break", () => {
    const { content } = generateInterface({ dsl: dslWithInterface(), dryRun: true, format: "json" });
    expect(content.endsWith("}\n")).toBe(true);
  });

  it("names the default output file after the format (team-interface.yaml / team-interface.json)", () => {
    const dsl = dslWithInterface();
    expect(generateInterface({ dsl, dryRun: true, format: "yaml" }).outputPath).toBe("team-interface.yaml");
    expect(generateInterface({ dsl, dryRun: true, format: "json" }).outputPath).toBe("team-interface.json");
    expect(defaultInterfaceOutput("json")).toBe("team-interface.json");
  });

  it("generate interface --format json without an output path writes team-interface.json, not .yaml", () => {
    const dir = mkdtempSync(join(tmpdir(), "agent-contracts-interface-"));
    const cwd = vi.spyOn(process, "cwd").mockReturnValue(dir);
    const stdout = vi.spyOn(process.stdout, "write").mockReturnValue(true);
    try {
      runGenerateInterfaceCli({ dsl: dslWithInterface(), dryRun: false, format: "json", quiet: true });
      expect(existsSync(join(dir, "team-interface.json"))).toBe(true);
      expect(existsSync(join(dir, "team-interface.yaml"))).toBe(false);
      expect(JSON.parse(readFileSync(join(dir, "team-interface.json"), "utf8")).team_id).toBe("team-backend");
    } finally {
      cwd.mockRestore();
      stdout.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
