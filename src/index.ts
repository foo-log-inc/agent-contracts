export type * from "./types.js";
export { SCOPE_NODE_TYPES, ITERABLE_CONTEXT_TYPES } from "./context-types.js";
export { flattenAllOf as resolveAllOf } from "./generated/behaviors/check-support.js";
export {
  deriveDsl,
  expandDefaults,
  resolveDsl,
  type ArtifactRegistryBinding,
  type CompositionFinding,
  type ConfigurationRun,
  type DslDerivation,
  type EffectiveEffects,
  type GeneratedFile,
  type PromptContextKind,
  type ResolveResult,
  type SlotLink,
} from "./ssot/index.js";
export { validateSchema, type SchemaValidationResult, type DiagnosticMessage } from "./ssot/validate.js";
export type { LintDiagnostic, Severity } from "./ssot/index.js";
export {
  loadBindings,
  loadConfig,
  resolveDslPath,
  renderTargets,
  madeFiles,
  driftFiles,
  ConfigLoadError,
  type LoadedBinding,
  type RenderTargetRun,
  type RenderTargetsOptions,
  type ResolvedConfig,
  type ResolvedArtifactBinding,
  type ResolvedRenderTarget,
  CONTEXT_TYPES,
} from "./ssot/config.js";
export { score, type ScoreResult, type DimensionResult } from "./scorer/index.js";
export {
  buildNavigationIndex,
  type ProjectNavigationIndex,
  type CompiledArtifactNode,
  type ArtifactOperation,
  type ArtifactRoute,
  type ArtifactRouteStep,
} from "./navigation-index/index.js";
export {
  runAudit,
  runAllAudits,
  buildAuditContext,
  formatAuditResult,
  formatAuditResults,
  computeExitCode,
  type AuditRunResult,
  type AuditType,
  type AuditConfig as AuditRunConfig,
  type AuditOptions,
  type OutputFormat as AuditOutputFormat,
} from "./auditor/index.js";
export {
  generateGuardrails,
  resolveChecks,
  resolveBindingTargetPath,
  type GenerateGuardrailsOptions,
  type ResolvedCheck,
  type BindingGenerationContext,
  type GuardrailGenerationContext,
  type GenerateResult,
  type GenerateDiagnostic,
  type ResolveChecksResult,
  type PathResolveResult,
} from "./guardrail-generator/index.js";
export {
  enumerateProjectFiles,
  matchFileToArtifacts,
  buildCoverageReport,
  formatCoverageText,
  type ArtifactCoverageReport,
  type ArtifactCoverageSummary,
  type ArtifactFileInfo,
  type OverlappingFile,
  type PerArtifactEntry,
} from "./artifact-coverage/index.js";
