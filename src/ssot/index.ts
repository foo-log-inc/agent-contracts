import { generate, helperOperations, loadInstances, resolve, ResolveError, validate, type ErrorEntry, type SpecSource, type ValidateReport } from "ssot-contracts";
import type { RunOperation } from "ssot-contracts/render";
import { orderByContract } from "./order.js";
import { compiledBehaviors } from "../generated/behaviors/index.js";
import { templates } from "../generated/behaviors/documents.js";
import { diagnosticPath, diagnosticsOf, SCHEMA_VALIDATION, type Command, type LintDiagnostic, type Severity, type StructureDiagnostic } from "./diagnostics.js";
import { templateHelpers } from "../render-runtime/helpers.js";
import { absolutePath, configurationSource, contractsSource, DOCUMENT_CONTRACT, documentSource, fileSource, operationSource, renderSource, rootPath, type ConfigurationDocuments, type DocumentKind, type GenerateBinding } from "./source.js";
import type { ContextType } from "../types.js";

/**
 * The route to ssot-contracts: the files of src/ssot/ are the only ones that import it (the render runtime has its
 * own entry, `ssot-contracts/render`). A document is checked against the Contracts of contracts/ and read back with
 * the defaults of their Schemas applied.
 */

export { inlineTemplateFile, rootPath, selectsOf, teamInstanceOf, TEMPLATE_RENDERER, type DocumentKind, type GenerateBinding } from "./source.js";
export { diagnosticPath, type Command, type LintDiagnostic, type Severity, type StructureDiagnostic } from "./diagnostics.js";

/** What the composition found that is not a fault: an artifact of the DSL that the artifact registry does not hold, a member of the registry that no artifact names, a conflict of their values. */
export interface CompositionFinding {
  /** unbound-artifact, orphan-binding or type-mismatch */
  code: string;
  severity: Severity;
  message: string;
  /** The position in the composed document, a JSON Pointer: the artifact (`/artifacts/<name>`), or `/artifacts` for a member of the registry that no artifact names */
  pointer: string;
  /** The position of the member of the registry (a conflict, an unused member): the file (absolute) and the JSON Pointer in it */
  origin?: { file: string; path: string };
}

export interface ResolveResult {
  /** The composed DSL (the `default` of the Schemas is not applied) */
  data: Record<string, unknown>;
  /** The absolute path of the DSL file */
  projectPath: string;
  /** The absolute paths of the files the DSL extends, the ancestors first */
  basePaths: string[];
  /** What the lay-over of the artifact registry found (empty without an artifact registry), in the order of the artifacts, then of the members of the registry */
  findings: CompositionFinding[];
}

/** The file of a document, composed (the `default` of the Schemas is not applied). */
export interface ComposedFile {
  value: Record<string, unknown>;
  /** The absolute path of the file */
  path: string;
  /** The absolute paths of the files it extends, the ancestors first */
  basePaths: string[];
  findings: CompositionFinding[];
}

/**
 * The document of `kind` in the file at `path` (absolute, or relative to the working directory), composed as the
 * `compose` of its binding in contracts/ssot.config.yaml declares (docs/composition.md of ssot-contracts), with the
 * values of the run (`run`) added. A fault of the composition is a ResolveError (its `errors` have the codes of
 * ssot-contracts).
 */
export function composeFile(kind: DocumentKind, path: string, run: Record<string, unknown> = {}): ComposedFile {
  const { source, file } = fileSource(kind, path, run);
  // The source binds the file as the document as a whole: an Instance is a YAML document of the file.
  const instances = loadInstances(source);
  if (instances.length !== 1) throw new Error(`Expected one YAML document in ${absolutePath(file)}, found ${instances.length}`);
  const [document] = instances;
  return {
    value: document.value as Record<string, unknown>,
    path: absolutePath(file),
    basePaths: document.bases.map(absolutePath),
    findings: document.findings.map(({ code, severity, message, pointer, origin }) => ({
      code,
      severity,
      message,
      pointer,
      ...(origin === undefined ? {} : { origin: { file: absolutePath(origin.file), path: origin.path } }),
    })),
  };
}

