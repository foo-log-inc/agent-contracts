import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ResolveError } from "../src/ssot/source.js";
import {
  FUNCTIONS,
  replayCase,
  type Case,
  type ComposeBaseline,
  type ComposeFunction,
  type FunctionName,
  type Outcome,
} from "../scripts/compose-baseline.js";
import { checkDocument, composeFile, resolveDsl, type CompositionFinding } from "../src/ssot/index.js";
import { ConfigLoadError, loadBindings, loadConfig } from "../src/ssot/config.js";

/**
 * For every call that the tests of test/resolver/, test/loader/ and test/config/ made to a composition function, the
 * composition gives the result that the code before the composition was replaced by ssot-contracts gave (commit
 * e858b0a, extracted with git archive): the value as JSON text (members and elements in the same order), or the
 * error. The cases are recorded by
 * `node --import tsx scripts/compose-baseline.ts --src <extracted directory> --commit <sha> --out <absolute path of cases.json>`
 * and never rewritten to make the comparison pass.
 *
 * Every function is replaced by the composition of ssot-contracts that contracts/ssot.config.yaml declares:
 * - the functions of the composition of a DSL (resolve, loadDsl, mergeDsl, resolveClone, substituteVars,
 *   resolveToolExtends) by resolveDsl (src/ssot/): a case gives its input to resolveDsl as a DSL file (an object is
 *   written as a file, a base of mergeDsl as the file its `extends` names);
 * - the lay-over of the artifact registry (resolveBound, resolveArtifactBinding) by resolveDsl with the registry: the
 *   artifacts of a case are written as a DSL file and the registry as a file; the warnings are compared by their
 *   severity, their code and the name of the artifact (warningsOf);
 * - the configuration and the bindings (loadConfig, loadBindings) by loadConfig and loadBindings of src/ssot/config.ts
 *   (the team _defaults and the extends of a binding are the composition), and mergeBinding by the composition of a
 *   binding file (composeFile) whose `extends` names the base of the case written as a file.
 * A value is compared as JSON text; an error is compared by the code of ssot-contracts that the error of the case
 * corresponds to (errorCodeOf), or, for a fault that is not one of the composition (a configuration file that is not
 * found, a violation of the Schema of a configuration or a binding), as the same error. The cases where the
 * composition of ssot-contracts differs from the code before are test/fixtures/compose-baseline/differences.json, each
 * with the reason; the actual differences and the declared differences must be identical.
 */
const FIXTURE = join(__dirname, "fixtures", "compose-baseline");
const baseline = JSON.parse(readFileSync(join(FIXTURE, "cases.json"), "utf8")) as ComposeBaseline;

interface DeclaredDifference {
  /** The number of the case (1-based, the order of cases.json) */
  case: number;
  fn: FunctionName;
  it: string;
  /** What the composition gives instead of the recorded outcome */
  actual: string;
  reason: string;
}

const declared = JSON.parse(readFileSync(join(FIXTURE, "differences.json"), "utf8")) as DeclaredDifference[];

const DSL_FUNCTIONS: ReadonlySet<FunctionName> = new Set(["resolve", "loadDsl", "mergeDsl", "resolveClone", "substituteVars", "resolveToolExtends"]);

/** The functions of the lay-over of the artifact registry: their value holds the warnings of the lay-over (`diagnostics`). */
const OVERLAY_FUNCTIONS: ReadonlySet<FunctionName> = new Set(["resolveBound", "resolveArtifactBinding"]);

/** An error of the composition, as a case records it: the codes of the errors of the ResolveError, in its message. */
class CompositionFault extends Error {}

function faultOf(error: ResolveError): CompositionFault {
  return new CompositionFault(JSON.stringify([...new Set(error.errors.map((e) => e.code))]));
}

/** Calls the composition; a ResolveError becomes a CompositionFault with the codes of its errors. */
function composed<T>(compose: () => T): T {
  try {
    return compose();
  } catch (error) {
    if (error instanceof ResolveError) throw faultOf(error);
    throw error;
  }
}

/** Calls a loader of src/ssot/config.ts; a ConfigLoadError of a fault of the composition (its cause, a ResolveError) becomes a CompositionFault with the codes of its errors. */
async function loaded<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (error) {
    if (error instanceof ConfigLoadError && error.cause instanceof ResolveError) throw faultOf(error.cause);
    throw error;
  }
}

