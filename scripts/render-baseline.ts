/**
 * Generates the baseline of every output route of the generators.
 *
 * Usage: tsx scripts/render-baseline.ts --out <dir> --work <dir>
 *
 * For each run in RUNS, the script copies sample/ and test/fixtures/ into a fresh
 * directory below <work>, runs the CLI handlers in a child process with a frozen clock,
 * and copies every file the run wrote into <out>/runs/<run id>/. <out>/manifest.json
 * lists the commands, their exit codes, the written files (path, size, SHA-256, mode),
 * the deleted files, and the values that vary between executions.
 *
 * The inputs of the runs are sample/, test/fixtures/, and test/fixtures/render-baseline/inputs/
 * (synthetic inputs for the routes the other two do not reach). The baseline itself
 * (test/fixtures/render-baseline/runs and manifest.json) is not copied into a work directory.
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

/** The baseline itself, relative to the repository root; it is never an input. */
const BASELINE_DIR = "test/fixtures/render-baseline";
const BASELINE_OUTPUTS = [join(repoRoot, BASELINE_DIR, "runs"), join(repoRoot, BASELINE_DIR, "manifest.json")];

type Route = "templates" | "guardrails" | "interface" | "audit" | "all";

interface Run {
  /** Directory name of the run in the baseline */
  id: string;
  /** Output route the run exercises */
  route: Route;
  /** Working directory of the CLI, relative to the work directory */
  cwd: string;
  /** CLI invocations, run in order in the same work directory */
  commands: string[][];
  /** Files written into the work directory before the run, keyed by path relative to the work directory */
  setup?: Record<string, string>;
  /** Also keep the standard output of the last command as __stdout.txt */
  captureStdout?: boolean;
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

/** A single-team configuration without interface_output: the interface goes to the default file name. */
const SYNTHETIC_INTERFACE_DEFAULT_OUTPUT = ["dsl: ./backend-team.yaml", ""].join("\n");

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

/**
 * test/fixtures/full/agent-contracts.yaml without its `extends`: the base package it names is not
 * installed, and the file is the only input whose workflow and policies sections hold entries.
 */
const FULL_WITHOUT_EXTENDS = readFileSync(join(repoRoot, "test/fixtures/full/agent-contracts.yaml"), "utf8").replace(
  /^extends:.*\n/m,
  "",
);

const SAMPLE_CONFIG = "agent-contracts.config.yaml";
const MULTI_TEAM_CONFIG = "config.yaml";
const RULES_CONFIG = "rules-config.yaml";
const TEAM_RENDERS_CONFIG = "team-renders-config.yaml";

/**
 * sample/multi-team/rules-config.yaml with the file of its render target named claude-md.md instead of CLAUDE.md. The
 * baseline holds the files that a run writes, and a file named CLAUDE.md in the repository is read by Claude Code as
 * instructions (and the container that runs the tests does not let a file of that name be created in the repository).
 */
const RULES_CONFIG_TEXT = readFileSync(join(repoRoot, "sample/multi-team", RULES_CONFIG), "utf8");
const SYNTHETIC_RULES_TEMPLATES = RULES_CONFIG_TEXT.replace("/{system.id}/CLAUDE.md\n", "/{system.id}/claude-md.md\n");
if (SYNTHETIC_RULES_TEMPLATES === RULES_CONFIG_TEXT) throw new Error(`sample/multi-team/${RULES_CONFIG} has no render target output ./out/{system.id}/CLAUDE.md`);
const INPUTS = "test/fixtures/render-baseline/inputs";

const AUDIT_TYPES = ["render", "dsl", "prompt", "extensions", "all"] as const;

/** Every run, in execution order. */
const RUNS: Run[] = [
  // templates: the render targets of the configuration (renderTargets)
  { id: "templates-sample", route: "templates", cwd: "sample", commands: [["generate", "templates", "-c", SAMPLE_CONFIG]] },
  { id: "templates-minimal", route: "templates", cwd: "test/fixtures/minimal", commands: [["generate", "templates", "-c", "agent-contracts.config.yaml"]] },
  { id: "templates-with-bindings", route: "templates", cwd: "test/fixtures/with-bindings", commands: [["generate", "templates", "-c", "agent-contracts.config.yaml"]] },
  {
    id: "templates-sample-tool-script",
    route: "templates",
    cwd: "sample",
    commands: [["generate", "templates", "-c", "synthetic.config.yaml"]],
    setup: { "sample/synthetic.config.yaml": SYNTHETIC_SAMPLE_TOOL_SCRIPT },
  },
  {
    id: "templates-minimal-navigation-index",
    route: "templates",
    cwd: "test/fixtures/minimal",
    commands: [["generate", "templates", "-c", "synthetic.config.yaml"]],
    setup: { "test/fixtures/minimal/synthetic.config.yaml": SYNTHETIC_MINIMAL_NAVIGATION_INDEX },
  },
  {
    id: "templates-sample-guardrail-matrix",
    route: "templates",
    cwd: "sample",
    commands: [["generate", "templates", "-c", "synthetic.config.yaml"]],
    setup: { "sample/synthetic.config.yaml": SYNTHETIC_SAMPLE_GUARDRAIL_MATRIX },
  },
  // guardrails: generateGuardrails
  { id: "guardrails-sample", route: "guardrails", cwd: "sample", commands: [["generate", "guardrails", "-c", SAMPLE_CONFIG]] },
  // interface: generateInterface
  { id: "interface-multi-team-yaml", route: "interface", cwd: "sample/multi-team", commands: [["generate", "interface", "-c", MULTI_TEAM_CONFIG, "--team", "backend"]] },
  { id: "interface-multi-team-json", route: "interface", cwd: "sample/multi-team", commands: [["generate", "interface", "-c", MULTI_TEAM_CONFIG, "--team", "backend", "--format", "json"]] },
  {
    id: "interface-default-output-yaml",
    route: "interface",
    cwd: "sample/multi-team",
    commands: [["generate", "interface", "-c", "synthetic.config.yaml"]],
    setup: { "sample/multi-team/synthetic.config.yaml": SYNTHETIC_INTERFACE_DEFAULT_OUTPUT },
  },
  {
    id: "interface-default-output-json",
    route: "interface",
    cwd: "sample/multi-team",
    commands: [["generate", "interface", "-c", "synthetic.config.yaml", "--format", "json"]],
    setup: { "sample/multi-team/synthetic.config.yaml": SYNTHETIC_INTERFACE_DEFAULT_OUTPUT },
  },
  // audit: the report written by --output (the prompt is shown instead of calling a model)
  ...AUDIT_TYPES.map<Run>((type) => ({
    id: `audit-sample-${type}`,
    route: "audit",
    cwd: "sample",
    commands: [["audit", type, "--show-prompt", "-c", SAMPLE_CONFIG, "-o", `./audit-${type}.txt`]],
  })),
  { id: "audit-multi-team-all", route: "audit", cwd: "sample/multi-team", commands: [["audit", "all", "--show-prompt", "-c", MULTI_TEAM_CONFIG, "-o", "./audit-all.txt"]] },
  // the formatter of the audit report (text, markdown, json) for fixed results; the pseudo command runs no CLI handler
  { id: "audit-format", route: "audit", cwd: ".", commands: [["@format-audit"]] },
  // synthetic inputs (test/fixtures/render-baseline/inputs): routes and conditions the inputs above do not reach
  {
    id: "contexts-full",
    route: "templates",
    cwd: `${INPUTS}/contexts`,
    commands: [["generate", "templates", "-c", "config-full.yaml"]],
    setup: { [`${INPUTS}/contexts/dsl-full.yaml`]: FULL_WITHOUT_EXTENDS },
  },
  { id: "contexts-sample", route: "templates", cwd: `${INPUTS}/contexts`, commands: [["generate", "templates", "-c", "config-sample.yaml"]] },
  { id: "templates-special-chars", route: "templates", cwd: `${INPUTS}/special-chars`, commands: [["generate", "templates", "-c", "config.yaml"]] },
  { id: "guardrails-builtin", route: "guardrails", cwd: `${INPUTS}/guardrails-builtin`, commands: [["generate", "guardrails", "-c", "config.yaml"]] },
  { id: "guardrails-renders", route: "guardrails", cwd: `${INPUTS}/guardrails-renders`, commands: [["generate", "guardrails", "-c", "config.yaml"]] },
  { id: "guardrails-patch", route: "guardrails", cwd: `${INPUTS}/guardrails-patch`, commands: [["generate", "guardrails", "-c", "config.yaml"]] },
  { id: "skip-empty", route: "all", cwd: `${INPUTS}/skip-empty`, commands: [["generate", "-c", "config.yaml"]] },
  // drift check and dry run
  {
    id: "check-no-drift",
    route: "templates",
    cwd: "sample",
    commands: [
      ["generate", "templates", "-c", SAMPLE_CONFIG],
      ["generate", "templates", "-c", SAMPLE_CONFIG, "--check"],
    ],
  },
  { id: "check-drift", route: "templates", cwd: "sample", commands: [["generate", "templates", "-c", SAMPLE_CONFIG, "--check"]] },
  { id: "dry-run-templates", route: "templates", cwd: "sample", commands: [["generate", "templates", "-c", SAMPLE_CONFIG, "--dry-run"]] },
  { id: "dry-run-guardrails", route: "guardrails", cwd: "sample", commands: [["generate", "guardrails", "-c", SAMPLE_CONFIG, "--dry-run"]] },
  {
    id: "dry-run-interface",
    route: "interface",
    cwd: "sample/multi-team",
    commands: [["generate", "interface", "-c", MULTI_TEAM_CONFIG, "--team", "backend", "--dry-run", "--quiet"]],
    captureStdout: true,
  },
  // the rules of the team: the document of the rules of each team (the helper ruleDocuments) and the rules that the interface exposes
  {
    id: "templates-rules",
    route: "templates",
    cwd: "sample/multi-team",
    commands: [["generate", "templates", "-c", "synthetic.config.yaml"]],
    setup: { "sample/multi-team/synthetic.config.yaml": SYNTHETIC_RULES_TEMPLATES },
  },
  { id: "interface-rules-yaml", route: "interface", cwd: "sample/multi-team", commands: [["generate", "interface", "-c", RULES_CONFIG, "--team", "ops"]] },
  { id: "interface-rules-json", route: "interface", cwd: "sample/multi-team", commands: [["generate", "interface", "-c", RULES_CONFIG, "--team", "ops", "--format", "json"]] },
  // the render targets of each team (teams.<id>.renders after those of _defaults), then check of the same configuration (no drift)
  {
    id: "templates-team-renders",
    route: "templates",
    cwd: "sample/multi-team",
    commands: [
      ["generate", "templates", "-c", TEAM_RENDERS_CONFIG],
      ["check", "-c", TEAM_RENDERS_CONFIG],
    ],
  },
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
  route: Route;
  cwd: string;
  commands: string[][];
  exitCodes: number[];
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

/** The audit results of the formatter runs: every shape of AuditRunResult that formatAuditResult(s) distinguishes. */
async function formatAuditFixtures(): Promise<void> {
  const { formatAuditResult, formatAuditResults } = await import("../src/auditor/formatter.js");
  type Result = Parameters<typeof formatAuditResult>[0];
  const base = { raw: "", prompt: "", showPrompt: false, followUpsUsed: 0, retriesUsed: 0 };
  const cases: Record<string, Result> = {
    "full": {
      ...base,
      taskId: "audit-dsl-completeness",
      auditType: "render",
      status: "success",
      followUpsUsed: 2,
      retriesUsed: 1,
      data: {
        total_dimensions: 19,
        pass_count: 14,
        miss_count: 3,
        partial_count: 2,
        critical_gaps: [
          { dimension: "constraints", agent: "implementer", gap_type: "template_gap", severity: "critical" },
          { dimension: "handoff <payload> & \"schema\"", gap_type: "dsl_gap", severity: "warning" },
          {},
        ],
        recommendations: [
          { priority: "P0", description: "Add constraint rendering | table cell", fix_type: "template_fix" },
          { description: "Escape & <b>bold</b> 'quotes'" },
          {},
        ],
      },
    },
    "plain": {
      ...base,
      taskId: "audit-prompt",
      auditType: "prompt",
      status: "success",
      data: { total_dimensions: 5, pass_count: 5, miss_count: 0 },
    },
    "error": { ...base, taskId: "audit-extensions", auditType: "extensions", status: "error", errorMessage: "adapter \"openai\" is not installed", data: null },
    "no-data": { ...base, taskId: "audit-dsl", auditType: "dsl", status: "validation_error", data: null },
    "escalation": { ...base, taskId: "audit-render", auditType: "render", status: "escalation", data: null, retriesUsed: 3 },
  };
  const outDir = join(process.cwd(), "out", "audit-format");
  mkdirSync(outDir, { recursive: true });
  const formats = ["text", "markdown", "json"] as const;
  for (const [name, result] of Object.entries(cases)) {
    for (const format of formats) {
      writeFileSync(join(outDir, `${name}.${format}.txt`), formatAuditResult(result, format), "utf8");
    }
  }
  for (const format of formats) {
    writeFileSync(join(outDir, `results.${format}.txt`), formatAuditResults(Object.values(cases), format), "utf8");
  }
}

/** The statements of src/cli/cli.ts, which cannot run from the source tree (it reads ../package.json relative to src/cli). */
async function runCli(args: string[]): Promise<void> {
  // The mode of a written file is recorded in the baseline: fix the umask so that it does not depend on the environment.
  process.umask(0o022);
  if (args[0] === "@format-audit") {
    await formatAuditFixtures();
    process.exit();
  }
  if (process.env["AGC_BASELINE_REAL_CLOCK"] !== "1") freezeClock();
  const { createProgram } = await import("../src/generated/cli-contract/program.js");
  const { handlers } = await import("../src/cli/handlers.js");
  const pkg = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as { version: string };
  const program = createProgram(handlers, pkg.version);
  await program.parse(["node", "agent-contracts", ...args]);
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
    cpSync(join(repoRoot, tree), join(workDir, tree), {
      recursive: true,
      filter: (source) => !BASELINE_OUTPUTS.includes(source),
    });
  }
  for (const [path, content] of Object.entries(setup ?? {})) {
    mkdirSync(dirname(join(workDir, path)), { recursive: true });
    writeFileSync(join(workDir, path), content, "utf8");
  }
  for (const file of listFiles(workDir)) {
    utimesSync(join(workDir, file), INPUT_MTIME_SECONDS, INPUT_MTIME_SECONDS);
  }
}

function describeFile(path: string, content: Buffer, mode: number): WrittenFile {
  return { path, bytes: content.length, sha256: sha256(content), mode: (mode & 0o777).toString(8) };
}

function executeRun(run: Run, workRoot: string, outRoot: string): RunRecord {
  const workDir = join(workRoot, run.id);
  if (existsSync(workDir)) {
    throw new Error(`Work directory already exists: ${workDir}; give an empty --work directory`);
  }
  prepareWorkDir(workDir, run.setup);
  const before = new Set(listFiles(workDir));

  const exitCodes: number[] = [];
  let lastStdout = "";
  for (const args of run.commands) {
    const result = spawnSync(
      process.execPath,
      ["--import", import.meta.resolve("tsx"), scriptPath, "--run-cli", ...args],
      {
        cwd: join(workDir, run.cwd),
        encoding: "utf8",
        env: { ...process.env, TZ: "UTC", LANG: "C", NO_COLOR: "1" },
      },
    );
    if (result.error) throw result.error;
    if (result.status !== 0) {
      process.stderr.write(`[${run.id}] ${args.join(" ")}: exit ${String(result.status)}\n${result.stderr}`);
    }
    exitCodes.push(result.status ?? -1);
    lastStdout = result.stdout;
  }

  const files: WrittenFile[] = [];
  const after = listFiles(workDir);
  for (const path of after) {
    const stat = statSync(join(workDir, path));
    if (stat.mtimeMs <= INPUT_MTIME_SECONDS * 1000 + 1000) continue;
    files.push(describeFile(path, readFileSync(join(workDir, path)), stat.mode));
    const target = join(outRoot, "runs", run.id, path);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(workDir, path), target);
  }
  if (run.captureStdout) {
    const content = Buffer.from(lastStdout, "utf8");
    const target = join(outRoot, "runs", run.id, "__stdout.txt");
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
    files.push(describeFile("__stdout.txt", content, 0o644));
  }
  const afterSet = new Set(after);
  const deleted = [...before].filter((path) => !afterSet.has(path)).sort();

  return { id: run.id, route: run.route, cwd: run.cwd, commands: run.commands, exitCodes, files, deleted };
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