/** The artifact registry of a DSL (`artifact_binding` of the configuration, its paths resolved) and the `paths` of its `{NAME}` patterns. */
export interface ArtifactRegistryBinding {
  /** The registry file (absolute, or relative to the working directory) */
  source: string;
  /** The name of an artifact of the DSL to its name in the registry (a name that is not listed is the same name) */
  mappings?: Record<string, string>;
  /** The values of the `{NAME}` of the `path_patterns` of the artifacts */
  paths?: Record<string, string>;
}

/**
 * The lay-over of an artifact registry (`compose.overlay` of ssot-contracts): each artifact of the DSL takes the
 * members of the artifact of the same name (or the name of `mappings`) of the `artifacts` of the registry, the
 * `{NAME}` of its `path_patterns` are the values of `paths`, and an artifact without a counterpart, a member of the
 * registry that no artifact names, and a type or authority that the two give differently are warnings.
 */
function artifactOverlay(registry: ArtifactRegistryBinding): Record<string, unknown> {
  return {
    select: "/artifacts/*",
    file: rootPath(registry.source),
    from: "/artifacts",
    ...(registry.mappings === undefined ? {} : { mappings: registry.mappings }),
    check: ["type", "authority"],
    ...(registry.paths === undefined ? {} : { substitute: { at: "/path_patterns/*", values: registry.paths } }),
    severity: "warning",
    codes: { unmatched: "unbound-artifact", unused: "orphan-binding", conflict: "type-mismatch" },
  };
}

/**
 * The DSL of the file at `path` (absolute, or relative to the working directory), composed as contracts/ssot.config.yaml
 * declares (docs/composition.md of ssot-contracts): its `$ref`s and `$refs`, its parents (`extends`) with their merge
 * operators, its `$clone`s, the inheritance of its tools, the `${vars.NAME}` of its strings when `vars` are given,
 * and the lay-over of the artifact registry when `registry` is given. A fault of the composition is a ResolveError
 * (its `errors` have the codes of ssot-contracts).
 */
export function resolveDsl(path: string, vars?: Readonly<Record<string, string>>, registry?: ArtifactRegistryBinding): ResolveResult {
  const run = {
    ...(vars === undefined ? {} : { vars }),
    ...(registry === undefined ? {} : { overlay: [artifactOverlay(registry)] }),
  };
  const { value, path: projectPath, basePaths, findings } = composeFile("dsl", path, run);
  return { data: value, projectPath, basePaths, findings };
}

/** The resolved Schema of each Contract. The Contracts are embedded constants, so a Schema is resolved once per process. */
const SCHEMAS = new Map<string, Record<string, unknown>>();

function schemaOf(contract: string, source: SpecSource): Record<string, unknown> {
  let schema = SCHEMAS.get(contract);
  if (schema === undefined) {
    schema = resolve(source, { contract }).schema;
    SCHEMAS.set(contract, schema);
  }
  return schema;
}

/**
 * The value of the Instance of the document as a whole: the document with the `default` of the Schema of its
 * Contract applied, its members in the order of the Schemas (src/ssot/order.ts).
 */
function documentValue(kind: DocumentKind, source: SpecSource): unknown {
  const wanted = DOCUMENT_CONTRACT[kind];
  const instances = loadInstances(source);
  const whole = instances.find((i) => i.contract.id === wanted);
  if (whole === undefined) throw new Error(`The Contracts of agent-contracts bind no Instance of ${wanted}`);
  const schemas = new Map<string, Record<string, unknown>>();
  // Two Instances may name the same element (foo.log.contracts.agent.extension and foo.log.contracts.agent.extension-name): the Contract that comes first in the binding states its members.
  for (const instance of instances) if (!schemas.has(instance.pointer)) schemas.set(instance.pointer, schemaOf(instance.contract.id, source));
  return orderByContract(whole.value, schemas);
}

