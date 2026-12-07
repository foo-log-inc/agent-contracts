import { readFile, writeFile, mkdir, unlink } from "node:fs/promises";
import { dirname, win32 } from "node:path";
import type { Dsl } from "../types.js";
import type { ResolvedRenderTarget, ContextType } from "../config/types.js";
import type { LoadedBinding } from "../config/binding-loader.js";
import {
  buildPerAgentContext,
  buildSystemContext,
  buildTaskContext,
  buildArtifactContext,
  buildToolContext,
  buildValidationContext,
  buildHandoffTypeContext,
  buildWorkflowContext,
  buildPolicyContext,
  buildGuardrailContext,
  buildGuardrailPolicyContext,
} from "./context.js";
import { buildNavigationIndex } from "../navigation-index/index.js";
import { deriveDsl, type DslDerivation } from "../ssot/index.js";
import { renderTemplate } from "../render-runtime/index.js";

export interface RenderOptions {
  loadedBindings?: LoadedBinding[];
  activeGuardrailPolicy?: string;
  /** Return the output paths without writing or removing files. */
  dryRun?: boolean;
}

export function getDslSection(dsl: Dsl, context: ContextType): Record<string, unknown> {
  const sectionMap: Record<string, Record<string, unknown>> = {
    agent: dsl.agents,
    task: dsl.tasks,
    artifact: dsl.artifacts,
    tool: dsl.tools,
    validation: dsl.validations,
    handoff_type: dsl.handoff_types,
    workflow: dsl.workflow,
    policy: dsl.policies,
    guardrail: dsl.guardrails,
    guardrail_policy: dsl.guardrail_policies,
  };
  return sectionMap[context] ?? {};
}

export function filterIds(
  allIds: string[],
  include?: string[],
  exclude?: string[],
): string[] {
  if (include) return allIds.filter((id) => include.includes(id));
  if (exclude) return allIds.filter((id) => !exclude.includes(id));
  return allIds;
}

export function expandOutputPath(
  pattern: string,
  context: ContextType,
  entityId: string,
  entity?: Record<string, unknown>,
): string {
  return pattern.replace(
    new RegExp(`\\{${context}\\.([^}]+)\\}`, "g"),
    (_match, field: string) => {
      if (field === "id") return assertPathSegmentValue(entityId, _match, context, entityId);
      if (entity === undefined) return _match;
      const value = entity[field];
      return typeof value === "string" ? assertPathSegmentValue(value, _match, context, entityId) : _match;
    },
  );
}

/**
 * A path variable may select a subdirectory below the fixed part of the
 * output pattern, but must not leave it: ".." segments and absolute values
 * are rejected.
 */
function assertPathSegmentValue(
  value: string,
  variable: string,
  context: ContextType,
  entityId: string,
): string {
  if (win32.isAbsolute(value) || value.split(/[\\/]/).includes("..")) {
    throw new Error(
      `Output path variable ${variable} of ${context} "${entityId}" must not contain ".." segments or be an absolute path: "${value}"`,
    );
  }
  return value;
}

import { CONTEXT_TYPES } from "../context-types.js";

const CONTEXT_TYPE_PATTERN = new RegExp(
  `\\{(${CONTEXT_TYPES.join("|")})\\.[^}]+\\}`,
);

export function hasUnresolvedPathVars(path: string): boolean {
  return CONTEXT_TYPE_PATTERN.test(path);
}

export function buildEntityContext(
  dsl: Dsl,
  context: ContextType,
  entityId: string,
  derivation: DslDerivation,
): Record<string, unknown> {
  switch (context) {
    case "agent": {
      const agentDef = dsl.agents[entityId];
      const agentWithId = { ...agentDef, id: entityId };
      return buildPerAgentContext(dsl, agentWithId, derivation);
    }
    case "task":
      return buildTaskContext(dsl, entityId);
    case "artifact":
      return buildArtifactContext(dsl, entityId);
    case "tool":
      return buildToolContext(dsl, entityId);
    case "validation":
      return buildValidationContext(dsl, entityId);
    case "handoff_type":
      return buildHandoffTypeContext(dsl, entityId);
    case "workflow":
      return buildWorkflowContext(dsl, entityId);
    case "policy":
      return buildPolicyContext(dsl, entityId);
    case "guardrail":
      return buildGuardrailContext(dsl, entityId);
    case "guardrail_policy":
      return buildGuardrailPolicyContext(dsl, entityId);
    case "system":
      return buildSystemContext(dsl);
    case "navigation_index":
      return buildNavigationIndex(dsl, derivation);
  }
}

