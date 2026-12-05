export type * from "./types.js";
export type {
  AppendOperator,
  InsertAfterOperator,
  MergeableRecord,
  PrependOperator,
  RemoveOperator,
  ReplaceOperator,
} from "./resolver/merge-operators.js";
export { SCOPE_NODE_TYPES, ITERABLE_CONTEXT_TYPES } from "./context-types.js";
export { resolveAllOf } from "./json-schema/resolve-all-of.js";
export { resolveSchemaRefs } from "./json-schema/resolve-schema-refs.js";
export { expandDefaults } from "./ssot/index.js";
export { loadDsl, DslLoadError, type LoadResult } from "./loader/index.js";
export { resolve, mergeDsl, resolveBase, resolveBound, resolveArtifactBinding, resolveAgentEffects, resolveTaskEffects, resolveToolEffects, isNarrowOnlyOverride, collectAgentArtifactProducers, collectAgentArtifactConsumers, normalizeDerivedFrom, type EffectiveEffects, MergeError, CloneError, BaseResolveError, type ResolveResult, type BoundResolveOptions, type BoundResolveResult, type ArtifactBindingDiagnostic, type ArtifactBindingResult } from "./resolver/index.js";
export { validateSchema, checkReferences, validateHandoffSchemas, type SchemaValidationResult, type DiagnosticMessage, type ReferenceDiagnostic } from "./validator/index.js";
export { lint, builtinRules, yamlReservedKeySafetyRule, type LintRule, type LintDiagnostic, type Severity } from "./linter/index.js";
export {
  renderFromConfig,
  checkDriftFromConfig,
  buildGlobalContext,
  buildSystemContext,
  buildPerAgentContext,
  buildTaskContext,
  buildArtifactContext,
  buildToolContext,
  buildValidationContext,
  buildHandoffTypeContext,
  buildWorkflowContext,
  buildPolicyContext,
  buildGuardrailContext,
  buildGuardrailPolicyContext,
  type GlobalContext,
  type SystemContext,
  type PerAgentContext,
  type PerTaskContext,
  type PerArtifactContext,
  type PerToolContext,
  type PerValidationContext,
  type PerHandoffTypeContext,
  type PerWorkflowContext,
  type PerPolicyContext,
  type PerGuardrailContext,
  type PerGuardrailPolicyContext,
  type MergedBehavioralSpec,
  type DelegatableTaskView,
  type HandoffRoleView,
  type HandoffFieldView,
  type EntityGuardrailEntry,
  type EntityValidationEntry,
  resolveEffectiveGuardrails,
  resolveEntityValidations,
} from "./renderer/index.js";
export {
  loadBindings,
  loadConfig,
  resolveDslPath,
  ConfigLoadError,
  type LoadedBinding,
  type ResolvedConfig,
  type ResolvedArtifactBinding,
  type ResolvedRenderTarget,
  CONTEXT_TYPES,
} from "./config/index.js";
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
