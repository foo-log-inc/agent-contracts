import { parse } from "yaml";
import { createRenderRuntime, type RendererContract } from "ssot-contracts/render";
import { RENDERER_CONTRACTS, TEMPLATES } from "../generated/embedded-assets/index.js";
import { helperOperationsOf } from "../ssot/index.js";
import { templateHelpers } from "./helpers.js";
import { validateSchema } from "./validate.js";

/** The ids of the Renderer Contracts (renderers/*.yaml). */
export const RENDERERS = {
  template: "agent-contracts.template",
  jsonDocument: "agent-contracts.json-document",
  yamlDocument: "agent-contracts.yaml-document",
  teamInterfaceYaml: "agent-contracts.team-interface-yaml",
  builtinRecorder: "agent-contracts.builtin-recorder",
  builtinGitHook: "agent-contracts.builtin-git-hook",
  auditReportText: "agent-contracts.audit-report-text",
  auditReportMarkdown: "agent-contracts.audit-report-markdown",
  auditReportJson: "agent-contracts.audit-report-json",
} as const;

export type RendererId = (typeof RENDERERS)[keyof typeof RENDERERS];

const contracts = new Map<string, RendererContract>();
for (const text of Object.values(RENDERER_CONTRACTS)) {
  const contract = parse(text) as RendererContract;
  contracts.set(contract.id, contract);
}

// The helpers that a Renderer Contract declares (`helpers`) run the operations of the Contracts with the values a template gives them.
const runtime = await createRenderRuntime({ validate: validateSchema, helpers: templateHelpers, operations: await helperOperationsOf([...contracts.values()]) });

/**
 * Renders `input` with the Renderer Contract `id` and returns the text. The templates of the Renderer Contracts
 * are embedded; a template that the caller reads (a configuration or a binding names it) is passed in `resources`
 * under the key the Renderer Contract gives it. Throws a `RenderError` when the render fails.
 */
export function renderText(id: RendererId, input: unknown, resources: Readonly<Record<string, string>> = {}): string {
  const contract = contracts.get(id);
  if (contract === undefined) throw new Error(`Unknown Renderer Contract: ${id}`);
  return runtime.render({ contract, input, resources: { ...TEMPLATES, ...resources } }).content;
}

/** Renders a template that a configuration or a binding names (the Handlebars text) with the context of a render target. */
export function renderTemplate(template: string, context: unknown): string {
  return renderText(RENDERERS.template, context, { template });
}
