/**
 * Generates the baseline of every output route of the generators.
 *
 * Usage: tsx scripts/render-baseline.ts --out <dir> --work <dir>
 *
 * For each run in RUNS, the script copies sample/ and test/fixtures/ into a fresh
 * directory below <work>, runs the CLI handlers in a child process with a frozen clock,
 * and copies every file the run wrote into <out>/runs/<run id>/. <out>/manifest.json
 * lists the written files (path, size, SHA-256, mode), the deleted files, and the values
 * that vary between executions.
 *
 * The output is deterministic: two executions write identical <out> trees.
 */
import { createHash } from "node:crypto";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const repoRoot = resolve(dirname(scriptPath), "..");

/** Clock value every child process sees; the interface and navigation index embed the current time. */
const FROZEN_CLOCK = "2026-01-01T00:00:00.000Z";

/** Modification time given to every copied input, so that a file written by a run is recognised by a later time. */
const INPUT_MTIME_SECONDS = 1;

/** Directories copied into each work directory, relative to the repository root. */
const INPUT_TREES = ["sample", "test/fixtures"];

interface Run {
  /** Directory name of the run in the baseline */
  id: string;
  /** Output route the run exercises */
  route: "templates" | "guardrails" | "interface" | "audit";
  /** Working directory of the CLI, relative to the work directory */
  cwd: string;
  /** Arguments of the CLI */
  args: string[];
  /** Files written into the work directory before the run (synthetic configs), keyed by path relative to the work directory */
  setup?: Record<string, string>;
}

const SAMPLE_BINDINGS = [
  "./agent-contracts/bindings/cursor.yaml",
  "./agent-contracts/bindings/git.yaml",
  "./agent-contracts/bindings/observability.yaml",
];

const SYNTHETIC_SAMPLE_TOOL_SCRIPT = [
  "dsl: ./agent-contracts.yaml",
  "renders:",
  "  - template: ../test/fixtures/templates/tool-script.sh.hbs",
  "    context: tool",
  "    output: ./out/{tool.id}.sh",
  "",
].join("\n");

const SYNTHETIC_MINIMAL_NAVIGATION_INDEX = [
  "dsl: ./agent-contracts.yaml",
  "renders:",
  "  - template: ../templates/navigation-index.hbs",
  "    context: navigation_index",
  "    output: ./out/navigation-index.md",
  "",
].join("\n");

const SYNTHETIC_SAMPLE_GUARDRAIL_MATRIX = [
  "dsl: ./agent-contracts.yaml",
  "bindings:",
  ...SAMPLE_BINDINGS.map((path) => `  - ${path}`),
  "active_guardrail_policy: default-enforcement",
  "renders:",
  "  - template: ./templates/guardrail-matrix.md.hbs",
  "    context: system",
  "    output: ./out/guardrail-matrix.md",
  "",
].join("\n");

const SAMPLE_CONFIG = "agent-contracts.config.yaml";
const MULTI_TEAM_CONFIG = "config.yaml";

const AUDIT_TYPES = ["render", "dsl", "prompt", "extensions", "all"] as const;

