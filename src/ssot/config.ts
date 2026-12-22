import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type {
  AgentContractsConfig,
  ArtifactBindingConfig,
  ArtifactCoverageConfig,
  AuditConfig,
  ContextType,
  Dsl,
  RenderTarget,
  SoftwareBinding,
  TeamConfig,
} from "../types.js";
import { buildNavigationIndex } from "../navigation-index/builder.js";
import {
  checkDocument,
  composeFile,
  deriveDsl,
  generateFiles,
  inlineTemplateFile,
  PROMPT_CONTEXT_CONTRACTS,
  rootPath,
  teamInstanceOf,
  TEMPLATE_RENDERER,
  type ConfigurationRun,
  type DocumentKind,
  type DocumentCheck,
  type GenerateBinding,
  type GeneratedFile,
  type GenerateRun,
} from "./index.js";

/**
 * The configuration file (agent-contracts.config.yaml) and the binding files it names. Each file is composed by
 * ssot-contracts as contracts/ssot.config.yaml declares (the teams of the configuration take the members of the team
 * `_defaults`; a binding takes those of the binding it `extends`), checked against its Contract (foo.log.contracts.agent.config,
 * foo.log.contracts.agent.binding) with the `default` of its Schema applied, and the paths of the configuration are resolved against
 * the directory of its file: a path of the configuration is relative to that directory, which the composition (whose
 * paths are relative to the root of its source) does not know of.
 */

export { CONTEXT_TYPES, ITERABLE_CONTEXT_TYPES } from "../context-types.js";
export type {
  AgentContractsConfig,
  ArtifactBindingConfig,
  ArtifactCoverageConfig,
  AuditConfig,
  ContextType,
  RenderTarget,
  TeamConfig,
};

export interface ResolvedRenderTarget {
  template: string;
  context: ContextType;
  output: string;
  include?: string[];
  exclude?: string[];
  skip_empty?: boolean;
  runtime?: string;
  /** The place of the target in the configuration (`renders[<n>]`, `teams.<team>.renders[<n>]`), which a fault of the target names */
  at?: string;
}

/**
 * A render target of a run (the `renders` of a configuration, resolved, and of a binding file): the template, as a
 * file (absolute, or relative to the working directory) or as text, the kind of its context, the output file
 * (absolute, or relative to the working directory) with the values of the context in it (`{<context>.<member>}`),
 * the IDs of the elements it renders (`include`) or does not render (`exclude`), whether an empty output makes no
 * file (`skip_empty`), the members added to the context of each template (`values`), whether the files it
 * writes are executable (`executable`, of the `renders` of a binding file), the runtime whose rules it renders
 * (`runtime`: one of the top-level runtimes of the DSL, or `none`), and its place in the configuration (`at`).
 */
export interface RenderTargetRun {
  template?: string;
  inline_template?: string;
  context: ContextType;
  output: string;
  include?: string[];
  exclude?: string[];
  skip_empty?: boolean;
  values?: Record<string, unknown>;
  executable?: boolean;
  runtime?: string;
  at?: string;
}

export interface ResolvedArtifactBinding {
  source: string;
  mappings?: Record<string, string>;
}

export interface ResolvedTeamConfig {
  dsl: string;
  vars?: Record<string, string>;
  bindings: string[];
  /** The render targets of the team: its own and those of `_defaults` (concatenated), else those of the configuration as a whole */
  renders: ResolvedRenderTarget[];
  activeGuardrailPolicy?: string;
  paths?: Record<string, string>;
  interfaceOutput?: string;
  artifactBinding?: ResolvedArtifactBinding;
}

export interface ResolvedConfig {
  dsl: string;
  vars?: Record<string, string>;
  renders: ResolvedRenderTarget[];
  configDir: string;
  bindings: string[];
  activeGuardrailPolicy?: string;
  paths?: Record<string, string>;
  teams?: Record<string, ResolvedTeamConfig>;
  audit?: AuditConfig;
  artifactCoverage?: { exclude_patterns: string[] };
  artifactBinding?: ResolvedArtifactBinding;
}

export interface LoadedBinding {
  filePath: string;
  binding: SoftwareBinding;
}

export class ConfigLoadError extends Error {
  constructor(
    message: string,
    public readonly filePath?: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "ConfigLoadError";
  }
}

const DEFAULT_CONFIG_NAME = "agent-contracts.config.yaml";

/** The team whose members the other teams take (the `parent` of the `inherit` of foo.log.contracts.agent.config in contracts/ssot.config.yaml): it is not a team of its own. */
const DEFAULTS_TEAM = "_defaults";

/**
 * The document of `kind` in the file at `path`, composed and checked against its Contract, with the `default` of
 * its Schema applied. A fault of the composition (the code of ssot-contracts and its message) and a violation of the
 * Schema (`<what> in <path>:` and a line for each) are a ConfigLoadError.
 */
