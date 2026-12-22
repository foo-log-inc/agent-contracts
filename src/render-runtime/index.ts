import { TEMPLATES } from "../generated/embedded-assets/index.js";
import { createRenderersSync, helperOperations } from "../generated/behaviors/renderers.js";
import { prepareOperations } from "../generated/behaviors/relations.js";
import { io, operations } from "../ssot/source.js";
import { templateHelpers } from "./helpers.js";

/** The ids of the Renderer Contracts (renderers/*.yaml). */
export const RENDERERS = {
  template: "foo.log.contracts.agent-contracts.template",
  jsonDocument: "foo.log.contracts.agent-contracts.json-document",
  yamlDocument: "foo.log.contracts.agent-contracts.yaml-document",
  teamInterfaceYaml: "foo.log.contracts.agent-contracts.team-interface-yaml",
  builtinRecorder: "foo.log.contracts.agent-contracts.builtin-recorder",
  builtinGitHook: "foo.log.contracts.agent-contracts.builtin-git-hook",
  auditReportText: "foo.log.contracts.agent-contracts.audit-report-text",
  auditReportMarkdown: "foo.log.contracts.agent-contracts.audit-report-markdown",
  auditReportJson: "foo.log.contracts.agent-contracts.audit-report-json",
} as const;

export type RendererId = (typeof RENDERERS)[keyof typeof RENDERERS];

const runtime = createRenderersSync({ helpers: templateHelpers });

export function renderText(id: RendererId, input: unknown, resources: Readonly<Record<string, string>> = {}): string {
  return runtime[id].render(input, { resources: { ...TEMPLATES, ...resources } }).content;
}

export type TemplateRenderer = (template: string, context: unknown) => string;

export async function templateRenderer(dsl?: unknown): Promise<TemplateRenderer> {
  const helpers = await helperOperations(dsl === undefined ? prepareOperations([], io) : (await operations(dsl)).run);
  const on = createRenderersSync({ helpers: templateHelpers, operations: helpers });
  return (template, input) => {
    // テンプレートの任意引数で省略された値は JSON のメンバーにしない。
    const context = input && typeof input === "object" && !Array.isArray(input)
      ? Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined))
      : input;
    return on[RENDERERS.template].render(context, { resources: { template } }).content;
  };
}
