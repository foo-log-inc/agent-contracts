import type { ErrorEntry } from "ssot-contracts";
import { syncRendered, outputContent } from "ssot-contracts/renderer-bindings";
import { contracts } from "../generated/behaviors/layout.js";
import { check } from "./check.js";
import { escapePointerToken, pointerTokens } from "./pointer.js";
import { diagnosticPath, diagnosticsOf, SCHEMA_VALIDATION, type Command, type LintDiagnostic, type Severity, type StructureDiagnostic } from "./diagnostics.js";
import { absolutePath, compose, documentSource, io, operations, ordered, orderedSource, ResolveError, rootPath, teamInstanceOf, type ConfigurationDocuments, type DocumentKind, type GenerateBinding } from "./source.js";
import type { ContextType } from "../types.js";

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
export function composeFile(kind: DocumentKind, path: string, run: { vars?: Record<string, string>; registry?: ArtifactRegistryBinding } = {}): ComposedFile {
  const file = absolutePath(rootPath(path));
  const r = run.registry;
  const overlay = r ? [{ file: rootPath(r.source), mappings: r.mappings, values: r.paths }] : [];
  const document = compose((run.vars === undefined ? "file:" : "vars:") + "foo.log.contracts.agent." + kind, file, io.readDocuments(file), run.vars, overlay);
  return {
    value: document.value, path: file, basePaths: document.bases.map(absolutePath),
    findings: document.findings.map(({code, severity, message, pointer, origin}) => ({
      code, severity: severity as Severity, message, pointer,
      ...(origin ? { origin: { file: absolutePath(origin.file), path: origin.path } } : {}),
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

export function resolveDsl(path: string, vars?: Readonly<Record<string, string>>, registry?: ArtifactRegistryBinding): ResolveResult {
  const { value, path: projectPath, basePaths, findings } = composeFile("dsl", path, { vars, registry });
  return { data: value, projectPath, basePaths, findings };
}

export function applyDefaults(kind: DocumentKind, document: unknown): unknown {
  return ordered(documentSource(kind, document));
}

export interface DocumentCheck {
  prepared?: Awaited<ReturnType<typeof operations>>;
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
  report: Awaited<ReturnType<typeof check>>;
  source: ReturnType<typeof documentSource>;
  /** The document that the report is about: the one given, with the elements that a binding could not take replaced (see `validateTolerant`). */
  document: unknown;
  /** The faults of the elements that were replaced, as the Schema of their Contract would report them (`pointer`: the element in the document given). */
  faults: { pointer: string; message: string }[];
}

/** The position of the document that the error of an Instance names (`<location>#<JSON Pointer>`). */
function pointerOf(error: ErrorEntry): string[] {
  const at = (error.path ?? "").indexOf("#");
  return pointerTokens(at < 0 ? "" : error.path!.slice(at + 1));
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
    try {
      const source = orderedSource(documentSource(kind, current));
      return { report: await check(source), source, document: current, faults };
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
          pointer: "/" + tokens.map(escapePointerToken).join("/"),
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
  return { diagnostics, references, lint, prepared: sound ? report.prepared : undefined, value: failed ? undefined : source.doc.value };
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


export async function deriveDsl(dsl: unknown, contexts: readonly PromptContextKind[] = [], configuration?: ConfigurationRun): Promise<DslDerivation> {
  const derived: DslDerivation = { agentEffects: {}, toolSlots: {}, contexts: {} };
  const useConfig = configuration && contexts.includes("system") ? configurationDocuments(dsl, configuration) : undefined;
  const { instances, run } = await operations(dsl, useConfig);
  const wanted = new Map<string, PromptContextKind>();
  for (const kind of contexts) {
    wanted.set(kind === "system" && useConfig ? "foo.log.contracts.agent.team" : PROMPT_CONTEXT_CONTRACTS[kind], kind);
    derived.contexts[kind] = {};
  }
  for (const [i, instance] of instances.entries()) {
    const id = instance.contract.id;
    if (id === "foo.log.contracts.agent.agent") {
      const { agent, ...effects } = await run.operation(i, "effectiveEffects") as EffectiveEffects & { agent: string };
      derived.agentEffects[agent] = effects;
    }
    if (id === "foo.log.contracts.agent.tool") {
      const { tool, links } = await run.operation(i, "cliSlots") as { tool: string; links: SlotLink[] };
      derived.toolSlots[tool] = links;
    }
    const kind = wanted.get(id);
    if (!kind) continue;
    if (id === "foo.log.contracts.agent.team" && instance.templateId !== teamInstanceOf(useConfig!)) continue;
    const method = id === "foo.log.contracts.agent.team" ? "systemContext" : "promptContext";
    const context = await (await run.prepare(i, method, instance.location)).runAsync() as Record<string, unknown>;
    derived.contexts[kind]![kind === "system" ? "system" : instance.templateId!] = context;
  }
  return derived;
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
  prepared?: Awaited<ReturnType<typeof operations>>;
  /** The configuration whose DSL is rendered, when the bindings render the context of the system with its bindings (the operation systemContext of foo.log.contracts.agent.team) */
  configuration?: ConfigurationRun;
  /** The navigation index of the DSL, when the bindings render it (the Instance of foo.log.contracts.agent.navigation-index) */
  navigationIndex?: unknown;
  /** write (the default) writes the files and removes those that are not made; check only reports the drift; content reports the drift as check does and returns the content of each file */
  mode?: "write" | "check" | "content";
  /** The templates given as text, by their path relative to the root (inlineTemplateFile) */
  texts?: Readonly<Record<string, string>>;
  /** Absolute paths that other outputs of the run write: a binding that writes one is an output conflict */
  reserved?: ReadonlySet<string>;
  /**
   * Called once after every binding is rendered and before any file is written, with the content to be written to each
   * file (absolute path), undefined for a file that is not made. Nothing is written when it throws.
   */
  beforeWrite?: (files: ReadonlyMap<string, string | undefined>) => Promise<void>;
}


function outputPath(pattern: string, id: string | null | undefined, input: unknown, at: string) {
  let skip = false;
  const invalid = (message: string): never => { throw new ResolveError([{ code: "output-path-invalid", message, path: at }]); };
  const result = pattern.replace(/\{([^{}]*)\}/g, (_, name: string) => {
    if (!/^[A-Za-z_][A-Za-z0-9_-]*(\.[A-Za-z_][A-Za-z0-9_-]*)*$/.test(name)) invalid(`'{${name}}' of the output '${pattern}' is not a placeholder ({id} or {<name>[.<name>...]})`);
    const value = name === "id" ? id : name.split(".").reduce<unknown>((v, key) => (v as Record<string, unknown>)?.[key], input);
    if (typeof value === "string" || Number.isInteger(value)) return String(value);
    skip = true;
    return "";
  });
  if (skip) return;
  if (result.includes("\\") || result.split("/").some(s => !s || s === "." || s === "..")) invalid(`the output path '${result}' must be relative and have no empty segment, '.', '..' or '\\'`);
  return result;
}

export async function generateFiles(dsl: unknown, bindings: readonly GenerateBinding[], options: GenerateRun = {}): Promise<GeneratedFile[]> {
  if (!bindings.length) return [];
  const configuration = options.configuration && bindings.some(b => b.input.contract === contracts["foo.log.contracts.agent.team"].key)
    ? configurationDocuments(dsl, options.configuration) : undefined;
  // 構成ファイルや索引の追加で scope が変わる場合だけ、描画用に別の参照関係を組む。
  const { instances, run } = options.prepared && !configuration && options.navigationIndex === undefined
    ? options.prepared : await operations(dsl, configuration, options.navigationIndex);
  const { createRenderersSync, helperOperations } = await import("../generated/behaviors/renderers.js");
  const { templateHelpers } = await import("../render-runtime/helpers.js");
  const renderers = createRenderersSync({ helpers: templateHelpers, operations: await helperOperations(run) });
  const renderer = renderers["foo.log.contracts.agent-contracts.template"];
  const pending = new Map<string, { at: string; who: string; content: string; binding: GenerateBinding }>();
  const values = new Map<string, unknown>();
  const templates = new Map<string, { template?: string }>();
  for (const [n, binding] of bindings.entries()) {
    const at = "ssot.config.yaml#/generate/" + n;
    const { input } = binding;
    if (input.when === false) continue;
    const template = binding.resources!.template;

    try {
      for (const [i, instance] of instances.entries()) {
        if (input.contract !== contracts[instance.contract.id].key) continue;
        const id = instance.templateId;
        if (input.include && (!id || !input.include.includes(id)) || id && input.exclude?.includes(id)) continue;
        if (binding.output.includes("{id}")) {
          if (!id) throw new ResolveError([{ code: "instance-without-id", message: `the Instance ${instance.location} has no ID, so {id} of the output cannot be filled`, path: instance.location }]);
          if (!/^[A-Za-z0-9._-]+$/.test(id) || id === "." || id === "..") {
            throw new ResolveError([{ code: "output-path-invalid", message: `the ID '${id}' of the Instance ${instance.location} cannot be part of a file name (allowed: letters, digits, '.', '_' and '-')`, path: at + "/output" }]);
          }
        }
        const who = id ? id + " (" + instance.location + ")" : instance.location;
        const request = () => {
          let resources = templates.get(template);
          if (!resources) {
            try { resources = { template: options.texts?.[template] ?? io.readText(template) }; }
            catch { resources = {}; } // 欠けたリソースは Renderer が診断する。
            templates.set(template, resources);
          }
          return { resources, values: input.values };
        };
        let content: string;
        let path: string | undefined;
        if (input.operation && !binding.output.includes("{")) {
          path = outputPath(binding.output, id, {}, at);
          content = (await renderer.renderOperation(run, i, input.operation, at, request())).content;
        } else {
          const key = i + ":" + (input.operation ?? "");
          if (!values.has(key)) values.set(key, input.operation ? await (await run.prepare(i, input.operation, at)).runAsync() : instance.value);
          const value = values.get(key);
          path = outputPath(binding.output, id, { ...value as object, ...input.values }, at);
          if (path === undefined) continue;
          content = renderer.render(value, request()).content;
        }
        if (path === undefined) continue;
        if (options.reserved?.has(absolutePath(path))) {
          throw new ResolveError([{ code: "output-conflict", message: `the binding ${at} and an output of a binding write the same file '${path}'`, path: at + "/output" }]);
        }
        const other = pending.get(path);
        if (other) {
          const writers = other.at === at ? `the Instances ${other.who} and ${who} of the binding ${at}` : `the bindings ${other.at} and ${at}`;
          throw new ResolveError([{ code: "output-conflict", message: `${writers} write the same file '${path}'`, path: at + "/output" }]);
        }
        pending.set(path, { at, who, content, binding });
      }
    } catch (error) {
      if (!(error instanceof Error) || error.name !== "RenderError" || !("code" in error)) throw error;
      const code = "render-" + String(error.code).toLowerCase().replaceAll("_", "-");
      throw new ResolveError([{ code, message: error.message, path: at }]);
    }
  }
  await options.beforeWrite?.(new Map(Array.from(pending, ([path, { content, binding }]) => [absolutePath(path), outputContent(content, binding.skipEmpty)])));
  return Array.from(pending, ([path, { content, binding }]) => {
    const { mode, skipEmpty } = binding;
    const file = syncRendered(io, path, content, { check: options.mode === "check" || options.mode === "content", skipEmpty, mode: mode ? parseInt(mode, 8) : undefined });
    const text = options.mode === "content" ? outputContent(content, skipEmpty) : undefined;
    return { ...file, path: absolutePath(path), ...(text === undefined ? {} : { content: text }) };
  });
}