async function loadDocument(kind: DocumentKind, path: string, what: string): Promise<unknown> {
  let composed: unknown;
  try {
    composed = composeFile(kind, path).value;
  } catch (error) {
    throw new ConfigLoadError(error instanceof Error ? error.message : String(error), path, { cause: error });
  }
  const checked = await checkDocument(kind, composed);
  if (checked.value === undefined) {
    const issues = checked.diagnostics.map((d) => `  ${d.path}: ${d.message}`).join("\n");
    throw new ConfigLoadError(`${what} in ${path}:\n${issues}`, path);
  }
  return checked.value;
}

function resolveArtifactBindingConfig(
  binding: ArtifactBindingConfig | undefined,
  configDir: string,
): ResolvedArtifactBinding | undefined {
  if (binding === undefined) {
    return undefined;
  }

  if (typeof binding === "string") {
    return { source: resolve(configDir, binding) };
  }

  return {
    source: resolve(configDir, binding.source),
    mappings: binding.mappings,
  };
}

/**
 * The render targets `renders` of the configuration, their template and output resolved against `configDir`, each
 * with its place in the configuration (`<at>[<n>]`).
 */
function resolveRenders(renders: readonly RenderTarget[], configDir: string, at: string): ResolvedRenderTarget[] {
  return renders.map((r, n) => ({
    ...r,
    template: resolve(configDir, r.template),
    output: resolve(configDir, r.output),
    at: `${at}[${n}]`,
  }));
}

/**
 * The teams of the configuration (each with the members it took from `_defaults`), their paths resolved against
 * `configDir`. The render targets of a team are those it has after the composition (its own after those of
 * `_defaults`), only those; a team that has none (neither it nor `_defaults` writes `renders`) has those of the
 * configuration as a whole (`renders`, resolved).
 */
function resolveTeamConfigs(
  teams: Record<string, TeamConfig | undefined>,
  configDir: string,
  renders: ResolvedRenderTarget[],
): Record<string, ResolvedTeamConfig> {
  const result: Record<string, ResolvedTeamConfig> = {};

  for (const [key, team] of Object.entries(teams)) {
    if (key === DEFAULTS_TEAM || team === undefined) continue;

    result[key] = {
      dsl: resolve(configDir, team.dsl!),
      bindings: team.bindings.map((b) => resolve(configDir, b)),
      renders: team.renders === undefined ? renders : resolveRenders(team.renders, configDir, `teams.${key}.renders`),
      vars: team.vars,
      activeGuardrailPolicy: team.active_guardrail_policy,
      paths: team.paths,
      interfaceOutput: team.interface_output
        ? resolve(configDir, team.interface_output)
        : undefined,
      artifactBinding: resolveArtifactBindingConfig(team.artifact_binding, configDir),
    };
  }

  return result;
}

/** The configuration file (absolute): `configPath` (absolute, or relative to the working directory), or agent-contracts.config.yaml of the working directory. */
export function configFileOf(configPath?: string): string {
  return resolve(configPath ?? DEFAULT_CONFIG_NAME);
}

/**
 * The configuration at `configPath` (absolute, or relative to the working directory), or at
 * agent-contracts.config.yaml of the working directory: `null` when that file does not exist.
 */
export async function loadConfig(
  configPath?: string,
): Promise<ResolvedConfig | null> {
  const isExplicit = configPath !== undefined;
  const targetPath = configFileOf(configPath);

  if (!existsSync(targetPath)) {
    if (isExplicit) {
      throw new ConfigLoadError(
        `Config file not found: ${targetPath}`,
        targetPath,
      );
    }
    return null;
  }

  const config = (await loadDocument("config", targetPath, "Invalid config")) as AgentContractsConfig;
  const configDir = dirname(targetPath);

  const renders = resolveRenders(config.renders, configDir, "renders");

  if (config.teams) {
    return {
      dsl: "",
      vars: undefined,
      renders,
      configDir,
      bindings: [],
      activeGuardrailPolicy: undefined,
      paths: undefined,
      teams: resolveTeamConfigs(config.teams, configDir, renders),
      audit: config.audit ?? undefined,
      artifactCoverage: config.artifact_coverage ?? undefined,
    };
  }

  return {
    dsl: resolve(configDir, config.dsl!),
    vars: config.vars,
    renders,
    configDir,
    bindings: (config.bindings ?? []).map((b) => resolve(configDir, b)),
    activeGuardrailPolicy: config.active_guardrail_policy,
    paths: config.paths,
    audit: config.audit ?? undefined,
    artifactCoverage: config.artifact_coverage ?? undefined,
    artifactBinding: resolveArtifactBindingConfig(config.artifact_binding, configDir),
  };
}

