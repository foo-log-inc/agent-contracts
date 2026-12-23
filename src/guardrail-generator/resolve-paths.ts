import { BindingPath } from "../generated/behaviors/foo.log.contracts.agent.binding-path@1.0.0.js";
import type { GenerateDiagnostic } from "./types.js";

export interface PathResolveResult {
  resolved: string;
  diagnostics: GenerateDiagnostic[];
}

export function resolveBindingTargetPath(
  target: string,
  paths: Record<string, string>,
  bindingSoftware: string,
): PathResolveResult {
  const parts = target.split(/\{(\w+)\}/g).map((part, i) =>
    i % 2 === 0 ? { text: part } : {
      text: `{${part}}`,
      variable: part,
      value: Object.hasOwn(paths, part) ? paths[part] : undefined,
    },
  );
  return BindingPath.resolve({ software: bindingSoftware, target, parts }) as PathResolveResult;
}
