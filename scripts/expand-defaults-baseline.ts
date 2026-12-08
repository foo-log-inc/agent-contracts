/**
 * Records the output of `resolve --expand-defaults --format json` for every DSL input of the diagnostics baseline.
 *
 * Usage: tsx scripts/expand-defaults-baseline.ts --out <file> [--src <directory>]
 *
 * The inputs are those of scripts/diagnostics-baseline.ts (kinds dsl and team). --src names the directory whose code is
 * run (default: this repository). The baseline is recorded once from an extracted copy of the commit before the zod
 * schemas were replaced by the Contracts (the defaults were then those of the zod schemas); the test runs the script on
 * the working tree and compares the standard output byte for byte. The inputs are always read from this repository.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { captured, FIXTURE_DIR, listInputs, loadCode, repoRoot, type CliOptions } from "./diagnostics-baseline.js";

export interface ExpandDefaultsEntry {
  input: string;
  exitCode: number;
  stdout: string;
}

export interface ExpandDefaultsBaseline {
  entries: ExpandDefaultsEntry[];
}

export async function runAll(src: string): Promise<ExpandDefaultsBaseline> {
  const code = await loadCode(src);
  const roots = [...new Set([repoRoot, resolve(src)])];
  const normalize = (text: string): string => roots.reduce((acc, root) => acc.split(root).join("<root>"), text);
  process.chdir(FIXTURE_DIR);

  const entries: ExpandDefaultsEntry[] = [];
  for (const input of listInputs()) {
    if (input.kind !== "dsl" && input.kind !== "team") continue;
    const abs = join(repoRoot, input.path);
    const options: CliOptions = { format: "json", expandDefaults: true };
    let dir: string | undefined = abs;
    if (input.kind === "team") {
      options.config = abs;
      options.team = input.team;
      dir = undefined;
    } else if (input.config) {
      options.config = join(repoRoot, input.config);
    }
    const result = await captured(() => code.handlers.resolve(dir, options, {}));
    entries.push({ input: input.id, exitCode: result.exitCode, stdout: normalize(result.stdout) });
  }
  return { entries };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const value = (name: string): string | undefined => {
    const at = args.indexOf(name);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const out = value("--out");
  if (!out) throw new Error("Usage: tsx scripts/expand-defaults-baseline.ts --out <file> [--src <directory>]");
  const baseline = await runAll(resolve(value("--src") ?? repoRoot));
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
