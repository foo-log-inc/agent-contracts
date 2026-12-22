import { loadInstances, memorySource, parseYaml, validate } from "ssot-contracts";
import { compiledBehaviors } from "../../src/generated/behaviors/index.js";
import { contractTexts } from "./contract-texts.js";

const CONTRACTS = contractTexts();

/**
 * The Schemas of the Contracts of contracts/, for the tests that state what a Schema accepts and rejects.
 *
 * `contractSchema("foo.log.contracts.agent.agent")` reads a value as the Instance of the Contract and returns what ssot-contracts
 * reports: `parse` resolves to the value with the defaults of the Schema applied, and rejects with the violations of
 * the Schema; `safeParse` resolves to `{ success, data | error }`. `partOf` does the same for a part of the value of
 * a Contract (an entry of `outputs` of a binding, a rule of a guardrail policy): the value is put at `path` of a
 * valid document of the Contract, so that only the part is under test.
 */

type Json = Record<string, unknown>;

const FILE = "instance.yaml";

const CONTRACT_DOCUMENTS: Readonly<Record<string, unknown>> = Object.fromEntries(
  Object.entries(CONTRACTS)
    .filter(([path]) => path !== "contracts/ssot.config.yaml")
    .map(([path, text]) => [path, path.endsWith(".yaml") ? parseYaml(text, path)[0] : text]),
);

interface Binding {
  select?: string;
  [member: string]: unknown;
}

/** contracts/ssot.config.yaml: its bindings and the Leaves that the Behaviors call (`leaves`: their modules are among the files). */
const CONFIG = parseYaml(CONTRACTS["contracts/ssot.config.yaml"], "contracts/ssot.config.yaml")[0] as { leaves?: Record<string, string>; instances: Binding[] };

/**
 * The file of an empty DSL document that the bindings of the elements of a DSL document (those of
 * contracts/ssot.config.yaml with a `select`) select: the Behaviors of the Contracts read the members that these
 * bindings add (`members`), which are members of the types of the Behaviors only through the bindings of the
 * configuration (docs/config.md of ssot-contracts, `members`). The document is empty, so they bind no element.
 */
const ELEMENTS_FILE = "elements.yaml";
const ELEMENT_BINDINGS: readonly Binding[] = CONFIG.instances
  .filter((b) => b.select !== undefined)
  .map(({ files: _files, compose: _compose, ...b }) => ({ ...b, files: [ELEMENTS_FILE] }));

export interface SchemaIssue {
  message: string;
  path: (string | number)[];
}

export type SafeParseResult<T> = { success: true; data: T } | { success: false; error: { issues: SchemaIssue[] } };

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** `document` with `value` put at `path` (an object or an array is created where there is none). */
function setAt(document: unknown, path: (string | number)[], value: unknown): unknown {
  if (path.length === 0) return value;
  const root = clone(document);
  let at = root as Record<string | number, unknown>;
  path.slice(0, -1).forEach((token, i) => {
    if (typeof at[token] !== "object" || at[token] === null) at[token] = typeof path[i + 1] === "number" ? [] : {};
    at = at[token] as Record<string | number, unknown>;
  });
  at[path[path.length - 1]] = clone(value);
  return root;
}

function valueAt(document: unknown, path: (string | number)[]): unknown {
  return path.reduce<unknown>((at, token) => (at as Record<string | number, unknown> | undefined)?.[token], document);
}

function tokensOf(pointer: string): (string | number)[] {
  if (pointer === "") return [];
  return pointer
    .slice(1)
    .split("/")
    .map((t) => t.replace(/~1/g, "/").replace(/~0/g, "~"))
    .map((t) => (/^\d+$/.test(t) ? Number(t) : t));
}

async function readAs(contract: string, document: unknown, path: (string | number)[]): Promise<SafeParseResult<never>> {
  const source = memorySource({
    config: {
      contracts: ["contracts"],
      ...(CONFIG.leaves === undefined ? {} : { leaves: CONFIG.leaves }),
      instances: [{ files: [FILE], contract: `${contract}@1.0.0`, id: "x", scope: "document", compose: { defaults: true } }, ...ELEMENT_BINDINGS],
    } as never,
    files: { ...CONTRACT_DOCUMENTS, [FILE]: clone(document), [ELEMENTS_FILE]: {} },
  });
  const report = await validate(source, {}, { behaviors: compiledBehaviors });
  const errors = (report.violations as unknown as { kind: string; severity: string; path?: string; reason: string }[]).filter(
    (v) => v.kind === "schema" && v.severity === "error",
  );
  if (errors.length > 0) {
    return { success: false, error: { issues: errors.map((v) => ({ message: v.reason, path: tokensOf(v.path ?? "") })) } };
  }
  const [instance] = loadInstances(source);
  return { success: true, data: valueAt(instance.value, path) as never };
}

