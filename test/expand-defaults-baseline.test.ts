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

/**
 * The inputs whose DSL has no version 1. The loader before stopped at the version with exit code 1. The version is a
 * member of the Schema of foo.log.contracts.agent.dsl (docs/composition.md of ssot-contracts: not a check of the composition), which
 * `validate` checks: `resolve` composes the file and writes it, and --expand-defaults leaves a DSL that breaks a
 * Schema unchanged.
 */
const VERSION_DIFFERENCES = [
  "captured:dsl-110cf169e3c0",
  "captured:dsl-98fad4d0c2d8",
  "captured:dsl-ff0d988cefd9",
  "fixtures/invalid/bad-type",
  "fixtures/invalid/missing-version",
  "fixtures/invalid/wrong-version",
];

/**
 * The inputs with a deprecated name of a member that declares the extensions (`x-extensions`, `x-extensions-strict`).
 * --expand-defaults gives the DSL as it is checked, which reads a deprecated name as the new name (`compose.rename` of
 * contracts/ssot.config.yaml): the output has the new name with the value of the deprecated one, its defaults filled
 * in. A DSL with both names is rename-conflict, an error (exit code 1, no output). The code before filled in the
 * defaults and left the deprecated names as they were.
 */
const RENAMES: readonly (readonly [from: string, to: string])[] = [
  ["x-extensions", "extensions"],
  ["x-extensions-strict", "extensions_strict"],
];
const RENAMED = ["captured:dsl-14b903a42bb9", "captured:dsl-aadf18b02758"];
const RENAME_CONFLICTS = ["captured:dsl-2da4980033e3", "captured:dsl-502205710dc7", "captured:dsl-cc632c9e5e29"];

/** The output of a renamed input against its baseline: the deprecated names are gone, the new names hold their values, and every other member is the same. */
function expectRenamed(baselineText: string, actualText: string): void {
  const before = JSON.parse(baselineText) as Record<string, unknown>;
  const after = JSON.parse(actualText) as Record<string, unknown>;
  const renamed = RENAMES.filter(([from]) => Object.hasOwn(before, from));
  expect(renamed.length).toBeGreaterThan(0);
  for (const [from, to] of renamed) {
    expect(Object.hasOwn(after, from), from).toBe(false);
    const old = before[from];
    if (typeof old === "object" && old !== null) {
      expect(Object.keys(after[to] as object).sort(), to).toEqual(Object.keys(old).sort());
      expect(after[to], to).toMatchObject(old);
    } else {
      expect(after[to], to).toEqual(old);
    }
  }
  const rest = (doc: Record<string, unknown>): Record<string, unknown> =>
    Object.fromEntries(Object.entries(doc).filter(([key]) => !renamed.some(([from, to]) => key === from || key === to)));
  expect(rest(after)).toEqual(rest(before));
}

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
    if (VERSION_DIFFERENCES.includes(entry.input)) {
      expect([entry.exitCode, entry.stdout]).toEqual([1, ""]);
      expect(now!.exitCode).toBe(0);
      expect((JSON.parse(now!.stdout) as { version?: unknown }).version).not.toBe(1);
      return;
    }
    if (RENAME_CONFLICTS.includes(entry.input)) {
      expect(entry.exitCode).toBe(0);
      expect([now!.exitCode, now!.stdout]).toEqual([1, ""]);
      return;
    }
    if (RENAMED.includes(entry.input)) {
      expect([entry.exitCode, now!.exitCode]).toEqual([0, 0]);
      expect(now!.stdout).not.toBe(entry.stdout);
      expectRenamed(entry.stdout, now!.stdout);
      return;
    }
    expect(now!.exitCode).toBe(entry.exitCode);
    expect(now!.stdout).toBe(entry.stdout);
  });

  it("the inputs whose output differs are exactly those of the version of the DSL and of the deprecated names", () => {
    const differing = baseline.entries
      .filter((e) => actual.get(e.input)?.exitCode !== e.exitCode || actual.get(e.input)?.stdout !== e.stdout)
      .map((e) => e.input)
      .sort();
    expect(differing).toEqual([...VERSION_DIFFERENCES, ...RENAMED, ...RENAME_CONFLICTS].sort());
  });

  it("a changed default is detected (negative control)", () => {
    const entry = baseline.entries.find((e) => e.stdout.includes('"extensions_strict": false'))!;
    const changed = actual.get(entry.input)!.stdout.replace('"extensions_strict": false', '"extensions_strict": true');
    expect(() => expect(changed).toBe(entry.stdout)).toThrow();
  });
});