/** Every run, in execution order. */
const RUNS: Run[] = [
  // templates: renderFromConfig
  { id: "templates-sample", route: "templates", cwd: "sample", args: ["generate", "templates", "-c", SAMPLE_CONFIG] },
  { id: "templates-minimal", route: "templates", cwd: "test/fixtures/minimal", args: ["generate", "templates", "-c", "agent-contracts.config.yaml"] },
  { id: "templates-with-bindings", route: "templates", cwd: "test/fixtures/with-bindings", args: ["generate", "templates", "-c", "agent-contracts.config.yaml"] },
  {
    id: "templates-sample-tool-script",
    route: "templates",
    cwd: "sample",
    args: ["generate", "templates", "-c", "synthetic.config.yaml"],
    setup: { "sample/synthetic.config.yaml": SYNTHETIC_SAMPLE_TOOL_SCRIPT },
  },
  {
    id: "templates-minimal-navigation-index",
    route: "templates",
    cwd: "test/fixtures/minimal",
    args: ["generate", "templates", "-c", "synthetic.config.yaml"],
    setup: { "test/fixtures/minimal/synthetic.config.yaml": SYNTHETIC_MINIMAL_NAVIGATION_INDEX },
  },
  {
    id: "templates-sample-guardrail-matrix",
    route: "templates",
    cwd: "sample",
    args: ["generate", "templates", "-c", "synthetic.config.yaml"],
    setup: { "sample/synthetic.config.yaml": SYNTHETIC_SAMPLE_GUARDRAIL_MATRIX },
  },
  // guardrails: generateGuardrails
  { id: "guardrails-sample", route: "guardrails", cwd: "sample", args: ["generate", "guardrails", "-c", SAMPLE_CONFIG] },
  // interface: generateInterface
  { id: "interface-multi-team-yaml", route: "interface", cwd: "sample/multi-team", args: ["generate", "interface", "-c", MULTI_TEAM_CONFIG, "--team", "backend"] },
  { id: "interface-multi-team-json", route: "interface", cwd: "sample/multi-team", args: ["generate", "interface", "-c", MULTI_TEAM_CONFIG, "--team", "backend", "--format", "json"] },
  // audit: the report written by --output (the prompt is shown instead of calling a model)
  ...AUDIT_TYPES.map<Run>((type) => ({
    id: `audit-sample-${type}`,
    route: "audit",
    cwd: "sample",
    args: ["audit", type, "--show-prompt", "-c", SAMPLE_CONFIG, "-o", `./audit-${type}.txt`],
  })),
  { id: "audit-multi-team-all", route: "audit", cwd: "sample/multi-team", args: ["audit", "all", "--show-prompt", "-c", MULTI_TEAM_CONFIG, "-o", "./audit-all.txt"] },
];

interface WrittenFile {
  path: string;
  bytes: number;
  sha256: string;
  mode: string;
}

interface VolatileFinding {
  run: string;
  path: string;
  kind: "work-path" | "iso-timestamp" | "uuid";
  count: number;
}

interface RunRecord {
  id: string;
  route: Run["route"];
  cwd: string;
  args: string[];
  exitCode: number;
  files: WrittenFile[];
  deleted: string[];
}

// ─── child process: the CLI handlers with a frozen clock ───────────────────

function freezeClock(): void {
  const fixed = Date.parse(FROZEN_CLOCK);
  const RealDate = Date;
  class FrozenDate extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(fixed);
      else super(...(args as ConstructorParameters<DateConstructor>));
    }
    static override now(): number {
      return fixed;
    }
  }
  globalThis.Date = FrozenDate as DateConstructor;
}

/** The statements of src/cli/cli.ts, which cannot run from the source tree (it reads ../package.json relative to src/cli). */
async function runCli(args: string[]): Promise<void> {
  if (process.env["AGC_BASELINE_REAL_CLOCK"] !== "1") freezeClock();
  const { createProgram } = await import("../src/generated/cli-contract/program.js");
  const { handlers } = await import("../src/cli/handlers.js");
  const pkg = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as { version: string };
  const program = createProgram(handlers, pkg.version);
  await program.parseAsync(["node", "agent-contracts", ...args]);
  const flushed = (stream: NodeJS.WriteStream): Promise<void> =>
    new Promise((done) => stream.write("", () => done()));
  await flushed(process.stdout);
  await flushed(process.stderr);
  process.exit();
}

// ─── driver ────────────────────────────────────────────────────────────────

function listFiles(root: string): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) found.push(relative(root, full).split("\\").join("/"));
    }
  };
  walk(root);
  return found;
}

