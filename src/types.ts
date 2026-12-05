/**
 * The types of an agent-contracts DSL document, of the configuration and of a software binding.
 *
 * The type of each element is generated from its Contract (contracts/, `npm run types:generate`: the Schema is the
 * only definition of a member). This module is where the names are given to the consumers and where the members
 * that hold elements of another Contract are typed: the Schema of a Contract does not check what the Contract of
 * the element checks (an element is the Instance of its own Contract and is checked there, once), so the generated
 * type of a member such as `Agent["rules"]` is `unknown[]` and the element type is named here.
 */
import type {
  AgentContractsConfig,
  Agent as GeneratedAgent,
  Check,
  Command,
  Dsl as GeneratedDsl,
  EscalationCriterion,
  ExecutionStep,
  Guardrail,
  GuardrailPolicy,
  HandoffType,
  Artifact,
  Policy,
  Prerequisite,
  Rule,
  System,
  Task as GeneratedTask,
  TeamImport,
  TeamInterfaceAcceptWorkflow,
  Tool as GeneratedTool,
  Validation,
  Workflow as GeneratedWorkflow,
  WorkflowStep,
  SoftwareBinding,
  XExtensionDecl,
} from "./generated/contract-types.js";

export type {
  AgentContractsConfig,
  ArtifactBindingConfig,
  Artifact,
  Check,
  Command,
  ContextType,
  DecisionStep,
  DelegateStep,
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
  TeamConfig,
  TeamImport,
  TeamInterfaceAcceptWorkflow,
  TeamTaskStep,
  Validation,
  ValidationKind,
  ValidationStep,
  WorkflowStep,
  XExtensionDecl,
} from "./generated/contract-types.js";

/** `T` with the members of `E` retyped. A member of `E` that `T` does not have is a type error. */
type Retyped<T, E extends { [K in keyof E]: K extends keyof T ? unknown : never }> = Omit<T, keyof E> & E;

export type Agent = Retyped<
  GeneratedAgent,
  { rules?: Rule[]; escalation_criteria?: EscalationCriterion[]; prerequisites?: Prerequisite[] }
>;

export type Task = Retyped<
  GeneratedTask,
  { execution_steps?: ExecutionStep[]; rules?: Rule[]; escalation_criteria?: EscalationCriterion[] }
>;

export type Tool = Retyped<GeneratedTool, { commands: Command[] }>;

export type Workflow = Retyped<GeneratedWorkflow, { steps: WorkflowStep[] }>;

type GeneratedTeamInterface = NonNullable<GeneratedDsl["team_interface"]>;

export type TeamInterface = Retyped<
  GeneratedTeamInterface,
  { accepts?: Retyped<NonNullable<GeneratedTeamInterface["accepts"]>, { workflows: Record<string, TeamInterfaceAcceptWorkflow> }> }
>;

export type Dsl = Retyped<
  GeneratedDsl,
  {
    system: System;
    agents: Record<string, Agent>;
    tasks: Record<string, Task>;
    artifacts: Record<string, Artifact>;
    tools: Record<string, Tool>;
    validations: Record<string, Validation>;
    handoff_types: Record<string, HandoffType>;
    team_interface?: TeamInterface;
    imports?: Record<string, TeamImport>;
    workflow: Record<string, Workflow>;
    policies: Record<string, Policy>;
    guardrails: Record<string, Guardrail>;
    guardrail_policies: Record<string, GuardrailPolicy>;
    extensions: Record<string, XExtensionDecl>;
  }
>;

// The members of a Contract's type that the consumers name.
export type ExternalParticipant = NonNullable<GeneratedWorkflow["external_participants"]>[number];
export type MemoryCapability = NonNullable<GeneratedAgent["memory"]>;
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
