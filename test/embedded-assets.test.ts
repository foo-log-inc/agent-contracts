import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { embeddedAssetsModule } from "../scripts/generate-embedded-assets.js";
import { documents } from "../src/generated/behaviors/documents.js";
import { CONTRACT_TEXTS, TEMPLATES } from "../src/generated/embedded-assets/index.js";

const ROOT = join(__dirname, "..");

describe("embedded-assets: the files of the package that a run reads are carried by the build", () => {
  it("src/generated/embedded-assets/index.ts is what scripts/generate-embedded-assets.ts generates from contracts/ and templates/", () => {
    const committed = readFileSync(join(ROOT, "src", "generated", "embedded-assets", "index.ts"), "utf8");
    expect(committed).toBe(embeddedAssetsModule());
  });

  it("every file of contracts/ and renderers/ is a parsed document of documents.js or an embedded text, and every template is embedded", () => {
    const carried = (directory: string): string[] =>
      readdirSync(join(ROOT, directory))
        .map((name) => `${directory}/${name}`)
        .filter((path) => !Object.hasOwn(documents, path) && !Object.hasOwn(CONTRACT_TEXTS, path));
    expect(carried("contracts")).toEqual([]);
    expect(carried("renderers")).toEqual([]);
    expect(Object.keys(documents)).toContain("contracts/ssot.config.yaml");
    expect(Object.keys(documents)).toContain("contracts/common.yaml");
    expect(Object.keys(documents).filter((p) => p.endsWith(".contract.yaml")).length).toBeGreaterThanOrEqual(23);
    expect(Object.keys(TEMPLATES).sort()).toEqual(readdirSync(join(ROOT, "templates")).filter((n) => n.endsWith(".hbs")).map((n) => `templates/${n}`).sort());
  });
});
