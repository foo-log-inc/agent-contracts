#!/usr/bin/env node
// Prints a markdown table of the CPU time that one run of the agent-contracts CLI takes: the bundle of the working tree
// (the bin of package.json, built by `npm run bundle:min`) and published versions of the package.
// The table is for the person who releases a version (the body of the release pull request); the script does not judge the
// times. It exits 0 whatever they are, and 1 only when it cannot measure: a version that the registry does not give, a
// missing bundle of the working tree, a run that reports no CPU time.
//
//   npm run perf:compare                          the latest published version and 0.35.19, 11 runs each
//   npm run perf:compare -- --runs 15 0.36.1      the versions given, 15 runs each
//
// The commands --version, validate, generate and check run in a copy of sample/ (the DSL, the configuration, the binding
// files and the templates that the tests read), one copy for each side, since generate writes its outputs there. A round
// runs every side once, in an order that turns by one each round; one round before the counted ones is not counted. Every
// run is a new process, and its time is the user + system CPU time that the process reports when it exits. The working
// tree is measured twice: without the compile cache of Node.js (NODE_DISABLE_COMPILE_CACHE=1, as a first run or a place
// where the cache cannot be written) and with it. Each side has its own cache directory (XDG_CACHE_HOME, under which the
// bin keeps its compile cache and removes those of other builds) in the temporary directory, which the uncounted round
// fills. Everything the script fetches or writes is in one directory below the temporary directory of the system, which
// is removed when the script ends.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { loadavg, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** The input of every run: sample/ of the repository, which the tests read (test/fixtures/diagnostics/manifest.json). */
const INPUT = "sample";
/** The versions without arguments: the latest published one, and the last one before the CLI moved to ssot-contracts (0.36.0). */
const DEFAULT_VERSIONS = ["latest", "0.35.19"];
const COMMANDS = [["--version"], ["validate"], ["generate"], ["check"]];
/** The bin of a package (its package.json, at `root`), relative to `root`. */
const binOf = (root) => JSON.parse(readFileSync(join(root, "package.json"), "utf-8")).bin["agent-contracts"];
const BUNDLE = binOf(ROOT);
const USAGE = "usage: node scripts/perf-compare.mjs [--runs <n>] [<version>...]";

/** A reason the script cannot measure. */
class CannotMeasure extends Error {}

function argsOf(argv) {
  let runs = 11;
  const versions = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--runs") {
      const value = argv[++i];
      runs = Number(value);
      if (!Number.isInteger(runs) || runs < 1) throw new CannotMeasure(`--runs needs a positive integer, not '${value ?? ""}' (${USAGE})`);
    } else if (arg.startsWith("-")) {
      throw new CannotMeasure(`unknown option '${arg}' (${USAGE})`);
    } else {
      versions.push(arg);
    }
  }
  return { runs, versions: versions.length > 0 ? versions : DEFAULT_VERSIONS };
}

/** Fetches agent-contracts@<version> from the registry into `dir` and returns its version and the path of its bin. */
function fetchVersion(version, dir) {
  const target = join(dir, `pkg-${version}`);
  mkdirSync(target, { recursive: true });
  const pack = spawnSync("npm", ["pack", `agent-contracts@${version}`, "--json", "--pack-destination", target], { cwd: target, encoding: "utf-8" });
  if (pack.status !== 0) {
    const errors = pack.stderr.split("\n").filter((line) => line.startsWith("npm error"));
    throw new CannotMeasure(`cannot fetch agent-contracts@${version} from the registry: ${(errors.length > 0 ? errors : [pack.stderr.trim()]).slice(0, 2).join(" / ")}`);
  }
  const [{ filename, version: fetched }] = JSON.parse(pack.stdout);
  const untar = spawnSync("tar", ["-xzf", join(target, filename), "-C", target], { encoding: "utf-8" });
  if (untar.status !== 0) throw new CannotMeasure(`cannot extract ${filename}: ${untar.stderr.trim()}`);
  return { label: fetched, bin: join(target, "package", binOf(join(target, "package"))) };
}

