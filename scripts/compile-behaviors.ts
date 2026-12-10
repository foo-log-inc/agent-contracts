/**
 * Generates the Behaviors of the Contracts (contracts/) into src/generated/behaviors/, so that a run of
 * `validate` executes them without `typescript` and without the generator of behavior-contracts
 * (src/ssot/index.ts passes them as `RuntimeOptions.behaviors`), and documents.js: the parsed documents of the
 * Contracts, of contracts/ssot.config.yaml and of the Renderer Contracts (renderers/*.yaml), and the resolutions of the
 * Contracts, which a run reads instead of parsing the YAML and resolving the Contracts again (src/ssot/source.ts,
 * src/render-runtime/index.ts), and the templates of the Renderer Contracts precompiled (read relative to the file of the
 * Renderer Contract), which a run takes instead of compiling them (src/render-runtime/index.ts, src/ssot/index.ts).
 *
 * Usage: tsx scripts/compile-behaviors.ts [--check]
 *   (no option)  write src/generated/behaviors/
 *   --check      write nothing; exit 1 when a file differs from what the Contracts generate, is missing, or is no longer generated
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compileBehaviors, directorySource } from "ssot-contracts";
import { parse } from "yaml";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Runs compile-behaviors on contracts/ (with `check`, writes nothing and reports a file that differs as `drift`). */
export function compileContracts(check: boolean): ReturnType<typeof compileBehaviors> {
  // The bindings of contracts/ssot.config.yaml: the members that they add to the Instances (`members`) are members of
  // `self` and of the referenced values of the Behaviors, and a part of the summary of their inputs, as in a run.
  const config = parse(readFileSync(join(root, "contracts", "ssot.config.yaml"), "utf8")) as Record<string, unknown>;
  return compileBehaviors(directorySource(root, { config: config as never }), {
    out: "src/generated/behaviors",
    documents: true,
    embed: ["contracts/ssot.config.yaml", "renderers/*.yaml"],
    check,
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes("--check");
  const { files } = await compileContracts(check);
  const drift = files.filter((f) => f.status === "drift");
  if (check) {
    if (drift.length > 0) {
      process.stderr.write(`src/generated/behaviors/ is out of date (${drift.map((f) => f.path).join(", ")}). Run: npm run behaviors:compile\n`);
      process.exit(1);
    }
    process.stdout.write(`${files.length} files of src/generated/behaviors/ match the Contracts\n`);
  } else {
    process.stdout.write(`${files.filter((f) => f.status === "written").length} of ${files.length} files of src/generated/behaviors/ written\n`);
  }
}
