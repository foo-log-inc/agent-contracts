import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

/**
 * Checking a document against the Contracts does not load `typescript`, also when the Contracts have Behaviors (the
 * invariants of the extensions, of the values that references name, of the schemas of the handoffs): the Behaviors are
 * generated at build time (src/generated/behaviors/, npm run behaviors:compile) and src/ssot/ passes them to
 * ssot-contracts. The process runs with a hook (`module.registerHooks`) that makes the resolution of `typescript` fail.
 */
const ROOT = join(__dirname, "..");
const FORBID = "./test/support/forbid-typescript.mjs";

function run(script: string, document: string, preload: string[] = [FORBID]): { status: number | null; stdout: string; stderr: string } {
  const args = [...preload.flatMap((p) => ["--import", p]), "--import", "tsx", script, document];
  return spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8" });
}

describe("checking a document does not load typescript", () => {
  it("validates the sample with the resolution of typescript forbidden", () => {
    const result = run("test/support/check-sample-document.ts", "sample/agent-contracts.yaml");
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(result.stdout).toBe("0 valid\n");
  });

  it("runs the invariants of the structure (stage schema) with the resolution of typescript forbidden, and they report", () => {
    const result = run("test/support/check-document-codes.ts", "test/fixtures/lazy-typescript/schema-stage.yaml");
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      diagnostics: [
        "extension-required-missing",
        "extension-schema-violation",
        "extension-scope-mismatch",
        "tool-contract-mutual-exclusion",
        "undeclared-extension",
      ],
      references: [],
    });
  });

  it("runs the invariants of the references (stage reference) with the resolution of typescript forbidden, and they report", () => {
    const result = run("test/support/check-document-codes.ts", "test/fixtures/lazy-typescript/reference-stage.yaml");
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      diagnostics: [],
      references: [
        "artifact-owner-no-read",
        "input-artifact-not-readable",
        "invalid-handoff-schema",
        "prerequisite-not-readable",
        "readonly-agent-has-writes",
        "result-handoff-not-returnable",
        "schema-empty-enum",
        "schema-required-not-in-properties",
        "validation-executor-unreachable",
      ],
    });
  });

  it("the hook does fail a process that resolves typescript (negative control)", () => {
    const result = spawnSync(process.execPath, ["--import", FORBID, "--input-type=module", "--eval", 'await import("typescript")'], {
      cwd: ROOT,
      encoding: "utf8",
    });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("typescript was loaded");
  });

  it("a process without the compiled Behaviors would load typescript (negative control: the check is not vacuous)", () => {
    const script = [
      'import { validate } from "ssot-contracts";',
      'import { documentSource } from "./src/ssot/source.js";',
      'const source = documentSource("dsl", { version: 1, system: { id: "s", name: "S", default_workflow_order: [] } });',
      "await validate(source);",
    ].join("\n");
    const result = spawnSync(process.execPath, ["--import", FORBID, "--import", "tsx", "--input-type=module", "--eval", script], { cwd: ROOT, encoding: "utf8" });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("typescript was loaded");
  });
});
