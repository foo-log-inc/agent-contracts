import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..", "..");

/** The files of `directory` (relative to the repository root) by their path relative to the root, with their texts. */
function filesOf(directory: string): Readonly<Record<string, string>> {
  return Object.fromEntries(
    readdirSync(join(ROOT, directory))
      .sort()
      .map((name) => [`${directory}/${name}`, readFileSync(join(ROOT, directory, name), "utf8")]),
  );
}

/**
 * The files of contracts/ by their path relative to the repository root (`contracts/<name>`), with their texts: the
 * Contracts, contracts/common.yaml, contracts/ssot.config.yaml and the sources that a Behavior takes with `sourceRef`.
 */
export const CONTRACTS = filesOf("contracts");

/** The Renderer Contracts (renderers/*.yaml) by their path relative to the repository root, with their texts. */
export const RENDERER_CONTRACTS = filesOf("renderers");