/** The Contract (and the operation) whose output is the context of the templates of a kind, without the configuration of the run. */
function contextInputOf(context: ContextType): { contract: string; operation?: string } {
  if (context === "navigation_index") return { contract: "foo.log.contracts.agent.navigation-index@1.0.0" };
  return { contract: `${PROMPT_CONTEXT_CONTRACTS[context]}@1.0.0`, operation: "promptContext" };
}

/**
 * The elements of the kind of a render target that it renders: those of `include` (none for an empty list), or all
 * but those of `exclude`. The context of the system and the navigation index are one, which the lists do not narrow.
 */
function narrowingOf(target: RenderTargetRun): Pick<GenerateBinding["input"], "include" | "exclude" | "when"> {
  if (target.context === "system" || target.context === "navigation_index") return {};
  if (target.include !== undefined) return target.include.length === 0 ? { when: false } : { include: [...new Set(target.include)] };
  return target.exclude === undefined || target.exclude.length === 0 ? {} : { exclude: [...new Set(target.exclude)] };
}

/**
 * The bindings of `generate` of ssot-contracts of the render targets `targets`, in their order: the one place where a
 * render target becomes a binding. Each renders its template (renderers/template.yaml) once for each element of its
 * kind (`forEach: instance`; the system and the navigation index are one), with the output of the operation of the
 * Contract of the kind as the context (promptContext; with `configuration`, the context of the system is the
 * operation systemContext of the configuration or of its team), with `values` added, and `runtime` when the target
 * names one. The output path takes the values of the context: an element without a value that the path names
 * (`{agent.x-path}`) makes no file (`onMissing: skip`). The files of a target with `executable` have the permission
 * bits 0755 (`mode`). A template given as text is a file of the run (`texts`).
 *
 * The runtime of each target is one of `runtimes` (the top-level runtimes of the DSL, after its composition) or
 * `none`, and a DSL that declares runtimes needs it on every target: otherwise a ConfigLoadError names each target at
 * its place in the configuration.
 */
export function generateBindingsOf(
  targets: readonly RenderTargetRun[],
  configuration?: ConfigurationRun,
  runtimes: readonly string[] = [],
): { bindings: GenerateBinding[]; texts: Record<string, string> } {
  const faults = targets.flatMap((target, n) => {
    const at = `${target.at ?? `renders[${n}]`}.runtime`;
    if (target.runtime === undefined) {
      return runtimes.length === 0 ? [] : [`  ${at}: The render target has no runtime; the DSL declares the runtimes ${runtimes.join(", ")} (one of them, or none)`];
    }
    return target.runtime === "none" || runtimes.includes(target.runtime)
      ? []
      : [`  ${at}: Runtime "${target.runtime}" is not one of the runtimes of the DSL (${runtimes.length === 0 ? "it declares none" : runtimes.join(", ")}), nor none`];
  });
  if (faults.length > 0) throw new ConfigLoadError(`Invalid runtime of the render targets:\n${faults.join("\n")}`);
  const texts: Record<string, string> = {};
  const bindings = targets.map((target, n): GenerateBinding => {
    let template: string;
    if (target.inline_template !== undefined) {
      template = inlineTemplateFile(n);
      texts[template] = target.inline_template;
    } else {
      template = rootPath(target.template!);
    }
    const input =
      target.context === "system" && configuration !== undefined
        ? { contract: "foo.log.contracts.agent.team@1.0.0", operation: "systemContext", include: [teamInstanceOf(configuration)] }
        : { ...contextInputOf(target.context), ...narrowingOf(target) };
    const values = target.runtime === undefined ? target.values : { ...target.values, runtime: target.runtime };
    return {
      renderer: TEMPLATE_RENDERER,
      input: {
        ...input,
        forEach: "instance",
        ...(values === undefined ? {} : { values: JSON.parse(JSON.stringify(values)) as Record<string, unknown> }),
      },
      output: rootPath(target.output),
      onMissing: "skip",
      ...(target.skip_empty === true ? { skipEmpty: true } : {}),
      ...(target.executable === true ? { mode: "0755" } : {}),
      resources: { template },
    };
  });
  return { bindings, texts };
}

/** What a render of render targets does with the files (renderTargets): writes them, checks them (`check`), or only returns their content (`dryRun`). */
export interface RenderTargetsOptions {
  /** The configuration whose DSL is rendered: the context of the system has its bindings and the enforcement of its active guardrail policy */
  configuration?: ConfigurationRun;
  /** Writes nothing and reports the files that differ from the output (`drift`) */
  check?: boolean;
  /** Writes nothing and returns the content of each file (`content`) */
  dryRun?: boolean;
  /** Absolute paths that other outputs of the run write: a target that writes one is an output conflict */
  reserved?: ReadonlySet<string>;
  /**
   * The other DSLs whose elements an `include` may name besides those of `dsl` (the DSLs of the other teams). When given,
   * an `include` name of no element of any of them is an error.
   */
  otherDsls?: () => readonly unknown[];
  /** Called once after every target is rendered and before any file is written (GenerateRun.beforeWrite) */
  beforeWrite?: GenerateRun["beforeWrite"];
}

