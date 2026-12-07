/**
 * Records the diagnostics of validate, lint, the config loader, and the binding loader for every input.
 *
 * Usage: tsx scripts/diagnostics-baseline.ts --out <file> [--src <directory>]
 *
 * The inputs are listed by test/fixtures/diagnostics/manifest.json (sample/ and test/fixtures/),
 * test/fixtures/diagnostics/inputs/captured/index.json (the documents the unit tests of the validator,
 * the linter, the schema, and the config loader pass to the code under test), and
 * test/fixtures/diagnostics/inputs/codes/ (one minimal document per diagnostic code the others do not reach).
 *
 * --src names the directory whose code is run (default: this repository). The baseline is recorded once
 * from an extracted copy of the commit before the replacement; the test runs the script on the working tree.
 * The inputs are always read from this repository.
 *
 * Each (input, command) pair is run in this process through the handlers of the CLI (validate, lint) and
 * the loaders (loadConfig, loadBindings). The record of a pair is the exit code, the standard output, and
 * the diagnostics array of --format json (or the error text when the command fails before it).
 * The output is deterministic: two executions write identical files.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const FIXTURE_DIR = join(repoRoot, "test", "fixtures", "diagnostics");

export type InputKind = "dsl" | "team" | "config" | "binding";
export type Command = "validate" | "lint" | "config" | "binding";

export interface Input {
  /** Identifier, unique within the manifest */
  id: string;
  kind: InputKind;
  /** Path of the document, relative to the repository root */
  path: string;
  /** For dsl: configuration file given with --config (relative to the repository root). For team: the multi-team configuration */
  config?: string;
  /** For team: the team given with --team */
  team?: string;
}

export interface Diagnostic {
  path: string;
  message: string;
  code?: string;
  ruleId?: string;
  severity?: string;
}

export interface Entry {
  input: string;
  command: Command;
  exitCode: number;
  stdout: string;
  /** Diagnostics array of the command, null when the command failed before producing one */
  diagnostics: Diagnostic[] | null;
  /** Error text of a failure that produced no diagnostics array */
  error: string | null;
}

export interface Baseline {
  entries: Entry[];
}

export const COMMANDS_OF: Record<InputKind, Command[]> = {
  dsl: ["validate", "lint"],
  team: ["validate", "lint"],
  config: ["config"],
  binding: ["binding"],
};

interface Manifest {
  dsl: { id: string; path: string; config?: string }[];
  team: { id: string; config: string; team: string }[];
  config: string[];
  binding: string[];
}

/** Identifier of an input given by a repository-relative path: path without extension, "/" replaced by "__". */
function idOfPath(path: string): string {
  return path.replace(/\.[^./]+$/, "").split("/").join("__");
}

