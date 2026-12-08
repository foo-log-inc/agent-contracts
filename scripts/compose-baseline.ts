/**
 * Records what the tests of the composition pass to the composition functions and what the functions return.
 *
 * Usage: node --import tsx scripts/compose-baseline.ts --src <directory> --commit <sha> --out <file>
 *
 * --src names a directory extracted with `git archive <commit>` (the code before the composition is replaced by
 * ssot-contracts; its node_modules may be a link to those of this repository). The test files of TEST_DIRS of that
 * directory are run with a stand-in for vitest: every `it` and hook runs in the order vitest runs them, the
 * expectations are not evaluated (a function given to a `toThrow` matcher is called, a promise given to `expect` is
 * awaited). Every call that a test makes to one of FUNCTIONS is recorded: the arguments (taken before the call),
 * the files and directories that the call reads, and the outcome (the returned value, or the type and the message
 * of the thrown error). A path below the extracted directory is written `<root>`, a path below the temporary
 * directory of the system is written `<tmp>`. Calls that the functions make to each other are not recorded.
 *
 * test/compose-baseline.test.ts replays every case with replayCase: the files are written below a new directory,
 * the function is called with the same arguments, and the outcome must be the recorded one.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdirSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire, register, syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** The directories of the tests of the composition (the loader, the resolver, the configuration and the bindings). */
export const TEST_DIRS = ["test/resolver", "test/loader", "test/config"] as const;

/** The directories of the source whose modules export the composition functions. */
const SOURCE_DIRS = ["src/loader", "src/resolver", "src/config"] as const;

/** The composition functions whose calls by the tests are recorded. */
export const FUNCTIONS = [
  "resolve",
  "mergeDsl",
  "resolveClone",
  "substituteVars",
  "resolveToolExtends",
  "loadDsl",
  "loadConfig",
  "loadBindings",
  "mergeBinding",
  "resolveBound",
  "resolveArtifactBinding",
] as const;

export type FunctionName = (typeof FUNCTIONS)[number];

/** How a path below the extracted directory and a path below the temporary directory are written in a case. */
export const ROOT = "<root>";
export const TMP = "<tmp>";

export type Outcome = { ok: true; value: unknown } | { ok: false; error: { type: string; message: string } };

export interface Case {
  /** The test file, relative to the repository root */
  test: string;
  /** The full name of the `it` (the names of the enclosing `describe` and of the `it`, joined by " > "); a call made by a hook is attributed to "(beforeAll)" and the like */
  it: string;
  fn: FunctionName;
  /** The arguments; `undefined` is written { "$undefined": true } */
  args: unknown[];
  /** The text of every file that the call read, by path */
  files: Record<string, string>;
  /** Every directory that the call found (stat, readdir), so that an empty one exists as well */
  dirs: string[];
  result: Outcome;
}

export interface TestFileSummary {
  test: string;
  /** The `it` of the file */
  tests: number;
  /** The `it` that called one of FUNCTIONS */
  testsWithCases: number;
  /** The `it` whose body threw (the expectations are not evaluated, so a body throws only if the code under test made it) */
  failed: string[];
  cases: number;
}

export interface ComposeBaseline {
  source: { commit: string; functions: readonly FunctionName[]; tests: TestFileSummary[] };
  cases: Case[];
}

// ─── values ────────────────────────────────────────────────────────────────

type MapString = (text: string) => string;

/** Replaces each `from` by its `to` in a text, the longest `from` first (one directory may be below another). */
export function pathMapper(pairs: readonly (readonly [from: string, to: string])[]): MapString {
  const ordered = [...pairs].sort((a, b) => b[0].length - a[0].length);
  return (text) => ordered.reduce((acc, [from, to]) => acc.split(from).join(to), text);
}

const UNDEFINED = "$undefined";