/** The document with the `default` of the Schema of its Contract applied. The document is not checked. */
export function applyDefaults(kind: DocumentKind, document: unknown): unknown {
  return documentValue(kind, documentSource(kind, document));
}

export interface DocumentCheck {
  /** The faults of the structure of the document (and its warnings): Schemas, extensions, the exclusion of the contracts of a tool. In no particular order. */
  diagnostics: StructureDiagnostic[];
  /**
   * The faults of the references of the document (unresolved references, and values that references name), for each command that reports them. A document with a structural
   * fault (an error of `diagnostics`) is reported by `diagnostics` alone: its references are not read.
   */
  references: Record<Command, StructureDiagnostic[]>;
  /** The diagnostics of the lint rules that the Contracts state. Empty for a document with a structural fault, as `references`. */
  lint: LintDiagnostic[];
  /**
   * The document with the defaults applied; `undefined` when the document breaks a Schema (a diagnostic of code
   * `schema-validation`, the code of a violation the Contract declares no code for). A fault that a Contract gives a
   * code (an unknown member, a decision without a routing key) leaves the value defined: the structure is
   * readable, and the diagnostic alone blocks.
   */
  value: unknown;
}

export interface Validated {
  report: ValidateReport;
  source: SpecSource;
  /** The document that the report is about: the one given, with the elements that a binding could not take replaced (see `validateTolerant`). */
  document: unknown;
  /** The faults of the elements that were replaced, as the Schema of their Contract would report them (`pointer`: the element in the document given). */
  faults: { pointer: string; message: string }[];
}

/** The position of the document that the error of an Instance names (`<location>#<JSON Pointer>`). */
function pointerOf(error: ErrorEntry): string[] {
  const at = (error.path ?? "").indexOf("#");
  const pointer = at < 0 ? "" : error.path!.slice(at + 1);
  return pointer === "" ? [] : pointer.slice(1).split("/").map((raw) => raw.replace(/~1/g, "/").replace(/~0/g, "~"));
}

/**
 * Validates `document` against the Contracts of `kind`. A binding of contracts/ that adds a member to the elements it
 * selects (`members`: the name of the element, which a Behavior reads) cannot take an element that is not an object, or
 * an object that already has the member: ssot-contracts stops with a `member-conflict` before it checks anything.
 * That is a fault of the document, not of the Contracts, and the other faults of the document are still to be
 * reported. So each such element is replaced by an empty object (or loses the member) and reported as the fault of
 * its Schema (`schema-validation`), and the document is validated again.
 */
export async function validateTolerant(kind: DocumentKind, document: unknown): Promise<Validated> {
  const faults: Validated["faults"] = [];
  let current = document;
  for (;;) {
    const source = documentSource(kind, current);
    try {
      // The Behaviors of the Contracts are generated at build time (npm run behaviors:compile): running them needs
      // neither `typescript` nor behavior-contracts' CLI.
      return { report: await validate(source, {}, { behaviors: compiledBehaviors }), source, document: current, faults };
    } catch (error) {
      if (!(error instanceof ResolveError) || error.errors.length === 0 || error.errors.some((e) => e.code !== "member-conflict")) throw error;
      const next = structuredClone(current) as unknown;
      for (const entry of error.errors) {
        const tokens = pointerOf(entry);
        const reserved = /already has the member '([^']+)'/.exec(entry.message)?.[1];
        let holder = next as Record<string, unknown>;
        for (const token of tokens.slice(0, -1)) holder = holder[token] as Record<string, unknown>;
        const last = tokens[tokens.length - 1];
        if (reserved === undefined) holder[last] = {};
        else delete (holder[last] as Record<string, unknown>)[reserved];
        faults.push({
          pointer: "/" + tokens.map((t) => t.replace(/~/g, "~0").replace(/\//g, "~1")).join("/"),
          message: reserved === undefined ? "Invalid input: expected object" : `The member "${reserved}" is reserved for the name of the element`,
        });
      }
      current = next;
    }
  }
}