export function listInputs(): Input[] {
  const manifest = JSON.parse(readFileSync(join(FIXTURE_DIR, "manifest.json"), "utf8")) as Manifest;
  const inputs: Input[] = [];
  for (const dsl of manifest.dsl) inputs.push({ kind: "dsl", ...dsl });
  for (const team of manifest.team) inputs.push({ kind: "team", path: team.config, ...team });
  for (const path of manifest.config) inputs.push({ id: `config:${idOfPath(path)}`, kind: "config", path });
  for (const path of manifest.binding) inputs.push({ id: `binding:${idOfPath(path)}`, kind: "binding", path });

  const capturedDir = join(FIXTURE_DIR, "inputs", "captured");
  const captured = JSON.parse(readFileSync(join(capturedDir, "index.json"), "utf8")) as {
    id: string;
    kind: "dsl" | "config" | "binding";
    path: string;
  }[];
  const capturedPath = (path: string): string => relative(repoRoot, join(FIXTURE_DIR, "inputs", path)).split("\\").join("/");
  for (const item of captured) {
    inputs.push({ id: `captured:${item.id}`, kind: item.kind, path: capturedPath(item.path) });
  }

  const codesDir = join(FIXTURE_DIR, "inputs", "codes");
  for (const file of readdirSync(codesDir).sort()) {
    if (!file.endsWith(".yaml")) continue;
    inputs.push({
      id: `codes:${file.replace(/\.yaml$/, "")}`,
      kind: "dsl",
      path: relative(repoRoot, join(codesDir, file)).split("\\").join("/"),
    });
  }

  const ids = new Set<string>();
  for (const input of inputs) {
    if (ids.has(input.id)) throw new Error(`Duplicate input id: ${input.id}`);
    ids.add(input.id);
    if (!existsSync(join(repoRoot, input.path))) throw new Error(`Input file not found: ${input.path}`);
  }
  return inputs.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

// ─── running ───────────────────────────────────────────────────────────────

export interface CliOptions {
  expandDefaults?: boolean;
  config?: string;
  team?: string;
  format?: string;
  quiet?: boolean;
  strict?: boolean;
}
type CliHandler = (dir: string | undefined, options: CliOptions, parentOpts: Record<string, unknown>) => Promise<void>;

export interface Code {
  handlers: { validate: CliHandler; lint: CliHandler; resolve: CliHandler };
  config: { loadConfig(path?: string): Promise<unknown>; loadBindings(paths: string[]): Promise<unknown> };
}

export async function loadCode(src: string): Promise<Code> {
  const cli = (await import(pathToFileURL(join(src, "src/cli/handlers.ts")).href)) as { handlers: Code["handlers"] };
  // The loaders are a part of the public API (src/index.ts), wherever their module is.
  const config = (await import(pathToFileURL(join(src, "src/index.ts")).href)) as Code["config"];
  return { handlers: cli.handlers, config };
}

/** Runs fn with the standard output and error replaced by buffers; returns what was written and the exit code. */
export async function captured(fn: () => Promise<void>): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  const out: string[] = [];
  const err: string[] = [];
  const writeOut = process.stdout.write;
  const writeErr = process.stderr.write;
  process.stdout.write = ((chunk: string | Uint8Array): boolean => (out.push(String(chunk)), true)) as typeof process.stdout.write;
  process.stderr.write = ((chunk: string | Uint8Array): boolean => (err.push(String(chunk)), true)) as typeof process.stderr.write;
  process.exitCode = undefined;
  try {
    await fn();
  } finally {
    process.stdout.write = writeOut;
    process.stderr.write = writeErr;
  }
  const exitCode = typeof process.exitCode === "number" ? process.exitCode : 0;
  process.exitCode = undefined;
  return { stdout: out.join(""), stderr: err.join(""), exitCode };
}

/** Classification of the messages of ConfigLoadError, by the beginning of the message. */
const LOADER_ERROR_CODES: [prefix: string, code: string][] = [
  ["Config file not found:", "config-file-not-found"],
  ["Failed to read config file:", "config-file-unreadable"],
  ["Invalid YAML syntax in binding file", "binding-yaml-syntax"],
  ["Invalid YAML syntax in", "config-yaml-syntax"],
  ["Failed to read binding file:", "binding-file-unreadable"],
  ["Could not resolve binding extends package:", "binding-extends-package-unresolved"],
  ["No binding.yaml found in directory:", "binding-extends-entry-missing"],
  ["Base binding path not found:", "binding-extends-not-found"],
  ["Circular binding extends detected:", "binding-extends-circular"],
];

/**
 * The diagnostics of a loader failure: one per issue of an invalid document, one per error of a fault of the
 * composition of ssot-contracts (the cause of the error: a ResolveError, whose errors have a code), otherwise one for
 * the failure.
 */