function isPlainObject(value: object): boolean {
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

/**
 * A copy of a value with every string mapped. `keepUndefined` writes `undefined` as { "$undefined": true } (the
 * arguments); without it `undefined` follows JSON (the results). A value that JSON does not represent throws.
 */
function copyValue(value: unknown, map: MapString, keepUndefined: boolean, at: string): unknown {
  if (value === undefined) {
    if (keepUndefined) return { [UNDEFINED]: true };
    throw new Error(`undefined at ${at}`);
  }
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`A number that JSON does not represent at ${at}: ${String(value)}`);
    return value;
  }
  if (typeof value === "string") return map(value);
  if (Array.isArray(value)) {
    return value.map((item, i) => (item === undefined && !keepUndefined ? null : copyValue(item, map, keepUndefined, `${at}[${i}]`)));
  }
  if (typeof value === "object" && isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (item === undefined && !keepUndefined) continue;
      out[key] = copyValue(item, map, keepUndefined, `${at}.${key}`);
    }
    return out;
  }
  throw new Error(`A value that JSON does not represent at ${at}: ${Object.prototype.toString.call(value)}`);
}

/** The arguments of a call as they are written in a case. */
export function encodeArgs(args: readonly unknown[], map: MapString): unknown[] {
  return args.map((arg, i) => copyValue(arg, map, true, `args[${i}]`));
}

/** The arguments of a case as values for a call. */
export function decodeArgs(args: readonly unknown[], map: MapString): unknown[] {
  const decode = (value: unknown): unknown => {
    if (typeof value === "string") return map(value);
    if (Array.isArray(value)) return value.map(decode);
    if (typeof value === "object" && value !== null) {
      const entries = Object.entries(value);
      if (entries.length === 1 && entries[0][0] === UNDEFINED && entries[0][1] === true) return undefined;
      return Object.fromEntries(entries.map(([key, item]) => [key, decode(item)]));
    }
    return value;
  };
  return args.map(decode);
}

function errorOutcome(err: unknown, map: MapString): Outcome {
  if (err instanceof Error) return { ok: false, error: { type: err.constructor.name, message: map(err.message) } };
  return { ok: false, error: { type: typeof err, message: map(String(err)) } };
}

/** The outcome of a returned value: the value with every string mapped (`undefined` is null, as JSON writes it). */
function valueOutcome(value: unknown, map: MapString): Outcome {
  return { ok: true, value: value === undefined ? null : copyValue(value, map, false, "result") };
}

/** The outcome of a call: the returned value (awaited) with every string mapped, or the type and the message of the error. */
export async function outcomeOf(call: () => unknown, map: MapString): Promise<Outcome> {
  let value: unknown;
  try {
    value = await call();
  } catch (err) {
    return errorOutcome(err, map);
  }
  return valueOutcome(value, map);
}

// ─── replay ────────────────────────────────────────────────────────────────

export type ComposeFunction = (...args: never[]) => unknown;

/**
 * Calls `fn` with the arguments of the case, with the files and directories of the case written below `dir`
 * (`<root>` is `<dir>/root`, `<tmp>` is `<dir>/tmp`). `dir` must be a new, empty directory.
 */
export async function replayCase(item: Case, fn: ComposeFunction, dir: string): Promise<Outcome> {
  const root = join(dir, "root");
  const tmp = join(dir, "tmp");
  const toReal = pathMapper([
    [ROOT, root],
    [TMP, tmp],
  ]);
  const toPlaceholder = pathMapper([
    [root, ROOT],
    [tmp, TMP],
  ]);
  mkdirSync(root, { recursive: true });
  mkdirSync(tmp, { recursive: true });
  for (const path of item.dirs) mkdirSync(toReal(path), { recursive: true });
  for (const [path, text] of Object.entries(item.files)) {
    const real = toReal(path);
    mkdirSync(dirname(real), { recursive: true });
    writeFileSync(real, toReal(text), "utf8");
  }
  const args = decodeArgs(item.args, toReal);
  return outcomeOf(() => fn(...(args as never[])), toPlaceholder);
}

// ─── capture ───────────────────────────────────────────────────────────────

type Fn = (...args: unknown[]) => unknown;

interface Reads {
  files: Map<string, string>;
  dirs: Set<string>;
}

interface Suite {
  name: string;
  parent: Suite | undefined;
  children: (Suite | Test)[];
  beforeAll: Fn[];
  afterAll: Fn[];
  beforeEach: Fn[];
  afterEach: Fn[];
}

interface Test {
  name: string;
  fn: Fn;
  suite: Suite;
}

const isSuite = (node: Suite | Test): node is Suite => "children" in node;

const WRAP_SCHEME = "compose-baseline-wrap:";
const VITEST_URL = "compose-baseline-vitest:stub";