/** Checks `document` against the Contracts of its kind. */
export async function checkDocument(kind: DocumentKind, document: unknown): Promise<DocumentCheck> {
  const { report, source, document: checked, faults } = await validateTolerant(kind, document);
  // The replacement of an element (an empty object) breaks the Schema of its Contract as well (a missing required member): those violations are the replacement's, the fault of the element is the one that `faults` names.
  const own = report.violations.filter((v) => !(v.kind === "schema" && faults.some((f) => v.path === f.pointer || (v.path ?? "").startsWith(`${f.pointer}/`))));
  const found = diagnosticsOf(own, checked);
  const replaced: StructureDiagnostic[] = faults.map((f) => ({ path: diagnosticPath(f.pointer, document), message: f.message, code: SCHEMA_VALIDATION }));
  const diagnostics = [...found.diagnostics, ...replaced];
  const sound = diagnostics.every((d) => d.severity === "warning");
  const references = sound ? found.references : { validate: [], lint: [] };
  const lint = sound ? found.lint : [];
  const failed = diagnostics.some((d) => d.code === SCHEMA_VALIDATION && d.severity !== "warning");
  return { diagnostics, references, lint, value: failed ? undefined : documentValue(kind, source) };
}

/**
 * The DSL with the `default` of the Schemas of the Contracts filled in, as a plain object (`resolve --expand-defaults`).
 * A DSL that breaks a Schema is returned unchanged, so that `resolve` stays non-destructive.
 */
export async function expandDefaults(data: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { value } = await checkDocument("dsl", data);
  return value === undefined ? data : (value as Record<string, unknown>);
}

/** The effects of an agent: those derived from the tools it can execute, its own (the override) and the effective ones. */
export interface EffectiveEffects {
  derived: string[];
  override?: string[];
  effective: string[];
}

/** The direction of an artifact_bindings entry of a tool, as the slots of its CLI contract give it. */
export interface SlotLink {
  slot: string;
  artifact: string;
  direction: "read" | "write";
}

/**
 * What the Contracts derive from a DSL for the prompt contexts and the navigation index: the effects of each agent
 * (the operation effectiveEffects of foo.log.contracts.agent.agent) and the links of the slots of each tool that names a CLI contract
 * (the operation cliSlots of foo.log.contracts.agent.tool; an empty list for a tool without one).
 */
export interface DslDerivation {
  agentEffects: Record<string, EffectiveEffects>;
  toolSlots: Record<string, SlotLink[]>;
  /**
   * The context of the templates of each element of the kinds that `deriveDsl` was asked for (the operation
   * promptContext of the Contract of the kind), by the ID of the element; the context of the system by `system`.
   */
  contexts: Partial<Record<PromptContextKind, Record<string, Record<string, unknown>>>>;
}

/** The kinds of the contexts of the templates that the Contracts derive from a DSL: the context types of the renders but the navigation index. */
export type PromptContextKind = Exclude<ContextType, "navigation_index">;

/** The Contract of each kind of context; the member of the context that holds the element (with its ID) has the name of the kind. */
export const PROMPT_CONTEXT_CONTRACTS: Readonly<Record<PromptContextKind, string>> = {
  agent: "foo.log.contracts.agent.agent",
  task: "foo.log.contracts.agent.task",
  artifact: "foo.log.contracts.agent.artifact",
  tool: "foo.log.contracts.agent.tool",
  validation: "foo.log.contracts.agent.validation",
  handoff_type: "foo.log.contracts.agent.handoff-type",
  workflow: "foo.log.contracts.agent.workflow",
  policy: "foo.log.contracts.agent.policy",
  guardrail: "foo.log.contracts.agent.guardrail",
  guardrail_policy: "foo.log.contracts.agent.guardrail-policy",
  system: "foo.log.contracts.agent.system",
};

