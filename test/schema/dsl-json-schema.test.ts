import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateSchema } from "ssot-contracts/render";
import { parse as parseYaml } from "yaml";
import { describe, expect, it } from "vitest";

/**
 * schemas/dsl.schema.json is what `ssot-contracts schema --contract foo.log.contracts.agent.dsl` generates from the Contracts of
 * contracts/ (the script `npm run schema:generate`). `--check` writes nothing and fails with `drift` when the file
 * differs from the generated text, so a Contract changed without regenerating the file fails here. The generated
 * Schema is the one an editor or an external tool uses: it accepts the documents of sample/ and rejects a document
 * the Contracts reject.
 */
const ROOT = join(__dirname, "..", "..");
const BIN = join(ROOT, "node_modules", "ssot-contracts", "dist", "bin.js");
const SCHEMA_FILE = join(ROOT, "schemas", "dsl.schema.json");

function schemaCommand(out: string, extra: string[]): { status: number | null; stdout: string } {
  const result = spawnSync(process.execPath, [BIN, "schema", "--contract", "foo.log.contracts.agent.dsl", "--out", out, ...extra], {
    cwd: ROOT,
    encoding: "utf8",
  });
  return { status: result.status, stdout: result.stdout };
}

const generated = JSON.parse(readFileSync(SCHEMA_FILE, "utf8")) as Record<string, unknown>;
/** The violations of `value` with the JSON Schema processor of ssot-contracts (Draft 2020-12). */
const violationsOf = (value: unknown): unknown[] => validateSchema(generated, value);

describe("generated JSON Schema (dsl.schema.json)", () => {
  it("is up to date (`schema:check`) and has the expected top-level structure", () => {
    const result = schemaCommand("schemas/dsl.schema.json", ["--check"]);
    expect(result.stdout).toContain('"status": "unchanged"');
    expect(result.status).toBe(0);

    expect(generated.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
    expect(generated.type).toBe("object");
    expect(generated.required).toEqual(["version", "system"]);
    const props = generated.properties as Record<string, unknown>;
    for (const name of [
      "version",
      "system",
      "agents",
      "tasks",
      "artifacts",
      "tools",
      "validations",
      "handoff_types",
      "workflow",
      "policies",
      "guardrails",
      "guardrail_policies",
      "components",
      "extensions",
      "extensions_strict",
      "team_interface",
      "imports",
    ]) {
      expect(props, name).toHaveProperty(name);
    }
  });

  it("a file that is not the generated text fails `--check` (negative control)", () => {
    const result = schemaCommand("schemas/not-generated.schema.json", ["--check"]);
    expect(result.status).not.toBe(0);
    expect(result.stdout).toContain("drift");
  });

  it("accepts the sample document and a document with components.schemas", () => {
    const sample = parseYaml(readFileSync(join(ROOT, "sample", "agent-contracts.yaml"), "utf8")) as unknown;
    expect(violationsOf(sample)).toEqual([]);

    const withComponents = {
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: ["w"] },
      components: { schemas: { "handoff-common": { type: "object", properties: { from_agent: { type: "string" } } } } },
    };
    expect(violationsOf(withComponents)).toEqual([]);
  });

  it("rejects a document without system and a document with a wrong version (negative control)", () => {
    expect(violationsOf({ version: 1 })).not.toEqual([]);
    const sample = parseYaml(readFileSync(join(ROOT, "sample", "agent-contracts.yaml"), "utf8")) as Record<string, unknown>;
    expect(violationsOf({ ...sample, version: 2 })).not.toEqual([]);
  });
});