/** The median of `values`. */
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function measure({ runs, versions }, dir) {
  const bundle = join(ROOT, BUNDLE);
  if (!existsSync(bundle)) throw new CannotMeasure(`${BUNDLE} is missing: run npm run bundle:min`);
  const published = [...new Map(versions.map((v) => fetchVersion(v, dir)).map((side) => [side.label, side])).values()];
  const sides = [
    ...published.map((side) => ({ ...side, env: {} })),
    { label: "head (no cache)", bin: bundle, env: { NODE_DISABLE_COMPILE_CACHE: "1" } },
    { label: "head (cache)", bin: bundle, env: {} },
  ];
  // The CPU time of the process, written to stderr when it exits (the time of the child alone, not of this script).
  const reporter = join(dir, "report-cpu.mjs");
  writeFileSync(reporter, 'process.on("exit", () => { const { user, system } = process.cpuUsage(); process.stderr.write(`\\nperf-compare-cpu-us ${user + system}\\n`); });\n');
  const inputs = sides.map((_, n) => {
    const copy = join(dir, `input-${n}`);
    cpSync(join(ROOT, INPUT), copy, { recursive: true });
    return copy;
  });
  // The environment of every run without the variables of the compile cache of the caller, so each side uses its own.
  const { NODE_COMPILE_CACHE: _cache, NODE_DISABLE_COMPILE_CACHE: _disable, ...BASE_ENV } = process.env;
  const runOnce = (n, args) => {
    const side = sides[n];
    const result = spawnSync(process.execPath, ["--import", pathToFileURL(reporter).href, side.bin, ...args], {
      cwd: inputs[n],
      env: { ...BASE_ENV, XDG_CACHE_HOME: join(dir, `cache-${n}`), ...side.env },
      encoding: "utf-8",
    });
    const reported = /perf-compare-cpu-us (\d+)/.exec(result.stderr ?? "");
    if (reported === null) throw new CannotMeasure(`${side.label} ${args.join(" ")} reported no CPU time (exit ${result.status}): ${(result.stderr || result.error?.message || "").trim().split("\n")[0]}`);
    return { ms: Number(reported[1]) / 1000, exit: result.status };
  };
  const load = [loadavg()];
  const rows = COMMANDS.map((args) => {
    const times = sides.map(() => []);
    const exits = sides.map(() => new Set());
    for (let round = 0; round <= runs; round++) {
      for (let k = 0; k < sides.length; k++) {
        const n = (round + k) % sides.length;
        const { ms, exit } = runOnce(n, args);
        exits[n].add(exit);
        if (round > 0) times[n].push(ms);
      }
    }
    return { command: args.join(" "), medians: times.map(median), exits: exits.map((set) => [...set].sort().join(",")) };
  });
  load.push(loadavg());
  return { sides, rows, load, runs };
}

function tableOf({ sides, rows, load, runs }) {
  const ms = (value) => value.toFixed(1);
  const change = (value, base) => `${value >= base ? "+" : ""}${(((value - base) / base) * 100).toFixed(0)}%`;
  const heads = sides.slice(-2);
  const bases = sides.slice(0, -2);
  const lines = [
    `CPU time of one run of the CLI (user + system, ms): the median of ${runs} runs in turns. Node.js ${process.version}; load average ${load[0].map(ms).join(" ")} → ${load[1].map(ms).join(" ")}; input ${INPUT}/.`,
    "",
    `| command | ${sides.map((s) => s.label).join(" | ")} | ${bases.map((b) => `head against ${b.label} (no cache / cache)`).join(" | ")} |`,
    `| --- | ${sides.map(() => "---:").join(" | ")} | ${bases.map(() => "---").join(" | ")} |`,
    ...rows.map(({ command, medians }) => {
      const head = medians.slice(-2);
      const against = bases.map((_, b) => `${change(head[0], medians[b])} / ${change(head[1], medians[b])}`);
      return `| ${command} | ${medians.map(ms).join(" | ")} | ${against.join(" | ")} |`;
    }),
    "",
    `Exit codes: ${rows.map(({ command, exits }) => `${command} ${sides.map((s, n) => `${s.label} ${exits[n]}`).join(", ")}`).join("; ")}.`,
    `Sides measured: ${heads.map((s) => s.label).join(", ")} (${BUNDLE}).`,
  ];
  return lines.join("\n");
}

let dir;
try {
  const args = argsOf(process.argv.slice(2));
  dir = mkdtempSync(join(tmpdir(), "agent-contracts-perf-"));
  process.stdout.write(`${tableOf(measure(args, dir))}\n`);
} catch (error) {
  if (!(error instanceof CannotMeasure)) throw error;
  process.stderr.write(`perf:compare: ${error.message}\n`);
  process.exitCode = 1;
} finally {
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
}