function sha256(content: Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

function prepareWorkDir(workDir: string, setup: Run["setup"]): void {
  mkdirSync(workDir, { recursive: true });
  for (const tree of INPUT_TREES) {
    cpSync(join(repoRoot, tree), join(workDir, tree), { recursive: true });
  }
  for (const [path, content] of Object.entries(setup ?? {})) {
    mkdirSync(dirname(join(workDir, path)), { recursive: true });
    writeFileSync(join(workDir, path), content, "utf8");
  }
  for (const file of listFiles(workDir)) {
    utimesSync(join(workDir, file), INPUT_MTIME_SECONDS, INPUT_MTIME_SECONDS);
  }
}

function executeRun(run: Run, workRoot: string, outRoot: string): RunRecord {
  const workDir = join(workRoot, run.id);
  if (existsSync(workDir)) {
    throw new Error(`Work directory already exists: ${workDir}; give an empty --work directory`);
  }
  prepareWorkDir(workDir, run.setup);
  const before = new Set(listFiles(workDir));

  const result = spawnSync(
    process.execPath,
    ["--import", import.meta.resolve("tsx"), scriptPath, "--run-cli", ...run.args],
    {
      cwd: join(workDir, run.cwd),
      encoding: "utf8",
      env: { ...process.env, TZ: "UTC", LANG: "C", NO_COLOR: "1" },
    },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.stderr.write(`[${run.id}] exit ${String(result.status)}\n${result.stderr}`);
  }

  const files: WrittenFile[] = [];
  const after = listFiles(workDir);
  for (const path of after) {
    const stat = statSync(join(workDir, path));
    if (stat.mtimeMs <= INPUT_MTIME_SECONDS * 1000 + 1000) continue;
    const content = readFileSync(join(workDir, path));
    files.push({
      path,
      bytes: content.length,
      sha256: sha256(content),
      mode: (stat.mode & 0o777).toString(8),
    });
    const target = join(outRoot, "runs", run.id, path);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(workDir, path), target);
  }
  const afterSet = new Set(after);
  const deleted = [...before].filter((path) => !afterSet.has(path)).sort();

  return { id: run.id, route: run.route, cwd: run.cwd, args: run.args, exitCode: result.status ?? -1, files, deleted };
}

/** Values in the baseline that vary between executions or between machines. */
function findVolatileValues(records: RunRecord[], outRoot: string, workRoot: string): VolatileFinding[] {
  const patterns: Array<{ kind: VolatileFinding["kind"]; re: RegExp }> = [
    { kind: "work-path", re: new RegExp(workRoot.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g") },
    { kind: "iso-timestamp", re: /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?/g },
    { kind: "uuid", re: /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g },
  ];
  const findings: VolatileFinding[] = [];
  for (const record of records) {
    for (const file of record.files) {
      const text = readFileSync(join(outRoot, "runs", record.id, file.path), "utf8");
      for (const { kind, re } of patterns) {
        const count = (text.match(re) ?? []).length;
        if (count > 0) findings.push({ run: record.id, path: file.path, kind, count });
      }
    }
  }
  return findings;
}

function main(): void {
  const args = process.argv.slice(2);
  const option = (name: string): string => {
    const index = args.indexOf(name);
    const value = index >= 0 ? args[index + 1] : undefined;
    if (!value) throw new Error(`Usage: tsx scripts/render-baseline.ts --out <dir> --work <dir> (missing ${name})`);
    return resolve(value);
  };
  const outRoot = option("--out");
  const workRoot = option("--work");
  if (existsSync(join(outRoot, "manifest.json"))) {
    throw new Error(`Output directory already holds a baseline: ${outRoot}`);
  }
  mkdirSync(outRoot, { recursive: true });

  const records = RUNS.map((run) => executeRun(run, workRoot, outRoot));
  const manifest = {
    frozenClock: FROZEN_CLOCK,
    runs: records,
    volatileValues: findVolatileValues(records, outRoot, workRoot),
  };
  writeFileSync(join(outRoot, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  const fileCount = records.reduce((sum, record) => sum + record.files.length, 0);
  process.stdout.write(`Baseline: ${records.length} runs, ${fileCount} files -> ${outRoot}\n`);
}

if (process.argv[2] === "--run-cli") {
  await runCli(process.argv.slice(3));
} else {
  main();
}
