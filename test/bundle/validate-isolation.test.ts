import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

/**
 * The single-file bundle validates and lints a DSL in a directory that has no node_modules, and its invariants (the Behaviors of
 * the Contracts, generated at build time into src/generated/behaviors/ and bundled) run without `typescript`: the
 * process runs with a hook (test/support/forbid-typescript.mjs) that makes the resolution of `typescript` fail.
 */
const ROOT = join(__dirname, "..", "..");
const FORBID = join(ROOT, "test", "support", "forbid-typescript.mjs");

describe("bundle validate without node_modules", () => {
  let dir: string;

  beforeAll(() => {
    execSync("node esbuild.bundle.mjs", { cwd: ROOT, stdio: "pipe" });
    dir = mkdtempSync(join(tmpdir(), "agent-contracts-validate-"));
    cpSync(join(ROOT, "dist", "agent-contracts.bundle.mjs"), join(dir, "agent-contracts.bundle.mjs"));
    cpSync(join(ROOT, "sample", "agent-contracts.yaml"), join(dir, "sample.yaml"));
    for (const name of ["schema-stage", "reference-stage"]) {
      cpSync(join(ROOT, "test", "fixtures", "lazy-typescript", `${name}.yaml`), join(dir, `${name}.yaml`));
    }
  }, 60_000);

  afterAll(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  const run = (command: "validate" | "lint", file: string): { status: number | null; stdout: string; stderr: string } =>
    spawnSync(process.execPath, ["--import", FORBID, "agent-contracts.bundle.mjs", command, file], { cwd: dir, encoding: "utf8" });
  const validate = (file: string): ReturnType<typeof run> => run("validate", file);

  it("has no node_modules next to it", () => {
    expect(existsSync(join(dir, "node_modules"))).toBe(false);
  });

  it.each([
    ["extends", "extends: ./broken.yaml\n"],
    ["$ref", "agents: { $ref: ./broken.yaml }\n"],
    ["registry", "artifacts: { item: { type: text } }\n"],
  ])("%s の参照先の YAML が壊れているときに 0.37.3 の診断と終了値を保つ", (kind, dsl) => {
    const registry = kind === "registry";
    writeFileSync(join(dir, "broken.yaml"), "bad: [\n");
    writeFileSync(join(dir, "dsl.yaml"), dsl);
    writeFileSync(join(dir, "config.yaml"), "dsl: ./dsl.yaml\n" +
      (registry ? "artifact_binding:\n  source: ./broken.yaml\n" : ""));
    const result = spawnSync(process.execPath, [
      "--import", FORBID, "agent-contracts.bundle.mjs", registry ? "navigation-index" : "resolve", "-c", "config.yaml",
    ], { cwd: dir, encoding: "utf8" });
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toBe(
      "Error: yaml-error: Flow sequence in block collection must be sufficiently indented and end with a ] at line 2, column 1:\n",
    );
  });

  it("validates the sample", () => {
    const result = validate("sample.yaml");
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Validation passed.");
  });

  it("共通 bin の初回と次回の出力・診断・終了値が単独の ESM と一致する", () => {
    const bin = join(dir, "agent-contracts.mjs");
    cpSync(join(ROOT, "dist", "agent-contracts.mjs"), bin);
    for (const file of ["sample.yaml", "reference-stage.yaml"]) {
      const { status, stdout, stderr } = validate(file);
      const result = spawnSync(process.execPath, ["--import", FORBID, bin, "validate", file], {
        cwd: dir, encoding: "utf8", env: { ...process.env, XDG_CACHE_HOME: join(dir, "cache") },
      });
      expect(result).toMatchObject({ status, stdout, stderr });
    }
  });

  it("reports the faults of the structure that the invariants find (stage schema)", () => {
    const result = validate("schema-stage.yaml");
    expect(result.status).toBe(1);
    for (const code of ["tool-contract-mutual-exclusion", "extension-scope-mismatch", "extension-schema-violation", "extension-required-missing", "undeclared-extension"]) {
      expect(result.stderr, code).toContain(code);
    }
  });

  it("reports the faults of the references that the invariants find (stage reference)", () => {
    const result = validate("reference-stage.yaml");
    expect(result.status).toBe(1);
    for (const code of ["readonly-agent-has-writes", "artifact-owner-no-read", "prerequisite-not-readable", "result-handoff-not-returnable", "input-artifact-not-readable", "validation-executor-unreachable", "invalid-handoff-schema"]) {
      expect(result.stderr, code).toContain(code);
    }
  });

  it("lints the sample", () => {
    const result = run("lint", "sample.yaml");
    expect(result.status).toBe(0);
    expect(result.stderr).not.toContain("Error:");
    expect(result.stderr).toContain("[entity-no-guardrails]");
  });

  it("reports the lint rules that the invariants and Relations find (stage lint)", () => {
    const result = run("lint", "reference-stage.yaml");
    expect(result.status).toBe(1);
    for (const ruleId of ["task-agent-binding", "tool-execution", "validation-coverage", "deprecated-ownership-fields", "artifact-editors-not-empty", "artifact-ownership-consistency", "task-output-validation-completeness"]) {
      expect(result.stderr, ruleId).toContain(`[${ruleId}]`);
    }
  });
});