/**
 * The configuration of a render of the context of the system with bindings: the configuration file (`config`), the
 * team of a configuration with several teams (`team`), the file of the DSL that is derived (`dsl`, the DSL that the
 * configuration or the team names) and the binding files that it names as they were read (loadBindings).
 */
export interface ConfigurationRun {
  config: string;
  team?: string;
  dsl: string;
  bindings: readonly { filePath: string; binding: unknown }[];
}

const OUTPUTS = ".agent-contracts-embedded/out";
const AGENT_OUTPUT = `${OUTPUTS}/agents.json`;
const TOOL_OUTPUT = `${OUTPUTS}/tools.json`;
const SYSTEM_OUTPUT = `${OUTPUTS}/context-system-configuration.json`;
const contextOutput = (kind: PromptContextKind): string => `${OUTPUTS}/context-${kind}.json`;

/** The outputs of a run of `generate` with the `content` option (nothing is written), each read by its path as a JSON value. */
async function contentsOf(source: SpecSource): Promise<(path: string) => unknown> {
  const report = await generate(source, { content: true }, { behaviors: compiledBehaviors });
  return (path) => {
    const file = report.files.find((f) => absolutePath(f.path) === absolutePath(path));
    if (file?.content === undefined) throw new Error(`generate returned no content for ${path}`);
    return JSON.parse(file.content) as unknown;
  };
}

/**
 * The derivation of `dsl` (a DSL with the defaults applied, as validateSchema returns it): the outputs of the
 * operations, which `generate` returns without writing them (`content`), with the contexts of the kinds `contexts`.
 * The files that the tools name are read relative to the working directory, as validate reads them. With
 * `configuration`, the context of the system is that of the configuration or of its team (the operation systemContext
 * of foo.log.contracts.agent.team): with its bindings and the enforcement of its active guardrail policy.
 */
export async function deriveDsl(dsl: unknown, contexts: readonly PromptContextKind[] = [], configuration?: ConfigurationRun): Promise<DslDerivation> {
  const kinds = [...new Set(contexts)];
  const ofDsl = configuration === undefined ? kinds : kinds.filter((kind) => kind !== "system");
  const contentOf = await contentsOf(operationSource(dsl, [
    { contract: "foo.log.contracts.agent.agent@1.0.0", operation: "effectiveEffects", output: AGENT_OUTPUT },
    { contract: "foo.log.contracts.agent.tool@1.0.0", operation: "cliSlots", output: TOOL_OUTPUT },
    ...ofDsl.map((kind) => ({ contract: `${PROMPT_CONTEXT_CONTRACTS[kind]}@1.0.0`, operation: "promptContext", output: contextOutput(kind) })),
  ]));
  const agents = contentOf(AGENT_OUTPUT) as ({ agent: string } & EffectiveEffects)[];
  const tools = contentOf(TOOL_OUTPUT) as { tool: string; links: SlotLink[] }[];
  const derived: DslDerivation["contexts"] = {};
  for (const kind of ofDsl) {
    const outputs = contentOf(contextOutput(kind)) as Record<string, unknown>[];
    // The element of a context is the value of the document with its ID added (`add: { id }`), but the system, which is one.
    derived[kind] = Object.fromEntries(outputs.map((context) => [kind === "system" ? "system" : String((context[kind] as { id: unknown }).id), context]));
  }
  if (configuration !== undefined && kinds.includes("system")) {
    const { config, team } = configuration;
    const ofConfiguration = await contentsOf(configurationSource(configurationDocuments(dsl, configuration), SYSTEM_OUTPUT));
    const system = ofConfiguration(SYSTEM_OUTPUT) as Record<string, unknown>;
    if (system["system"] === undefined) throw new Error(`The configuration ${config}${team === undefined ? "" : ` (team ${team})`} does not name the DSL ${configuration.dsl}`);
    derived.system = { system };
  }
  return {
    agentEffects: Object.fromEntries(agents.map(({ agent, ...effects }) => [agent, effects])),
    toolSlots: Object.fromEntries(tools.map((t) => [t.tool, t.links])),
    contexts: derived,
  };
}