/** The section of the DSL whose elements a render target of each kind renders (the kinds an `include` narrows). */
const INCLUDE_SECTIONS = {
  agent: "agents",
  task: "tasks",
  artifact: "artifacts",
  tool: "tools",
  validation: "validations",
  handoff_type: "handoff_types",
  workflow: "workflow",
  policy: "policies",
  guardrail: "guardrails",
  guardrail_policy: "guardrail_policies",
} as const satisfies Record<Exclude<ContextType, "system" | "navigation_index">, keyof Dsl>;

/** Throws when an `include` of a render target names no element of `dsl` or of `otherDsls`. */
function assertIncluded(dsl: Dsl, targets: readonly RenderTargetRun[], otherDsls: () => readonly unknown[]): void {
  let others: readonly unknown[] | undefined;
  const faults = targets.flatMap((target, n) => {
    const { context } = target;
    if (context === "system" || context === "navigation_index") return [];
    const has = (of: unknown, id: string): boolean => Object.hasOwn((of as Partial<Dsl>)[INCLUDE_SECTIONS[context]] ?? {}, id);
    return (target.include ?? [])
      .filter((id) => !has(dsl, id) && !(others ??= otherDsls()).some((of) => has(of, id)))
      .map((id) => `  ${target.at ?? `renders[${n}]`}.include: "${id}" names no ${context} of the DSL`);
  });
  if (faults.length > 0) throw new ConfigLoadError(`Invalid include of the render targets:\n${faults.join("\n")}`);
}

/**
 * Renders the render targets `targets` of `dsl` (a DSL with the defaults applied) by `generate` of ssot-contracts
 * (generateBindingsOf): writes the files and removes an empty output of a target with `skip_empty`, or with `check`
 * reports each file as `unchanged`, `skipped` or `drift`, or with `dryRun` returns the content of each file without writing.
 * Nothing is written when a target fails. The navigation index of the DSL is built when a target renders it.
 */
export async function renderTargets(dsl: Dsl, targets: readonly RenderTargetRun[], options: RenderTargetsOptions = {}): Promise<GeneratedFile[]> {
  return renderChecked(dsl, targets, options);
}

// 同じ CLI コマンドの直前の検査結果のみを使い、利用者が編集可能な公開 API の引数をキャッシュしない。
export async function renderChecked(dsl: Dsl, targets: readonly RenderTargetRun[], options: RenderTargetsOptions, prepared?: DocumentCheck["prepared"]): Promise<GeneratedFile[]> {
  if (options.otherDsls) assertIncluded(dsl, targets, options.otherDsls);
  const { bindings, texts } = generateBindingsOf(targets, options.configuration, dsl.runtimes);
  const navigationIndex = targets.some((t) => t.context === "navigation_index") ? buildNavigationIndex(dsl, await deriveDsl(dsl)) : undefined;
  const mode = options.check === true ? "check" : options.dryRun === true ? "content" : "write";
  return generateFiles(dsl, bindings, { prepared, configuration: options.configuration, navigationIndex, mode, texts, reserved: options.reserved, beforeWrite: options.beforeWrite });
}

/**
 * The files of a render (renderTargets) that its targets make: a file that is written or has the content already,
 * or with `dryRun` that would be written; not a file of an empty output of a target with `skip_empty`.
 */
export function madeFiles(files: readonly GeneratedFile[]): string[] {
  return files.filter((f) => f.content !== undefined || f.status === "written" || f.status === "unchanged").map((f) => f.path);
}

/** The files of a render with `check` (renderTargets) that differ from the output, are missing, or exist for an empty output of a target with `skip_empty`. */
export function driftFiles(files: readonly GeneratedFile[]): string[] {
  return files.filter((f) => f.status === "drift").map((f) => f.path);
}

/** The binding files at `bindingPaths`, each composed with the bindings it extends. */
export async function loadBindings(
  bindingPaths: string[],
): Promise<LoadedBinding[]> {
  const results: LoadedBinding[] = [];
  for (const filePath of bindingPaths) {
    const binding = (await loadDocument("binding", filePath, "Invalid binding schema")) as SoftwareBinding;
    results.push({ filePath, binding });
  }
  return results;
}

export function resolveDslPath(
  dirArg: string | undefined,
  dirArgDefault: string,
  config: ResolvedConfig | null,
): string {
  if (dirArg !== undefined && dirArg !== dirArgDefault) {
    return resolve(dirArg);
  }
  if (config) {
    return config.dsl;
  }
  return resolve(dirArgDefault);
}
