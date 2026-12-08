import type { Dsl } from "../../src/types.js";
import { driftFiles, madeFiles, renderTargets, type RenderTargetRun, type RenderTargetsOptions } from "../../src/ssot/config.js";

/** The files that the render targets `targets` of `dsl` make (renderTargets of src/ssot/config.ts): written, or with `dryRun` that would be written. */
export async function renderFiles(dsl: Dsl, targets: readonly RenderTargetRun[], options: RenderTargetsOptions = {}): Promise<string[]> {
  return madeFiles(await renderTargets(dsl, targets, options));
}

/** The files that differ from the render of the render targets `targets` of `dsl` (renderTargets with `check`): changed, missing, or existing for an empty output of a target with `skip_empty`. */
export async function driftOf(dsl: Dsl, targets: readonly RenderTargetRun[], options: RenderTargetsOptions = {}): Promise<string[]> {
  return driftFiles(await renderTargets(dsl, targets, { ...options, check: true }));
}
