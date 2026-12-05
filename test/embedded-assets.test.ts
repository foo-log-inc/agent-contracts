import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { embeddedAssetsModule } from "../scripts/generate-embedded-assets.js";
import { CONTRACTS } from "../src/generated/embedded-assets/index.js";

describe("embedded-assets: the embedded Contracts, Renderer Contracts and templates match the sources", () => {
  it("src/generated/embedded-assets/index.ts is what scripts/generate-embedded-assets.ts generates from contracts/, renderers/ and templates/", () => {
    const committed = readFileSync(join(__dirname, "..", "src", "generated", "embedded-assets", "index.ts"), "utf8");
    expect(committed).toBe(embeddedAssetsModule());
  });

  it("every Contract file and the binding of contracts/ are embedded", () => {
    expect(Object.keys(CONTRACTS)).toContain("contracts/ssot.config.yaml");
    expect(Object.keys(CONTRACTS)).toContain("contracts/common.yaml");
    expect(Object.keys(CONTRACTS).filter((p) => p.endsWith(".contract.yaml")).length).toBeGreaterThanOrEqual(23);
  });
});
