import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type {
  AgentContractsConfig,
  ArtifactBindingConfig,
  ArtifactCoverageConfig,
  AuditConfig,
  ContextType,
  RenderTarget,
  SoftwareBinding,
  TeamConfig,
} from "../types.js";
import { checkDocument, composeFile, type DocumentKind } from "./index.js";

/**
 * The configuration file (agent-contracts.config.yaml) and the binding files it names. Each file is composed by
 * ssot-contracts as contracts/ssot.config.yaml declares (the teams of the configuration take the members of the team
 * `_defaults`; a binding takes those of the binding it `extends`), checked against its Contract (agent.config,
 * agent.binding) with the `default` of its Schema applied, and the paths of the configuration are resolved against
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
}

export interface ResolvedArtifactBinding {
  source: string;
  mappings?: Record<string, string>;
}

export interface ResolvedTeamConfig {
  dsl: string;
  vars?: Record<string, string>;
  bindings: string[];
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

/** The team whose members the other teams take (the `parent` of the `inherit` of agent.config in contracts/ssot.config.yaml): it is not a team of its own. */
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

/** The teams of the configuration (each with the members it took from `_defaults`), their paths resolved against `configDir`. */
function resolveTeamConfigs(
  teams: Record<string, TeamConfig | undefined>,
  configDir: string,
): Record<string, ResolvedTeamConfig> {
  const result: Record<string, ResolvedTeamConfig> = {};

  for (const [key, team] of Object.entries(teams)) {
    if (key === DEFAULTS_TEAM || team === undefined) continue;

    result[key] = {
      dsl: resolve(configDir, team.dsl!),
      bindings: team.bindings.map((b) => resolve(configDir, b)),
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

  const renders = config.renders.map((r) => ({
    ...r,
    template: resolve(configDir, r.template),
    output: resolve(configDir, r.output),
  }));

  if (config.teams) {
    return {
      dsl: "",
      vars: undefined,
      renders,
      configDir,
      bindings: [],
      activeGuardrailPolicy: undefined,
      paths: undefined,
      teams: resolveTeamConfigs(config.teams, configDir),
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
