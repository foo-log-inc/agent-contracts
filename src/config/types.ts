/**
 * The types of the configuration file. The configuration as written (`AgentContractsConfig`, `TeamConfig`, ...) is
 * generated from the Contract agent.config (contracts/config.contract.yaml); the resolved configuration, whose paths
 * are resolved against the directory of the file, is what the loader returns.
 */
import type {
  AgentContractsConfig,
  ArtifactBindingConfig,
  ArtifactCoverageConfig,
  AuditConfig,
  ContextType,
  RenderTarget,
  TeamConfig,
} from "../types.js";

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