function loaderDiagnostics(err: unknown, normalize: (text: string) => string): Diagnostic[] {
  const cause = err instanceof Error ? (err.cause as { errors?: unknown } | undefined) : undefined;
  if (Array.isArray(cause?.errors)) {
    return (cause.errors as { code: string; message: string }[]).map((e) => ({ path: "", message: normalize(e.message), code: e.code, severity: "error" }));
  }
  const text = normalize(err instanceof Error ? err.message : String(err));
  const invalid = /^Invalid (config|binding schema) in [^\n]*:\n/.exec(text);
  if (invalid) {
    return text
      .slice(invalid[0].length)
      .split("\n")
      .map((line) => {
        const issue = /^ {2}([^\n]*?): ([^\n]*)$/.exec(line);
        if (!issue) throw new Error(`Unrecognised issue line in a loader error: ${JSON.stringify(line)}`);
        return { path: issue[1], message: issue[2], code: "schema-validation", severity: "error" };
      });
  }
  const known = LOADER_ERROR_CODES.find(([prefix]) => text.startsWith(prefix));
  if (!known) throw new Error(`Unclassified loader error: ${text}`);
  return [{ path: "", message: text, code: known[1], severity: "error" }];
}

export async function runAll(src: string): Promise<Baseline> {
  const code = await loadCode(src);
  const roots = [...new Set([repoRoot, resolve(src)])];
  const normalize = (text: string): string => roots.reduce((acc, root) => acc.split(root).join("<root>"), text);

  if (existsSync(join(FIXTURE_DIR, "agent-contracts.config.yaml"))) {
    throw new Error("The working directory of the runs must not hold a default configuration file");
  }
  process.chdir(FIXTURE_DIR);

  const entries: Entry[] = [];
  for (const input of listInputs()) {
    const abs = join(repoRoot, input.path);
    for (const command of COMMANDS_OF[input.kind]) {
      entries.push(await runOne(code, input, command, abs, normalize));
    }
  }
  return { entries };
}

async function runOne(
  code: Code,
  input: Input,
  command: Command,
  abs: string,
  normalize: (text: string) => string,
): Promise<Entry> {
  const base = { input: input.id, command };
  if (command === "config" || command === "binding") {
    try {
      if (command === "config") await code.config.loadConfig(abs);
      else await code.config.loadBindings([abs]);
      return { ...base, exitCode: 0, stdout: "", diagnostics: [], error: null };
    } catch (err) {
      return { ...base, exitCode: 1, stdout: "", diagnostics: loaderDiagnostics(err, normalize), error: null };
    }
  }

  const options: CliOptions = { format: "json" };
  let dir: string | undefined = abs;
  if (input.kind === "team") {
    options.config = abs;
    options.team = input.team;
    dir = undefined;
  } else if (input.config) {
    options.config = join(repoRoot, input.config);
  }
  const result = await captured(() => code.handlers[command as "validate" | "lint"](dir, options, {}));
  const stderr = normalize(result.stderr).trim();
  const json = stderr.startsWith("[");
  return {
    ...base,
    exitCode: result.exitCode,
    stdout: normalize(result.stdout),
    diagnostics: json ? (JSON.parse(stderr) as Diagnostic[]) : null,
    error: json || stderr === "" ? null : stderr,
  };
}

// ─── driver ────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const value = (name: string): string | undefined => {
    const at = args.indexOf(name);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const out = value("--out");
  if (!out) throw new Error("Usage: tsx scripts/diagnostics-baseline.ts --out <file> [--src <directory>]");
  const src = value("--src");
  if (!src && resolve(out) === join(FIXTURE_DIR, "baseline.json")) {
    throw new Error(
      "The baseline is recorded from the code before the replacement: pass --src <directory extracted with git archive>",
    );
  }
  const baseline = await runAll(resolve(src ?? repoRoot));
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(resolve(out), JSON.stringify(baseline, null, 2) + "\n", "utf8");
  process.stdout.write(`${baseline.entries.length} entries written to ${out}\n`);
  process.exit(0);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.stack : String(err)}\n`);
    process.exit(1);
  });
}