/** The module hooks: `vitest` imported by a test is the stand-in, a module of the source imported by a test is a module that wraps FUNCTIONS. */
const HOOKS = `
let data;
export async function initialize(d) { data = d; }
const WRAP = ${JSON.stringify(WRAP_SCHEME)};
const VITEST = ${JSON.stringify(VITEST_URL)};
const plain = (url) => url.split("?")[0];
export async function resolve(specifier, context, next) {
  const parent = context.parentURL ?? "";
  if (parent.startsWith(WRAP)) return next(specifier, { ...context, parentURL: decodeURIComponent(parent.slice(WRAP.length)) });
  const fromTest = parent.startsWith(data.testPrefix);
  if (fromTest && specifier === "vitest") return { url: VITEST, shortCircuit: true };
  const resolved = await next(specifier, context);
  if (fromTest && data.wrapped[plain(resolved.url)] !== undefined) return { url: WRAP + encodeURIComponent(resolved.url), shortCircuit: true };
  return resolved;
}
export async function load(url, context, next) {
  if (url === VITEST) return { format: "module", shortCircuit: true, source: data.vitestSource };
  if (url.startsWith(WRAP)) {
    const real = decodeURIComponent(url.slice(WRAP.length));
    const names = data.wrapped[plain(real)];
    const source = [
      "import * as real from " + JSON.stringify(real) + ";",
      "export * from " + JSON.stringify(real) + ";",
      "const wrap = globalThis.__composeBaselineWrap;",
      ...names.map((name) => "export const " + name + " = wrap(" + JSON.stringify(name) + ", real." + name + ");"),
    ].join("\\n");
    return { format: "module", shortCircuit: true, source };
  }
  return next(url, context);
}
`;

const VITEST_SOURCE = `
const v = globalThis.__composeBaselineVitest;
export const describe = v.describe;
export const it = v.it;
export const test = v.it;
export const expect = v.expect;
export const beforeAll = v.beforeAll;
export const afterAll = v.afterAll;
export const beforeEach = v.beforeEach;
export const afterEach = v.afterEach;
`;

function listTests(src: string): string[] {
  const found: string[] = [];
  for (const dir of TEST_DIRS) {
    for (const name of readdirSync(join(src, dir)).sort()) {
      if (name.endsWith(".test.ts")) found.push(`${dir}/${name}`);
    }
  }
  return found;
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (typeof value === "object" || typeof value === "function") && value !== null && typeof (value as { then?: unknown }).then === "function";
}

/** The stand-in for `expect`: every chain is accepted; a matcher named toThrow* calls a function, a promise is awaited (its rejection is not an error). */
function makeExpect(): unknown {
  const settle = (value: unknown): unknown => (isThenable(value) ? Promise.resolve(value).then(() => undefined, () => undefined) : undefined);
  const chain = (actual: unknown, matcher: string): unknown =>
    new Proxy(() => undefined, {
      get: (_target, prop) => (prop === "then" ? undefined : chain(actual, String(prop))),
      apply: () => {
        if (typeof actual === "function" && matcher.startsWith("toThrow")) {
          try {
            return settle((actual as Fn)());
          } catch {
            return undefined;
          }
        }
        return settle(actual);
      },
    });
  return new Proxy((actual: unknown) => chain(actual, ""), {
    get: (_target, prop) => (prop === "then" ? undefined : chain(undefined, String(prop))),
  });
}

