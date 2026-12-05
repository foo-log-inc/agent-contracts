import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderAssetsModule } from "../scripts/generate-render-assets.js";

describe("render-assets: the embedded Renderer Contracts and templates match the sources", () => {
  it("src/generated/render-assets/index.ts is what scripts/generate-render-assets.ts generates from renderers/ and templates/", () => {
    const committed = readFileSync(join(__dirname, "..", "src", "generated", "render-assets", "index.ts"), "utf8");
    expect(committed).toBe(renderAssetsModule());
  });
});
