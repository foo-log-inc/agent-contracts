import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const CONTRACTS_DIR = resolve(__dirname, "..", "..", "contracts");

/** The text of each file of contracts/ (the YAML files and the TypeScript sources of the Contracts), by its path from the repository root. */
export function contractTexts(): Readonly<Record<string, string>> {
  return Object.fromEntries(
    readdirSync(CONTRACTS_DIR)
      .filter((name) => name.endsWith(".yaml") || name.endsWith(".ts"))
      .sort()
      .map((name) => [`contracts/${name}`, readFileSync(join(CONTRACTS_DIR, name), "utf8")]),
  );
}
