import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExpandDefaultsBaseline, ExpandDefaultsEntry } from "../scripts/expand-defaults-baseline.js";

/**
 * `resolve --expand-defaults --format json` writes, for every DSL input of the diagnostics baseline, the same text as
 * the code before the zod schemas were replaced by the Contracts (commit b0ef401, extracted with git archive; the
 * defaults were then those of the zod schemas, `resolve --expand-defaults` filled them in). The baseline is recorded by
 * `tsx scripts/expand-defaults-baseline.ts --src <extracted directory> --out <absolute path>` and never rewritten to make
 * the comparison pass.
 */
const ROOT = join(__dirname, "..");
const baseline = JSON.parse(readFileSync(join(ROOT, "test", "fixtures", "expand-defaults", "baseline.json"), "utf8")) as ExpandDefaultsBaseline;

describe("expand-defaults matches the zod defaults", () => {
  let tempDir: string;
  const actual = new Map<string, ExpandDefaultsEntry>();

  beforeAll(() => {
    tempDir = mkdtempSync(join(tmpdir(), "agent-contracts-expand-defaults-"));
    const out = join(tempDir, "actual.json");
    const result = spawnSync(process.execPath, ["--import", "tsx", "scripts/expand-defaults-baseline.ts", "--out", out], {
      cwd: ROOT,
      encoding: "utf8",
    });
    if (result.status !== 0) throw new Error(`expand-defaults-baseline.ts failed (exit ${String(result.status)}):\n${result.stderr}`);
    for (const entry of (JSON.parse(readFileSync(out, "utf8")) as ExpandDefaultsBaseline).entries) actual.set(entry.input, entry);
  }, 120_000);

  afterAll(() => {
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  });

  it("the baseline holds the inputs and some of them are expanded", () => {
    expect(baseline.entries.length).toBeGreaterThan(300);
    expect(baseline.entries.filter((e) => e.exitCode === 0 && e.stdout.includes('"extensions_strict": false')).length).toBeGreaterThan(100);
  });

  it("no input is missing from the actual run and none is added", () => {
    expect([...actual.keys()].sort()).toEqual(baseline.entries.map((e) => e.input).sort());
  });

  it.each(baseline.entries.map((e) => [e.input, e] as const))("%s", (_input, entry) => {
    const now = actual.get(entry.input);
    expect(now, "the input is missing from the actual run").toBeDefined();
    expect(now!.exitCode).toBe(entry.exitCode);
    expect(now!.stdout).toBe(entry.stdout);
  });

  it("a changed default is detected (negative control)", () => {
    const entry = baseline.entries.find((e) => e.stdout.includes('"extensions_strict": false'))!;
    const changed = actual.get(entry.input)!.stdout.replace('"extensions_strict": false', '"extensions_strict": true');
    expect(() => expect(changed).toBe(entry.stdout)).toThrow();
  });
});
