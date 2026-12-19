import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { COMMANDS_OF, listInputs, type Baseline, type Entry } from "../scripts/diagnostics-baseline.js";
import {
  compareEntries,
  differenceKey,
  rowsOf,
  type DeclaredDifference,
  type Difference,
} from "./support/diagnostics-compare.js";

/**
 * The diagnostics of validate, lint, the config loader, and the binding loader for every input
 * (test/fixtures/diagnostics/manifest.json, inputs/captured/, inputs/codes/) are the baseline
 * recorded from the code before the replacement (commit b0ef401, extracted with git archive)
 * by `npm run baseline:diagnostics -- --src <extracted directory>`.
 *
 * The comparison follows the rules of test/support/diagnostics-compare.ts. The differences the rules of
 * ssot-contracts make unavoidable are declared in test/fixtures/diagnostics/differences.json (category and reason
 * per difference); the test requires the actual differences and the declared differences to be identical.
 * The baseline is never rewritten to make the comparison pass.
 */
const ROOT = join(__dirname, "..");
const FIXTURE = join(ROOT, "test", "fixtures", "diagnostics");

const baseline = JSON.parse(readFileSync(join(FIXTURE, "baseline.json"), "utf8")) as Baseline;
const declared = JSON.parse(readFileSync(join(FIXTURE, "differences.json"), "utf8")) as DeclaredDifference[];
const ruleTable = JSON.parse(readFileSync(join(FIXTURE, "rule-table.json"), "utf8")) as {
  validate: string[];
  lint: string[];
};

/**
 * The codes of the rule table that the baseline does not hold: the baseline is recorded from the implementation before the
 * replacement, so a code added after it does not occur in it. test/runtimes.test.ts checks that each of them occurs.
 */
const ADDED_AFTER_BASELINE: readonly string[] = [
  "runtime-undeclared",
  "runtime-missing",
  "runtime-unknown",
  "runtime-scope-widened",
  "runtime-choice-missing",
  "runtime-choice-duplicate",
  "runtime-choice-mixed",
  "runtime-reference-out-of-scope",
];

function pairKey(input: string, command: string): string {
  return `${input}\u0000${command}`;
}