/** The warnings of the lay-over of the artifact registry, as the composition reports them. */
function laidOver(data: Record<string, unknown>, findings: CompositionFinding[], artifactsOnly: boolean): unknown {
  return artifactsOnly ? { artifacts: data["artifacts"], diagnostics: findings } : { data, diagnostics: findings };
}

function writeDocument(path: string, value: unknown): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n", "utf8");
  return path;
}

/** The composition in the place of each function of the code before, with `dir` (a new directory) for the files a case writes. */
function compositionOf(dir: string): Record<FunctionName, ComposeFunction> {
  const record = (value: unknown): Record<string, unknown> => value as Record<string, unknown>;
  return {
    // resolve returned the DSL and its files (without an artifact registry, resolveDsl finds nothing to report).
    resolve: ((path: string) =>
      composed(() => {
        const { data, projectPath, basePaths } = resolveDsl(path);
        return { data, projectPath, basePaths };
      })) as ComposeFunction,
    loadDsl: ((path: string) =>
      composed(() => {
        const { data, projectPath } = resolveDsl(path);
        return { data, filePath: projectPath };
      })) as ComposeFunction,
    mergeDsl: ((base: unknown, project: unknown) =>
      composed(() => {
        const overlay = record(project);
        // mergeDsl takes the base as an object: it is the file that the `extends` of the project names.
        const extended = typeof overlay["extends"] === "string";
        if (extended) writeDocument(join(dir, "base", "agent-contracts.yaml"), base);
        const file = writeDocument(join(dir, "project.yaml"), extended ? { ...overlay, extends: "./base/" } : overlay);
        return resolveDsl(file).data;
      })) as ComposeFunction,
    resolveClone: ((data: unknown) => composed(() => resolveDsl(writeDocument(join(dir, "dsl.yaml"), data)).data)) as ComposeFunction,
    substituteVars: ((data: unknown, vars: Record<string, string>) =>
      composed(() => resolveDsl(writeDocument(join(dir, "dsl.yaml"), data), vars).data)) as ComposeFunction,
    resolveToolExtends: ((tools: unknown) =>
      composed(() => resolveDsl(writeDocument(join(dir, "dsl.yaml"), { tools })).data["tools"])) as ComposeFunction,
    loadConfig: ((path?: string) => loaded(() => loadConfig(path))) as ComposeFunction,
    loadBindings: ((paths: string[]) => loaded(() => loadBindings(paths))) as ComposeFunction,
    mergeBinding: ((base: unknown, project: unknown) =>
      composed(() => {
        // mergeBinding takes the base as an object: it is the file that the `extends` of the project names.
        const overlay = record(project);
        if (typeof overlay["extends"] === "string") writeDocument(join(dir, overlay["extends"]), base);
        return composeFile("binding", writeDocument(join(dir, "project.yaml"), overlay)).value;
      })) as ComposeFunction,
    resolveBound: ((dsl: unknown, options: { artifactBinding?: { source: string; mappings?: Record<string, string> }; paths?: Record<string, string> }) =>
      composed(() => {
        const registry = options.artifactBinding === undefined ? undefined : { ...options.artifactBinding, paths: options.paths };
        const { data, findings } = resolveDsl(writeDocument(join(dir, "dsl.yaml"), dsl), undefined, registry);
        return laidOver(data, findings, false);
      })) as ComposeFunction,
    resolveArtifactBinding: ((artifacts: unknown, registry: { artifacts: unknown }, mappings?: Record<string, string>, paths?: Record<string, string>) =>
      composed(() => {
        const source = writeDocument(join(dir, "registry.yaml"), { artifacts: registry.artifacts });
        const { data, findings } = resolveDsl(writeDocument(join(dir, "dsl.yaml"), { artifacts }), undefined, { source, mappings, paths });
        return laidOver(data, findings, true);
      })) as ComposeFunction,
  } as Record<FunctionName, ComposeFunction>;
}

/**
 * A warning of the lay-over of the artifact registry as its severity, its code and the name it is about: a warning
 * of the code before (`{ severity, rule, message }`, the name is the first quoted name of the message) or a finding of
 * the composition (the artifact of `pointer`, or the member of the registry of `origin` for a member that no artifact
 * names). The messages are not compared.
 */