async function loadTemplate(templatePath: string): Promise<string> {
  return readFile(templatePath, "utf8");
}

function isEffectivelyEmpty(output: string): boolean {
  return output.trim().length === 0;
}

async function removeIfExists(filePath: string): Promise<void> {
  try {
    await unlink(filePath);
  } catch {
    // file does not exist — nothing to remove
  }
}

/**
 * Writes one rendered output, or removes it when skip_empty applies.
 * Returns whether the path is a generated file.
 */
async function emitRenderedOutput(
  outputPath: string,
  output: string,
  skipEmpty: boolean | undefined,
  dryRun: boolean | undefined,
): Promise<boolean> {
  if (skipEmpty && isEffectivelyEmpty(output)) {
    if (!dryRun) await removeIfExists(outputPath);
    return false;
  }
  if (!dryRun) {
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(outputPath, output, "utf8");
  }
  return true;
}

export async function renderFromConfig(
  dsl: Dsl,
  renderTargets: ResolvedRenderTarget[],
  options?: RenderOptions,
): Promise<string[]> {
  const outputFiles: string[] = [];
  const derivation = await deriveDsl(dsl);

  for (const target of renderTargets) {
    const templateContent = await loadTemplate(target.template);

    if (target.context === "system" || target.context === "navigation_index") {
      const ctx =
        target.context === "system"
          ? buildSystemContext(dsl, options)
          : buildNavigationIndex(dsl, derivation);
      const output = renderTemplate(templateContent, ctx);
      if (await emitRenderedOutput(target.output, output, target.skip_empty, options?.dryRun)) {
        outputFiles.push(target.output);
      }
    } else {
      const section = getDslSection(dsl, target.context);
      const allIds = Object.keys(section);
      const ids = filterIds(allIds, target.include, target.exclude);

      for (const entityId of ids) {
        const ctx = buildEntityContext(dsl, target.context, entityId, derivation);
        const output = renderTemplate(templateContent, ctx);
        const entity = section[entityId] as Record<string, unknown> | undefined;
        const outputPath = expandOutputPath(target.output, target.context, entityId, entity);
        if (hasUnresolvedPathVars(outputPath)) continue;
        if (await emitRenderedOutput(outputPath, output, target.skip_empty, options?.dryRun)) {
          outputFiles.push(outputPath);
        }
      }
    }
  }

  return outputFiles;
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await readFile(filePath);
    return true;
  } catch {
    return false;
  }
}

function checkExpectedVsExisting(
  expected: string,
  outputPath: string,
  skipEmpty: boolean | undefined,
  diffs: string[],
): Promise<void> {
  if (skipEmpty && isEffectivelyEmpty(expected)) {
    return fileExists(outputPath).then((exists) => {
      if (exists) diffs.push(outputPath);
    });
  }
  return readFile(outputPath, "utf8")
    .then((existing) => {
      if (existing !== expected) diffs.push(outputPath);
    })
    .catch(() => {
      diffs.push(outputPath);
    });
}

export async function checkDriftFromConfig(
  dsl: Dsl,
  renderTargets: ResolvedRenderTarget[],
  options?: RenderOptions,
): Promise<{ hasDrift: boolean; diffs: string[] }> {
  const diffs: string[] = [];
  const derivation = await deriveDsl(dsl);

  for (const target of renderTargets) {
    const templateContent = await loadTemplate(target.template);

    if (target.context === "system" || target.context === "navigation_index") {
      const ctx =
        target.context === "system"
          ? buildSystemContext(dsl, options)
          : buildNavigationIndex(dsl, derivation);
      const expected = renderTemplate(templateContent, ctx);
      await checkExpectedVsExisting(expected, target.output, target.skip_empty, diffs);
    } else {
      const section = getDslSection(dsl, target.context);
      const allIds = Object.keys(section);
      const ids = filterIds(allIds, target.include, target.exclude);

      for (const entityId of ids) {
        const ctx = buildEntityContext(dsl, target.context, entityId, derivation);
        const expected = renderTemplate(templateContent, ctx);
        const entity = section[entityId] as Record<string, unknown> | undefined;
        const outputPath = expandOutputPath(target.output, target.context, entityId, entity);
        if (hasUnresolvedPathVars(outputPath)) continue;
        await checkExpectedVsExisting(expected, outputPath, target.skip_empty, diffs);
      }
    }
  }

  return { hasDrift: diffs.length > 0, diffs };
}