export async function capture(srcArg: string, commit: string): Promise<ComposeBaseline> {
  const src = realpathSync(srcArg);
  const tmp = realpathSync(tmpdir());
  if (`${tmp}${sep}`.startsWith(`${src}${sep}`) || `${src}${sep}`.startsWith(`${tmp}${sep}`)) {
    throw new Error(`The extracted directory and the temporary directory must not contain each other: ${src}, ${tmp}`);
  }
  const roots: [string, string][] = [
    [src, ROOT],
    [tmp, TMP],
  ];
  if (tmpdir() !== tmp) roots.push([tmpdir(), TMP]);
  const toPlaceholder = pathMapper(roots);

  // Reads of the files: the functions import node:fs/promises; its exports are replaced before any module of the source is loaded.
  const reads = new AsyncLocalStorage<Reads>();
  const outside = new Set<string>();
  const where = (path: unknown): string | undefined => {
    const abs = resolve(path instanceof URL ? fileURLToPath(path) : String(path));
    const mapped = toPlaceholder(abs);
    if (mapped.startsWith(`${ROOT}/`) || mapped.startsWith(`${TMP}/`) || mapped === ROOT || mapped === TMP) return mapped;
    outside.add(abs);
    return undefined;
  };
  const fsp = createRequire(import.meta.url)("node:fs/promises") as Record<string, Fn>;
  const original = { readFile: fsp.readFile, stat: fsp.stat, readdir: fsp.readdir };
  fsp.readFile = async (...args: unknown[]) => {
    const text = await original.readFile(...args);
    const store = reads.getStore();
    const path = store && where(args[0]);
    if (store && path !== undefined) store.files.set(path, Buffer.isBuffer(text) ? text.toString("utf8") : String(text));
    return text;
  };
  fsp.stat = async (...args: unknown[]) => {
    const stats = (await original.stat(...args)) as { isDirectory(): boolean };
    const store = reads.getStore();
    const path = store && stats.isDirectory() ? where(args[0]) : undefined;
    if (store && path !== undefined) store.dirs.add(path);
    return stats;
  };
  fsp.readdir = async (...args: unknown[]) => {
    const entries = await original.readdir(...args);
    const store = reads.getStore();
    const path = store && where(args[0]);
    if (store && path !== undefined) store.dirs.add(path);
    return entries;
  };
  syncBuiltinESMExports();

  // The calls of FUNCTIONS by the tests.
  const cases: (Case | undefined)[] = [];
  let current: { test: string; it: string } | undefined;
  const wrap = (name: FunctionName, fn: Fn): Fn =>
    function (this: unknown, ...args: unknown[]): unknown {
      if (current === undefined || reads.getStore() !== undefined) return fn.apply(this, args);
      const at = cases.length;
      cases.push(undefined);
      const base = { ...current, fn: name, args: encodeArgs(args, toPlaceholder) };
      const store: Reads = { files: new Map(), dirs: new Set() };
      const finish = (result: Outcome): void => {
        const files = Object.fromEntries([...store.files.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([path, text]) => [path, toPlaceholder(text)]));
        cases[at] = { ...base, files, dirs: [...store.dirs].sort(), result };
      };
      return reads.run(store, () => {
        let value: unknown;
        try {
          value = fn.apply(this, args);
        } catch (err) {
          finish(errorOutcome(err, toPlaceholder));
          throw err;
        }
        if (!isThenable(value)) {
          finish(valueOutcome(value, toPlaceholder));
          return value;
        }
        return Promise.resolve(value).then(
          (resolved) => {
            finish(valueOutcome(resolved, toPlaceholder));
            return resolved;
          },
          (err: unknown) => {
            finish(errorOutcome(err, toPlaceholder));
            throw err;
          },
        );
      });
    };
  (globalThis as Record<string, unknown>).__composeBaselineWrap = wrap;

  // The stand-in for vitest.
  let collecting: Suite | undefined;
  const newSuite = (name: string, parent: Suite | undefined): Suite => ({ name, parent, children: [], beforeAll: [], afterAll: [], beforeEach: [], afterEach: [] });
  const collector = (): Suite => {
    if (collecting === undefined) throw new Error("A test or a hook is declared outside the collection of a test file");
    return collecting;
  };
  (globalThis as Record<string, unknown>).__composeBaselineVitest = {
    describe: (name: string, body: () => void) => {
      const parent = collector();
      const suite = newSuite(name, parent);
      parent.children.push(suite);
      collecting = suite;
      try {
        body();
      } finally {
        collecting = parent;
      }
    },
    it: (name: string, fn: Fn) => {
      const suite = collector();
      suite.children.push({ name, fn, suite });
    },
    expect: makeExpect(),
    beforeAll: (fn: Fn) => collector().beforeAll.push(fn),
    afterAll: (fn: Fn) => collector().afterAll.push(fn),
    beforeEach: (fn: Fn) => collector().beforeEach.push(fn),
    afterEach: (fn: Fn) => collector().afterEach.push(fn),
  };

  // The modules of the source that export FUNCTIONS (imported once here; a test gets the same instance through the wrapper).
  const wrapped: Record<string, string[]> = {};
  for (const dir of SOURCE_DIRS) {
    for (const name of readdirSync(join(src, dir)).sort()) {
      if (!name.endsWith(".ts")) continue;
      const url = pathToFileURL(join(src, dir, name)).href;
      const exported = Object.keys((await import(url)) as Record<string, unknown>);
      const names = FUNCTIONS.filter((fn) => exported.includes(fn));
      if (names.length > 0) wrapped[url] = names;
    }
  }
  register(`data:text/javascript,${encodeURIComponent(HOOKS)}`, {
    parentURL: import.meta.url,
    data: { testPrefix: pathToFileURL(join(src, "test")).href + "/", wrapped, vitestSource: VITEST_SOURCE },
  });

  const summaries: TestFileSummary[] = [];
  const previousCwd = process.cwd();
  process.chdir(src);
  try {
    for (const test of listTests(src)) {
      const fileSuite = newSuite("", undefined);
      collecting = fileSuite;
      current = { test, it: "(module)" };
      try {
        await import(pathToFileURL(join(src, test)).href);
      } finally {
        collecting = undefined;
      }
      const failed: string[] = [];
      const testsOf = (suite: Suite): Test[] => suite.children.flatMap((child) => (isSuite(child) ? testsOf(child) : [child]));
      const fullName = (suite: Suite | undefined, name: string): string => {
        const names: string[] = [];
        for (let s = suite; s !== undefined; s = s.parent) if (s.name !== "") names.unshift(s.name);
        return [...names, name].join(" > ");
      };
      const testsWithCases = new Set<string>();
      const runHooks = async (hooks: Fn[], label: string): Promise<void> => {
        current = { test, it: label };
        for (const hook of hooks) await hook();
      };
      const runSuite = async (suite: Suite): Promise<void> => {
        await runHooks(suite.beforeAll, "(beforeAll)");
        for (const child of suite.children) {
          if (isSuite(child)) {
            await runSuite(child);
            continue;
          }
          const chain: Suite[] = [];
          for (let s: Suite | undefined = child.suite; s !== undefined; s = s.parent) chain.unshift(s);
          for (const s of chain) await runHooks(s.beforeEach, "(beforeEach)");
          const name = fullName(child.suite, child.name);
          current = { test, it: name };
          const before = cases.length;
          try {
            await child.fn({});
          } catch (err) {
            failed.push(`${name}: ${err instanceof Error ? err.message : String(err)}`);
          }
          if (cases.length > before) testsWithCases.add(name);
          for (const s of [...chain].reverse()) await runHooks(s.afterEach, "(afterEach)");
        }
        await runHooks(suite.afterAll, "(afterAll)");
      };
      await runSuite(fileSuite);
      current = undefined;
      summaries.push({
        test,
        tests: testsOf(fileSuite).length,
        testsWithCases: testsWithCases.size,
        failed,
        cases: cases.filter((c) => c?.test === test).length,
      });
    }
  } finally {
    process.chdir(previousCwd);
  }

  const missing = cases.findIndex((c) => c === undefined);
  if (missing >= 0) throw new Error(`The call ${missing} did not settle`);
  if (outside.size > 0) {
    process.stderr.write(`Read outside the extracted directory and the temporary directory (not recorded): ${[...outside].sort().join(", ")}\n`);
  }
  return { source: { commit, functions: FUNCTIONS, tests: summaries }, cases: cases as Case[] };
}

// ─── driver ────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const value = (name: string): string | undefined => {
    const at = args.indexOf(name);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const src = value("--src");
  const commit = value("--commit");
  const out = value("--out");
  if (!src || !commit || !out) throw new Error("Usage: node --import tsx scripts/compose-baseline.ts --src <directory extracted with git archive> --commit <sha> --out <file>");
  const baseline = await capture(src, commit);
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(resolve(out), JSON.stringify(baseline, null, 2) + "\n", "utf8");
  for (const summary of baseline.source.tests) {
    process.stdout.write(
      `${relative(".", summary.test)}: ${summary.tests} tests, ${summary.testsWithCases} with cases, ${summary.cases} cases, ${summary.failed.length} failed\n`,
    );
    for (const failure of summary.failed) process.stdout.write(`  failed: ${failure}\n`);
  }
  process.stdout.write(`${baseline.cases.length} cases written to ${out}\n`);
  process.exit(0);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.stack : String(err)}\n`);
    process.exit(1);
  });
}