function warningsOf(value: unknown): unknown {
  const record = value as Record<string, unknown>;
  const warnings = (record["diagnostics"] as Record<string, unknown>[]).map((w) => {
    if ("rule" in w) return [w["severity"], w["rule"], /"([^"]*)"/.exec(String(w["message"]))?.[1]];
    const at = w["code"] === "orphan-binding" ? String((w["origin"] as { path: string }).path) : String(w["pointer"]);
    return [w["severity"], w["code"], at.slice(at.lastIndexOf("/") + 1).replace(/~1/g, "/").replace(/~0/g, "~")];
  });
  return { ...record, diagnostics: warnings };
}

/**
 * What the composition gives in the place of an error of the code before: an error with a code of ssot-contracts, a
 * violation of the Schema of the DSL (foo.log.contracts.agent.dsl), or the same error (a fault that is not one of the composition).
 */
type Expected = { code: string } | { schemaAt: string } | { same: true };

/**
 * The code of ssot-contracts for an error of the code before (the table of errors of the design of the replacement,
 * with the codes of docs/composition.md of ssot-contracts). The DSL version is a member of the Schema of foo.log.contracts.agent.dsl,
 * not a matter of the composition.
 */
function errorCodeOf(item: Case): Expected {
  if (item.result.ok) throw new Error("not an error");
  const { type, message } = item.result.error;
  const table: [string, RegExp, Expected][] = [
    ["BaseResolveError", /^Circular extends detected/, { code: "extends-cycle" }],
    ["BaseResolveError", /^(Could not resolve package|Base path not found|No agent-contracts\.yaml found)/, { code: "extends-unresolved" }],
    ["MergeError", /^Multiple merge operators/, { code: "operator-conflict" }],
    ["MergeError", /not found in base/, { code: "operator-target-missing" }],
    ["MergeError", /^Merge operator used without extends/, { code: "operator-without-extends" }],
    ["CloneError", /not found in section/, { code: "clone-source-missing" }],
    ["CloneError", /^circular reference/, { code: "clone-cycle" }],
    ["CloneError", /has attributes next to \$clone/, { code: "operator-conflict" }],
    ["VarsSubstitutionError", /^Undefined variable/, { code: "variable-undefined" }],
    ["ToolExtendsError", /^Circular tool extends/, { code: "inherit-cycle" }],
    ["DslLoadError", /^Conflicting value/, { code: "ref-conflict" }],
    ["DslLoadError", /^Cannot resolve JSON Pointer/, { code: "ref-unresolved" }],
    ["DslLoadError", /^Circular \$ref/, { code: "ref-cycle" }],
    ["DslLoadError", /^Invalid YAML syntax/, { code: "yaml-error" }],
    ["DslLoadError", /^Missing DSL version/, { schemaAt: "" }],
    ["DslLoadError", /^Unsupported DSL version/, { schemaAt: "version" }],
    ["ConfigLoadError", /^Failed to read (binding|config) file: /, { code: "instance-file-missing" }],
    ["ConfigLoadError", /^Invalid YAML syntax in /, { code: "yaml-error" }],
    ["ConfigLoadError", /^Circular binding extends detected: /, { code: "extends-cycle" }],
    ["ConfigLoadError", /^(Base binding path not found|No binding\.yaml found in directory|Could not resolve binding extends package): /, { code: "extends-unresolved" }],
    ["ConfigLoadError", /^(Config file not found: |Invalid (config|binding schema) in )/, { same: true }],
  ];
  if (type === "DslLoadError" && message.startsWith("File not found: ")) {
    // The file of the DSL itself is not a file of its binding; a file that a $ref names is not found by the composition.
    return { code: message === `File not found: ${String(item.args[0])}` ? "instance-file-missing" : "ref-unresolved" };
  }
  const found = table.find(([t, pattern]) => t === type && pattern.test(message));
  if (found === undefined) throw new Error(`No code of ssot-contracts for ${type}: ${message}`);
  return found[2];
}

/** The functions of the code before that take a DSL as an object and return the DSL. */
const DSL_STEPS: ReadonlySet<FunctionName> = new Set(["mergeDsl", "resolveClone", "substituteVars"]);

/**
 * The case whose outcome the composition of `item` gives. The composition is one step: where the code before gave the
 * DSL that a call returned to the next call of the same test (mergeDsl, then resolveClone of its result), the
 * composition of the input of the first call gives the outcome of the last.
 */
