import { cpSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..", "..");

/** The bin of the package (package.json), relative to the package root: the file that `agent-contracts` runs. */
export const BIN: string = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { bin: Record<string, string> }).bin["agent-contracts"];

/**
 * Copies the CLI that the package installs into `dir`: the bin and dist/bundle/ (the CLI and the chunks it loads), at the
 * same places relative to each other as in the package. Returns the path of the bin in `dir`.
 */
export function copyCli(dir: string): string {
  cpSync(join(ROOT, "dist", "bundle"), join(dir, "dist", "bundle"), { recursive: true });
  cpSync(join(ROOT, BIN), join(dir, BIN));
  return join(dir, BIN);
}
