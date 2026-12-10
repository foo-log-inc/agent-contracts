import { posix } from "node:path";
import { createRenderRuntime, type RenderRuntime, type RendererContract } from "ssot-contracts/render";
import { documents, templates } from "../generated/behaviors/documents.js";
import { TEMPLATES } from "../generated/embedded-assets/index.js";
import { helperOperationsOf } from "../ssot/index.js";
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

/** The Renderer Contracts (renderers/*.yaml) by id: the documents that the build parsed (src/generated/behaviors/documents.js). */
const contracts = new Map<string, RendererContract>(
  Object.entries(documents)
    .filter(([path]) => path.startsWith("renderers/"))
    .map(([, document]) => [(document as RendererContract).id, document as RendererContract]),
);

/**
 * The templates (templates/*.hbs) as the resources of a render, by the `$ref` that names them: a Renderer Contract names a
 * template relative to its own file (renderers/), where the build reads it to precompile it (`templates` of documents.js).
 */
const TEMPLATE_RESOURCES: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(TEMPLATES).map(([path, text]) => [posix.relative("renderers", path), text]),
);

/**
 * A Render Runtime whose declared helpers (`helpers` of a Renderer Contract) run the operations of the Contracts: with the values
 * a template gives them, and on the Instances of `dsl` (a helper that declares `instance`). It validates with the default validation of ssot-contracts (`validateSchema` of ssot-contracts/render),
 * and takes the templates that the build precompiled (`templates` of documents.js) instead of compiling them.
 */
async function runtimeOf(dsl?: unknown): Promise<RenderRuntime> {
  return createRenderRuntime({ helpers: templateHelpers, templates, operations: await helperOperationsOf([...contracts.values()], dsl) });
}

const runtime = await runtimeOf();

function render(on: RenderRuntime, id: RendererId, input: unknown, resources: Readonly<Record<string, string>>): string {
  const contract = contracts.get(id);
  if (contract === undefined) throw new Error(`Unknown Renderer Contract: ${id}`);
  return on.render({ contract, input, resources: { ...TEMPLATE_RESOURCES, ...resources } }).content;
}

/**
 * Renders `input` with the Renderer Contract `id` and returns the text. The templates of the Renderer Contracts
 * are embedded; a template that the caller reads (a configuration or a binding names it) is passed in `resources`
 * under the key the Renderer Contract gives it. Throws a `RenderError` when the render fails.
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
  const on = dsl === undefined ? runtime : await runtimeOf(dsl);
  return (template, context) => render(on, RENDERERS.template, context, { template });
}
