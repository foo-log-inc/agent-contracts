import { createRenderRuntime, type RenderRuntime, type RendererContract } from "ssot-contracts/render";
import { documents } from "../generated/behaviors/documents.js";
import { TEMPLATES } from "../generated/embedded-assets/index.js";
import { helperOperationsOf } from "../ssot/index.js";
import { templateHelpers } from "./helpers.js";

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

/** The Renderer Contracts (renderers/*.yaml, the documents of src/generated/behaviors/documents.js), by id. */
const contracts = new Map<string, RendererContract>(
  Object.entries(documents)
    .filter(([path]) => path.startsWith("renderers/"))
    .map(([, contract]) => [(contract as RendererContract).id, contract as RendererContract]),
);

/**
 * The Render Runtime of the Renderer Contracts that declare no helper (all but the template one, renderers/template.yaml):
 * it runs no operation, so it is created without the operations of the Contracts.
 */
const runtime = await createRenderRuntime({ helpers: templateHelpers });

/**
 * A Render Runtime whose declared helpers (`helpers` of a Renderer Contract) run the operations of the Contracts: with the values
 * a template gives them, and on the Instances of `dsl` (a helper that declares `instance`). It validates with the default validation of ssot-contracts (`validateSchema` of ssot-contracts/render).
 */
async function runtimeOf(dsl?: unknown): Promise<RenderRuntime> {
  return createRenderRuntime({ helpers: templateHelpers, operations: await helperOperationsOf([...contracts.values()], dsl) });
}

function render(on: RenderRuntime, id: RendererId, input: unknown, resources: Readonly<Record<string, string>>): string {
  const contract = contracts.get(id);
  if (contract === undefined) throw new Error(`Unknown Renderer Contract: ${id}`);
  return on.render({ contract, input, resources: { ...TEMPLATES, ...resources } }).content;
}

/**
 * Renders `input` with the Renderer Contract `id` (one that declares no helper: every one but RENDERERS.template, which
 * templateRenderer renders) and returns the text. The templates of the Renderer Contracts are embedded; a template that
 * the caller reads (a configuration or a binding names it) is passed in `resources` under the key the Renderer Contract
 * gives it. Throws a `RenderError` when the render fails.
 */
export function renderText(id: RendererId, input: unknown, resources: Readonly<Record<string, string>> = {}): string {
  return render(runtime, id, input, resources);
}

/** Renders a template that a configuration or a binding names (the Handlebars text) with the context of a render target. */
export type TemplateRenderer = (template: string, context: unknown) => string;

/**
 * The renderer of the templates of the render targets of `dsl` (the DSL as it is rendered, with the defaults applied): the helpers
 * that name an Instance of the document (sequenceDiagram, overviewFlowchart) run its operations. Without `dsl`, a template that
 * calls such a helper fails.
 */
export async function templateRenderer(dsl?: unknown): Promise<TemplateRenderer> {
  const on = await runtimeOf(dsl);
  return (template, context) => render(on, RENDERERS.template, context, { template });
}