/** The documents of the run of a configuration (ConfigurationRun) whose DSL is `dsl` (the DSL as it is derived or rendered). */
function configurationDocuments(dsl: unknown, configuration: ConfigurationRun): ConfigurationDocuments {
  const { config, team, bindings } = configuration;
  return { config, team, dsl: { path: configuration.dsl, value: dsl }, bindings: bindings.map((b) => ({ path: b.filePath, value: b.binding })) };
}

/** An output file of a run of `generate`: its path (absolute), its state, and with `content` the generated content (absent for a file that is not made: an empty output of a `skipEmpty` binding). */
export interface GeneratedFile {
  path: string;
  /** written, unchanged (the file exists with the same bytes), skipped (no file and nothing to make: an empty output of a `skipEmpty` binding), drift (a check or `content`: the file differs or is missing, or a file that is not made exists), removed */
  status: "written" | "unchanged" | "skipped" | "drift" | "removed";
  content?: string;
}

/** A run of the bindings of `generate` of a render of a DSL (generateFiles). */
export interface GenerateRun {
  /** The configuration whose DSL is rendered, when the bindings render the context of the system with its bindings (the operation systemContext of foo.log.contracts.agent.team) */
  configuration?: ConfigurationRun;
  /** The navigation index of the DSL, when the bindings render it (the Instance of foo.log.contracts.agent.navigation-index) */
  navigationIndex?: unknown;
  /** write (the default) writes the files and removes those that are not made; check only reports the drift; content reports the drift as check does and returns the content of each file */
  mode?: "write" | "check" | "content";
  /** The templates given as text, by their path relative to the root (inlineTemplateFile) */
  texts?: Readonly<Record<string, string>>;
}

/**
 * Runs the bindings `generate` of a render of `dsl` (a DSL with the defaults applied) with `generate` of ssot-contracts:
 * the Instances of the DSL (or of the configuration, its DSL and its binding files) and the Renderer Contracts of
 * agent-contracts, the Behaviors compiled at build time, the helpers of the templates (src/render-runtime/helpers.ts) and the
 * templates of the Renderer Contracts that the build precompiled (`templates` of documents.js; a template that a configuration
 * or a binding names is compiled when it is rendered).
 * `generate` is the one place that renders, writes, compares and removes the output files of the render targets.
 */
export async function generateFiles(dsl: unknown, bindings: readonly GenerateBinding[], run: GenerateRun = {}): Promise<GeneratedFile[]> {
  const configuration = run.configuration === undefined ? undefined : configurationDocuments(dsl, run.configuration);
  const source = renderSource(dsl, bindings, run.texts ?? {}, { configuration, navigationIndex: run.navigationIndex });
  const mode = run.mode ?? "write";
  const report = await generate(source, { check: mode === "check", content: mode === "content" }, { behaviors: compiledBehaviors, helpers: templateHelpers, templates });
  return report.files.map((file) => ({ ...file, path: absolutePath(file.path) }));
}

/**
 * The function that runs the operations that the helpers of the Renderer Contracts `renderers` declare (their `helpers`): the Render
 * Runtime calls it with the value a template gives a helper, or with the ID of an Instance of `dsl` (a helper that declares `instance`).
 * The Contracts are the embedded ones and the Behaviors the compiled ones; without `dsl`, there is no Instance.
 */
export function helperOperationsOf(renderers: readonly unknown[], dsl?: unknown): Promise<RunOperation> {
  return helperOperations(dsl === undefined ? contractsSource() : operationSource(dsl, []), renderers, { behaviors: compiledBehaviors });
}