function runDriver(out: string): void {
  const result = spawnSync(process.execPath, ["--import", "tsx", "scripts/diagnostics-baseline.ts", "--out", out], {
    cwd: ROOT,
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(`diagnostics-baseline.ts failed (exit ${String(result.status)}):\n${result.stderr}`);
  }
}

describe("diagnostics baseline: the diagnostics equal the baseline", () => {
  let tempDir: string;
  let actual: Baseline;
  const actualByPair = new Map<string, Entry>();

  beforeAll(() => {
    tempDir = mkdtempSync(join(tmpdir(), "agent-contracts-diagnostics-"));
    runDriver(join(tempDir, "first.json"));
    actual = JSON.parse(readFileSync(join(tempDir, "first.json"), "utf8")) as Baseline;
    for (const entry of actual.entries) actualByPair.set(pairKey(entry.input, entry.command), entry);
  }, 120_000);

  afterAll(() => {
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  });

  it("records every input and command of the manifest, and nothing else", () => {
    const expectedPairs = listInputs().flatMap((input) =>
      COMMANDS_OF[input.kind].map((command) => pairKey(input.id, command)),
    );
    expect(baseline.entries.map((e) => pairKey(e.input, e.command)).sort()).toEqual(expectedPairs.sort());
    expect(actual.entries.map((e) => pairKey(e.input, e.command)).sort()).toEqual(expectedPairs.sort());
  });

  it("every code of the rule table occurs in the baseline, but the codes added after it", () => {
    const occurring = (command: "validate" | "lint"): Set<string> =>
      new Set(baseline.entries.filter((e) => e.command === command).flatMap((e) => rowsOf(e).map((r) => r.id)));
    const missing = [
      ...ruleTable.validate.filter((id) => !ADDED_AFTER_BASELINE.includes(id) && !occurring("validate").has(id)).map((id) => `validate ${id}`),
      ...ruleTable.lint.filter((id) => !ADDED_AFTER_BASELINE.includes(id) && !occurring("lint").has(id)).map((id) => `lint ${id}`),
    ];
    expect(missing).toEqual([]);
    // Each code added after the baseline is a code of the rule table that the baseline does not hold, so that leaving it out hides no code of the baseline.
    const tabled = new Set([...ruleTable.validate, ...ruleTable.lint]);
    expect(ADDED_AFTER_BASELINE.filter((id) => !tabled.has(id) || occurring("validate").has(id) || occurring("lint").has(id))).toEqual([]);
  });

  it("the diagnostics are deterministic", () => {
    const second = join(tempDir, "second.json");
    runDriver(second);
    expect(readFileSync(second, "utf8")).toBe(readFileSync(join(tempDir, "first.json"), "utf8"));
  }, 120_000);

  it("the declared differences are well formed and name recorded pairs", () => {
    const pairs = new Set(baseline.entries.map((e) => pairKey(e.input, e.command)));
    for (const d of declared) {
      expect(pairs.has(pairKey(d.input, d.command)), `${d.input} ${d.command} is not in the baseline`).toBe(true);
      expect(["D-1", "D-2", "D-3", "D-4"]).toContain(d.category);
      expect(d.reason.length).toBeGreaterThan(0);
    }
  });

  it("the actual differences are exactly the declared differences", () => {
    const found: Difference[] = baseline.entries.flatMap((entry) => {
      const now = actualByPair.get(pairKey(entry.input, entry.command));
      return now ? compareEntries(entry, now) : [];
    });
    expect(found.map(differenceKey).sort()).toEqual(declared.map(differenceKey).sort());
  });

  describe("each (input, command) pair", () => {
    it.each(baseline.entries.map((e) => [`${e.input} ${e.command}`, e] as const))("%s", (_name, entry) => {
      const now = actualByPair.get(pairKey(entry.input, entry.command));
      expect(now, "the pair is missing from the actual run").toBeDefined();
      const found = compareEntries(entry, now!).map(differenceKey).sort();
      const expected = declared
        .filter((d) => d.input === entry.input && d.command === entry.command)
        .map(differenceKey)
        .sort();
      expect(found).toEqual(expected);
    });
  });
});

describe("diagnostics baseline: the comparison detects a change (negative controls)", () => {
  const sample = baseline.entries.find(
    (e) => e.command === "lint" && e.diagnostics !== null && e.diagnostics.length >= 2,
  )!;

  it("a row removed from the baseline is reported as extra", () => {
    const reduced: Entry = { ...sample, diagnostics: sample.diagnostics!.slice(1) };
    const found = compareEntries(reduced, sample);
    expect(found.map((d) => d.kind)).toEqual(["extra"]);
  });

  it("a row added to the actual run is reported as missing in it", () => {
    const grown: Entry = {
      ...sample,
      diagnostics: [
        ...sample.diagnostics!,
        { path: "agents.nobody.can_read_artifacts", message: "unresolved", code: "reference-not-found", severity: "error" },
      ],
    };
    expect(compareEntries(sample, grown).map((d) => d.kind)).toEqual(["extra"]);
    expect(compareEntries(grown, sample).map((d) => d.kind)).toEqual(["missing"]);
  });

  it("a changed exit code and a changed severity are reported", () => {
    expect(compareEntries(sample, { ...sample, exitCode: sample.exitCode === 0 ? 1 : 0 }).map((d) => d.kind)).toContain("exit");
    const first = sample.diagnostics![0];
    const changed: Entry = {
      ...sample,
      diagnostics: [{ ...first, severity: first.severity === "error" ? "warning" : "error" }, ...sample.diagnostics!.slice(1)],
    };
    expect(compareEntries(sample, changed).length).toBe(2);
  });

  it("the order and the messages of the diagnostics are not compared", () => {
    const reordered: Entry = {
      ...sample,
      diagnostics: [...sample.diagnostics!].reverse().map((d) => ({ ...d, message: `${d.message} (changed)` })),
    };
    expect(compareEntries(sample, reordered)).toEqual([]);
  });

  it("a declared difference that does not occur makes the comparison fail", () => {
    const invented: DeclaredDifference = {
      input: sample.input,
      command: sample.command,
      kind: "extra",
      row: { id: "invented-code", path: "agents.x", severity: "error" },
      category: "D-1",
      reason: "does not occur",
    };
    const found = compareEntries(sample, sample).map(differenceKey).sort();
    expect(found).not.toEqual([invented].map(differenceKey).sort());
  });
});