function endOfChain(index: number): Case {
  let at = index;
  for (;;) {
    const item = baseline.cases[at];
    const next = baseline.cases[at + 1];
    const chained =
      next !== undefined &&
      item.result.ok &&
      DSL_STEPS.has(item.fn) &&
      DSL_STEPS.has(next.fn) &&
      next.test === item.test &&
      next.it === item.it &&
      JSON.stringify(next.args[0]) === JSON.stringify(item.result.value);
    if (!chained) return item;
    at += 1;
  }
}

/** The difference of the outcome of the composition from the recorded outcome of `item`, as text; undefined when they agree. */
async function differenceOf(item: Case, outcome: Outcome): Promise<string | undefined> {
  const recorded = item.result;
  if (recorded.ok) {
    if (!outcome.ok) return `error ${outcome.error.type}: ${outcome.error.message}`;
    const comparable = OVERLAY_FUNCTIONS.has(item.fn) ? warningsOf : (value: unknown) => value;
    return JSON.stringify(comparable(outcome.value), null, 2) === JSON.stringify(comparable(recorded.value), null, 2) ? undefined : "value";
  }
  const expected = errorCodeOf(item);
  if ("same" in expected) {
    return JSON.stringify(outcome) === JSON.stringify(recorded) ? undefined : `outcome ${JSON.stringify(outcome)}`;
  }
  if ("code" in expected) {
    if (outcome.ok) return "value";
    if (outcome.error.type !== "CompositionFault") return `error ${outcome.error.type}: ${outcome.error.message}`;
    return outcome.error.message === JSON.stringify([expected.code]) ? undefined : `error ${outcome.error.message}`;
  }
  // The version of the DSL: the composition reads the document, and the Schema of foo.log.contracts.agent.dsl rejects the version.
  if (!outcome.ok) return `error ${outcome.error.type}: ${outcome.error.message}`;
  const value = item.fn === "resolve" || item.fn === "loadDsl" ? (outcome.value as { data: unknown }).data : outcome.value;
  const { diagnostics } = await checkDocument("dsl", value);
  const rejected = diagnostics.some((d) => d.code === "schema-validation" && d.severity !== "warning" && d.path === expected.schemaAt);
  return rejected ? undefined : `schema ${JSON.stringify(diagnostics.map((d) => [d.code, d.path]))}`;
}

describe("the composition matches the recorded cases", () => {
  let dir: string;
  const differences = new Map<number, string>();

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

  it("every error of a case has its code of ssot-contracts, or is a fault that is not one of the composition", () => {
    const errors = baseline.cases.filter((item) => !item.result.ok);
    expect(errors.length).toBeGreaterThan(0);
    for (const item of errors) expect(() => errorCodeOf(item)).not.toThrow();
  });

  it("the declared differences name cases, once each, with a reason", () => {
    for (const d of declared) {
      const item = baseline.cases[d.case - 1];
      expect(item, `case ${d.case}`).toBeDefined();
      expect([item.fn, item.it]).toEqual([d.fn, d.it]);
      expect(d.reason.length).toBeGreaterThan(0);
    }
    expect(new Set(declared.map((d) => d.case)).size).toBe(declared.length);
  });

  it("the cases compared with the outcome of the end of their chain are the merges that resolveClone takes next", () => {
    const chained = baseline.cases.flatMap((item, i) => (DSL_FUNCTIONS.has(item.fn) && endOfChain(i) !== item ? [[i + 1, item.fn, baseline.cases.indexOf(endOfChain(i)) + 1]] : []));
    expect(chained).toEqual([
      [31, "mergeDsl", 32],
      [33, "mergeDsl", 34],
    ]);
  });

  describe("each case", () => {
    it.each(baseline.cases.map((item, i) => [`${i + 1} ${item.fn}: ${item.test} > ${item.it}`, i] as const))(
      "%s",
      async (_name, i) => {
        const item = baseline.cases[i];
        const at = join(dir, String(i + 1));
        const outcome = await replayCase(item, compositionOf(join(at, "composition"))[item.fn], at);
        const difference = await differenceOf(DSL_FUNCTIONS.has(item.fn) ? endOfChain(i) : item, outcome);
        if (difference !== undefined) differences.set(i + 1, difference);
        const expected = declared.find((d) => d.case === i + 1)?.actual;
        expect(difference).toBe(expected);
      },
    );
  });

  it("the actual differences are exactly the declared differences", () => {
    expect([...differences.entries()].sort(([a], [b]) => a - b)).toEqual(
      declared.map((d) => [d.case, d.actual] as const).sort(([a], [b]) => a - b),
    );
  });
});
