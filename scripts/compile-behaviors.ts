/**
 * Generates into src/generated/behaviors/, with `compileBehaviors` of ssot-contracts, the Behaviors of the Contracts
 * (contracts/), which src/ssot/ runs without `typescript`, and documents.js: the documents of the Contracts, of
 * contracts/ssot.config.yaml and of the Renderer Contracts (renderers/*.yaml), parsed at build time, and the
 * resolutions of the Contracts. A run mounts them (src/ssot/source.ts, src/render-runtime/index.ts), so that it parses
 * no YAML and resolves no Contract to start.
 *
 * contracts/ssot.config.yaml is the one configuration of this generation and of a run. The CLI
 * `ssot-contracts compile-behaviors` reads the configuration at the root directory only (ssot.config.yaml), so this
 * script mounts the file at that path of a source of the repository root.
 *
 * Usage: tsx scripts/compile-behaviors.ts [--check]
 *   (no option)  write src/generated/behaviors/
 *   --check      write nothing; exit 1 when a file differs from what the Contracts generate, is missing, or is no longer generated
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compileBehaviors, directorySource } from "ssot-contracts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = "src/generated/behaviors";

/** Generates src/generated/behaviors/ (with `check`, writes nothing and reports the files that differ as `drift`). */
export async function compileContracts(check: boolean): ReturnType<typeof compileBehaviors> {
  const source = directorySource(root, { mounts: { "ssot.config.yaml": { file: readFileSync(join(root, "contracts", "ssot.config.yaml"), "utf8") } } });
  return compileBehaviors(source, { out: OUT, embed: ["contracts/ssot.config.yaml", "renderers/*.yaml"], check });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes("--check");
  const { files } = await compileContracts(check);
  const drift = files.filter((f) => f.status === "drift");
  if (check) {
    if (drift.length > 0) {
      process.stderr.write(`${OUT}/ is out of date (${drift.map((f) => f.path).join(", ")}). Run: npm run behaviors:compile\n`);
      process.exit(1);
    }
    process.stdout.write(`${files.length} files of ${OUT}/ match the Contracts\n`);
  } else {
    process.stdout.write(`${files.filter((f) => f.status === "written").length} of ${files.length} files of ${OUT}/ written\n`);
  }
}
