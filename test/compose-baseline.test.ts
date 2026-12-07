import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  FUNCTIONS,
  replayCase,
  type ComposeBaseline,
  type ComposeFunction,
  type FunctionName,
} from "../scripts/compose-baseline.js";
import { loadDsl } from "../src/loader/index.js";
import { resolve } from "../src/resolver/resolve.js";
import { mergeDsl } from "../src/resolver/merger.js";
import { resolveClone } from "../src/resolver/clone.js";
import { substituteVars } from "../src/resolver/substitute-vars.js";
import { resolveToolExtends } from "../src/resolver/tool-extends.js";
import { resolveBound } from "../src/resolver/bound-resolve.js";
import { resolveArtifactBinding } from "../src/resolver/artifact-binding.js";
import { loadConfig } from "../src/config/loader.js";
import { loadBindings } from "../src/config/binding-loader.js";
import { mergeBinding } from "../src/config/binding-merger.js";

/**
 * For every call that the tests of test/resolver/, test/loader/ and test/config/ make to a composition function, the
 * function gives the result that the code before the composition is replaced by ssot-contracts gave (commit e858b0a,
 * extracted with git archive): the value as JSON text (members and elements in the same order), or the type and the
 * message of the error. The cases are recorded by
 * `node --import tsx scripts/compose-baseline.ts --src <extracted directory> --commit <sha> --out <absolute path of cases.json>`
 * and never rewritten to make the comparison pass.
 */
const baseline = JSON.parse(
  readFileSync(join(__dirname, "fixtures", "compose-baseline", "cases.json"), "utf8"),
) as ComposeBaseline;

const RUN: Record<FunctionName, ComposeFunction> = {
  resolve,
  mergeDsl,
  resolveClone,
  substituteVars,
  resolveToolExtends,
  loadDsl,
  loadConfig,
  loadBindings,
  mergeBinding,
  resolveBound,
  resolveArtifactBinding,
};

describe("the composition matches the recorded cases", () => {
  let dir: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "agent-contracts-compose-baseline-"));
  });

  afterAll(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it("cases.json holds the cases of every recorded test file, and every recorded test ran", () => {
    const counted: Record<string, number> = Object.fromEntries(baseline.source.tests.map((t) => [t.test, 0]));
    for (const item of baseline.cases) counted[item.test] = (counted[item.test] ?? 0) + 1;
    expect(counted).toEqual(Object.fromEntries(baseline.source.tests.map((t) => [t.test, t.cases])));
    expect(baseline.source.tests.flatMap((t) => t.failed)).toEqual([]);
  });

  it("every function is called by the recorded tests", () => {
    expect([...baseline.source.functions]).toEqual([...FUNCTIONS]);
    for (const fn of FUNCTIONS) {
      expect(baseline.cases.filter((item) => item.fn === fn).length, fn).toBeGreaterThan(0);
    }
    expect(baseline.cases.some((item) => item.result.ok)).toBe(true);
    expect(baseline.cases.some((item) => !item.result.ok)).toBe(true);
  });

  it.each(baseline.cases.map((item, i) => [`${i + 1} ${item.fn}: ${item.test} > ${item.it}`, i] as const))(
    "%s",
    async (_name, i) => {
      const item = baseline.cases[i];
      const outcome = await replayCase(item, RUN[item.fn], join(dir, String(i + 1)));
      expect(JSON.stringify(outcome, null, 2)).toBe(JSON.stringify(item.result, null, 2));
    },
  );
});
