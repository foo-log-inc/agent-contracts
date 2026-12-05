/**
 * Generates the Behaviors of the Contracts (contracts/) into src/generated/behaviors/, so that a run of
 * `validate` executes them without `typescript` and without the generator of behavior-contracts
 * (src/ssot/index.ts passes them as `RuntimeOptions.behaviors`).
 *
 * Usage: tsx scripts/compile-behaviors.ts [--check]
 *   (no option)  write src/generated/behaviors/
 *   --check      write nothing; exit 1 when a file differs from what the Contracts generate, is missing, or is no longer generated
 */
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compileBehaviors, directorySource } from "ssot-contracts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");

const source = directorySource(root, { config: { contracts: ["contracts"], instances: [] } });
const { files } = await compileBehaviors(source, { out: "src/generated/behaviors", check });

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
