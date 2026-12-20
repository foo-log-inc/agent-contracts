import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { contractTexts, embeddedAssetsModule } from "../scripts/generate-embedded-assets.js";
import { CONTRACT_DOCUMENTS, SSOT_CONFIG } from "../src/generated/embedded-assets/index.js";

describe("embedded-assets: the embedded Contracts, Renderer Contracts and templates match the sources", () => {
  it("src/generated/embedded-assets/index.ts is what scripts/generate-embedded-assets.ts generates from contracts/, renderers/ and templates/", () => {
    const committed = readFileSync(join(__dirname, "..", "src", "generated", "embedded-assets", "index.ts"), "utf8");
    expect(committed).toBe(embeddedAssetsModule());
  });

  it("every Contract file and the binding of contracts/ are embedded, the YAML files as the values they parse to", () => {
    const texts = contractTexts();
    expect(SSOT_CONFIG).toEqual(parse(texts["contracts/ssot.config.yaml"]!));
    expect(CONTRACT_DOCUMENTS["contracts/common.yaml"]).toEqual(parse(texts["contracts/common.yaml"]!));
    expect(Object.keys(CONTRACT_DOCUMENTS).filter((p) => p.endsWith(".contract.yaml")).length).toBeGreaterThanOrEqual(23);
    expect(Object.keys(CONTRACT_DOCUMENTS).sort()).toEqual(Object.keys(texts).filter((p) => p !== "contracts/ssot.config.yaml").sort());
  });
});
