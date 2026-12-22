import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { embeddedAssetsModule } from "../scripts/generate-embedded-assets.js";
import { documents } from "../src/generated/behaviors/documents.js";
import { CONTRACT_SOURCES, TEMPLATES } from "../src/generated/embedded-assets/index.js";
import { contractTexts } from "./support/contract-texts.js";

const ROOT = join(__dirname, "..");

describe("embedded-assets: the embedded Contracts, Renderer Contracts and templates match the sources", () => {
  it("src/generated/embedded-assets/index.ts is what scripts/generate-embedded-assets.ts generates from contracts/*.ts and templates/", () => {
    const committed = readFileSync(join(ROOT, "src", "generated", "embedded-assets", "index.ts"), "utf8");
    expect(committed).toBe(embeddedAssetsModule());
  });

  it("every file of contracts/, renderers/ and templates/ is embedded, the YAML files as the values they parse to", () => {
    const texts = contractTexts();
    const yamlFiles = Object.keys(texts).filter((p) => p.endsWith(".yaml"));
    expect(yamlFiles.filter((p) => p.endsWith(".contract.yaml")).length).toBeGreaterThanOrEqual(23);
    for (const path of yamlFiles) expect(documents[path], path).toEqual(parse(texts[path]!));
    expect(Object.keys(CONTRACT_SOURCES).sort()).toEqual(Object.keys(texts).filter((p) => p.endsWith(".ts")).sort());
    const renderers = readdirSync(join(ROOT, "renderers")).filter((n) => n.endsWith(".yaml")).map((n) => `renderers/${n}`);
    expect(Object.keys(documents).filter((p) => p.startsWith("renderers/")).sort()).toEqual(renderers.sort());
    expect(Object.keys(TEMPLATES).sort()).toEqual(readdirSync(join(ROOT, "templates")).filter((n) => n.endsWith(".hbs")).map((n) => `templates/${n}`).sort());
  });
});
