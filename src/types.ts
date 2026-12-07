/**
 * The types of an agent-contracts DSL document, of the configuration and of a software binding.
 *
 * The type of each element is generated from its Contract (contracts/, `npm run types:generate`: the Schema is the
 * only definition of a member, and a member that holds elements of another Contract names the Contract with
 * `x-ssot-type`). This module re-exports the generated types and gives the names of the members that the consumers
 * name.
 */
import type {
  AgentContractsConfig,
  Check,
  Dsl,
  Guardrail,
  GuardrailPolicy,
  Policy,
  SoftwareBinding,
  System,
  Workflow,
  Agent,
  XExtensionDecl,
} from "./generated/contract-types.js";

export type {
  Agent,
  AgentContractsConfig,
  ArtifactBindingConfig,
  Artifact,
  Check,
  Command,
  ContextType,
  DecisionStep,
  DelegateStep,
  Dsl,
  EscalationCriterion,
  EvaluateStep,
  EventMappingLink,
  EventMappingSpan,
  ExecutionStep,
  GateStep,
  Guardrail,
  GuardrailPolicy,
  HandoffStep,
  HandoffType,
  ModelClass,
  Policy,
  Prerequisite,
  Retry,
  Rule,
  Section,
  SoftwareBinding,
  System,
  Task,
  TeamConfig,
  TeamImport,
  TeamInterfaceAcceptWorkflow,
  TeamTaskStep,
  Tool,
  Validation,
  ValidationKind,
  ValidationStep,
  Workflow,
  WorkflowStep,
  XExtensionDecl,
} from "./generated/contract-types.js";

// The members of a Contract's type that the consumers name.
export type TeamInterface = NonNullable<Dsl["team_interface"]>;
export type ExternalParticipant = NonNullable<Workflow["external_participants"]>[number];
export type MemoryCapability = NonNullable<Agent["memory"]>;
export type Components = Dsl["components"];
export type ScopeNodeType = NonNullable<XExtensionDecl["scope"]>[number];
export type ContextLoading = System["context_loading"];
export type Extends = Dsl["extends"];
export type VersionLiteral = Dsl["version"];

export type BindingOutput = NonNullable<SoftwareBinding["outputs"]>[string];
export type BindingRenderTarget = NonNullable<SoftwareBinding["renders"]>[number];
export type Matcher = NonNullable<Check["matcher"]>;
export type Reporting = NonNullable<SoftwareBinding["reporting"]>;
export type EventMappingRule = NonNullable<SoftwareBinding["event_mapping"]>[string];

export type GuardrailScope = Guardrail["scope"];
export type GuardrailPolicyRule = GuardrailPolicy["rules"][number];
export type ActionValue = Exclude<GuardrailPolicyRule["action"], object>;
export type ConditionalAction = Extract<GuardrailPolicyRule["action"], object>;
export type Action = GuardrailPolicyRule["action"];
export type GuardrailPolicyRuleEscalation = NonNullable<GuardrailPolicyRule["escalation"]>;
export type PolicyWhen = Policy["when"];

export type RenderTarget = AgentContractsConfig["renders"][number];
export type AuditConfig = AgentContractsConfig["audit"];
export type ArtifactCoverageConfig = AgentContractsConfig["artifact_coverage"];

// The merge operators of a document that extends another one (`$append`, `$prepend`, `$insert_after`, `$replace`,
// `$remove`; their meaning is that of the composition of ssot-contracts, docs/composition.md).

export interface AppendOperator {
  $append: Record<string, unknown>;
}

export interface PrependOperator {
  $prepend: Record<string, unknown>;
}

export interface InsertAfterOperator {
  $insert_after: { after: string; entries: Record<string, unknown> };
}

export interface ReplaceOperator {
  $replace: unknown;
}

export interface RemoveOperator {
  $remove: (string | { id: string })[];
}

export type MergeableRecord<T> =
  | Record<string, T>
  | AppendOperator
  | PrependOperator
  | InsertAfterOperator
  | ReplaceOperator
  | RemoveOperator;