/** A reader of the part of the value of `contract` at `path`, in a document that is `base` apart from the part. */
export function partOf(contract: string, base: Json, path: (string | number)[] = []) {
  const read = (value: unknown): Promise<SafeParseResult<never>> => readAs(contract, setAt(base, path, value), path);
  return {
    async safeParse<T = any>(value: unknown): Promise<SafeParseResult<T>> { // eslint-disable-line @typescript-eslint/no-explicit-any
      return (await read(value)) as SafeParseResult<T>;
    },
    async parse<T = any>(value: unknown): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
      const result = await read(value);
      if (!result.success) throw new Error(result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n"));
      return result.data as T;
    },
  };
}

/** A reader of the whole value of `contract`. */
export function contractSchema(contract: string) {
  return partOf(contract, {}, []);
}

// ─── the Contracts, named as the tests refer to them ───────────────────────

export const SystemSchema = contractSchema("foo.log.contracts.agent.system");
export const AgentSchema = contractSchema("foo.log.contracts.agent.agent");
export const RuleSchema = contractSchema("foo.log.contracts.agent.rule");
export const EscalationCriterionSchema = contractSchema("foo.log.contracts.agent.escalation-criterion");
export const PrerequisiteSchema = contractSchema("foo.log.contracts.agent.prerequisite");
export const TaskSchema = contractSchema("foo.log.contracts.agent.task");
export const ExecutionStepSchema = contractSchema("foo.log.contracts.agent.execution-step");
export const ArtifactSchema = contractSchema("foo.log.contracts.agent.artifact");
export const ToolSchema = contractSchema("foo.log.contracts.agent.tool");
export const ValidationSchema = contractSchema("foo.log.contracts.agent.validation");
export const HandoffTypeSchema = contractSchema("foo.log.contracts.agent.handoff-type");
export const WorkflowSchema = contractSchema("foo.log.contracts.agent.workflow");
export const WorkflowStepSchema = contractSchema("foo.log.contracts.agent.workflow-step");
export const PolicySchema = contractSchema("foo.log.contracts.agent.policy");
export const GuardrailSchema = contractSchema("foo.log.contracts.agent.guardrail");
export const GuardrailPolicySchema = contractSchema("foo.log.contracts.agent.guardrail-policy");
export const TeamImportSchema = contractSchema("foo.log.contracts.agent.team-import");
export const AgentContractsConfigSchema = contractSchema("foo.log.contracts.agent.config");
export const SoftwareBindingSchema = contractSchema("foo.log.contracts.agent.binding");

// ─── parts of the value of a Contract ──────────────────────────────────────

const DSL = { version: 1, system: { id: "s", name: "S", default_workflow_order: [] } };
const BINDING = { software: "s", version: 1 };
const POLICY_RULE = { guardrail: "g", severity: "info", action: "block" };

export const TeamInterfaceSchema = partOf("foo.log.contracts.agent.dsl", DSL, ["team_interface"]);
export const ContextTypeSchema = partOf("foo.log.contracts.agent.config", { dsl: "d.yaml", renders: [{ template: "t", output: "o" }] }, ["renders", 0, "context"]);
export const BindingOutputSchema = partOf("foo.log.contracts.agent.binding", BINDING, ["outputs", "o"]);
export const BindingRenderTargetSchema = partOf("foo.log.contracts.agent.binding", BINDING, ["renders", 0]);
export const CheckSchema = partOf("foo.log.contracts.agent.binding", BINDING, ["guardrail_impl", "g", "checks", 0]);
export const MatcherSchema = partOf("foo.log.contracts.agent.binding", { ...BINDING, guardrail_impl: { g: { checks: [{}] } } }, ["guardrail_impl", "g", "checks", 0, "matcher"]);
export const ReportingSchema = partOf("foo.log.contracts.agent.binding", BINDING, ["reporting"]);
export const GuardrailPolicyRuleSchema = partOf("foo.log.contracts.agent.guardrail-policy", {}, ["rules", 0]);
export const GuardrailPolicyRuleEscalationSchema = partOf("foo.log.contracts.agent.guardrail-policy", { rules: [POLICY_RULE] }, ["rules", 0, "escalation"]);
