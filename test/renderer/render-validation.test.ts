import { describe, it, expect } from "vitest";
import { parse } from "yaml";
import { RenderError, validateSchema, type RendererContract } from "ssot-contracts/render";
import { RENDERER_CONTRACTS } from "../../src/generated/embedded-assets/index.js";
import { renderText, RENDERERS, type RendererId } from "../../src/render-runtime/index.js";

/**
 * The Render Runtime of agent-contracts validates the inputs (and the Renderer Contracts and the Engine configurations) with the
 * default validation of ssot-contracts: `validateSchema` of ssot-contracts/render, the JSON Schema processor that `validate`
 * judges the Instances with. A render of an input that does not satisfy the input Schema fails with the violations it reports.
 */
const contracts = Object.values(RENDERER_CONTRACTS).map((text) => parse(text) as RendererContract);

function contractOf(id: RendererId): RendererContract {
  const contract = contracts.find((c) => c.id === id);
  if (contract === undefined) throw new Error(`No Renderer Contract ${id}`);
  return contract;
}

function failureOf(render: () => unknown): unknown {
  try {
    render();
  } catch (error) {
    return error;
  }
  throw new Error("the render did not fail");
}

describe("the validation of the Render Runtime", () => {
  it.each<[RendererId, unknown]>([
    [RENDERERS.builtinRecorder, { emitCmd: 1, eventNames: ["a", 2] }],
    [RENDERERS.builtinGitHook, { events: [{ name: "pre-commit" }, "post-commit"] }],
  ])("%s: an input that does not satisfy the input Schema fails with the violations of the validation of ssot-contracts", (id, input) => {
    const error = failureOf(() => renderText(id, input));
    expect(error).toBeInstanceOf(RenderError);
    expect((error as RenderError).code).toBe("INVALID_INPUT");
    const expected = validateSchema(contractOf(id).input as Record<string, unknown>, input);
    expect(expected.length).toBeGreaterThan(0);
    expect((error as RenderError).issues).toEqual(expected);
  });
});
