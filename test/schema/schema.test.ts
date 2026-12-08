import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import { describe, expect, it } from "vitest";
import {
  AgentSchema,
  ArtifactSchema,
  ContextTypeSchema,
  EscalationCriterionSchema,
  ExecutionStepSchema,
  HandoffTypeSchema,
  PolicySchema,
  PrerequisiteSchema,
  RuleSchema,
  SystemSchema,
  TaskSchema,
  TeamImportSchema,
  TeamInterfaceSchema,
  ToolSchema,
  ValidationSchema,
  WorkflowSchema,
  WorkflowStepSchema,
} from "../support/contract-schemas.js";
import { flattenAllOf } from "ssot-contracts";
import { resolveAllOf } from "../../src/index.js";
import { ITERABLE_CONTEXT_TYPES } from "../../src/context-types.js";
import { dslOf } from "../support/dsl.js";
import { schemaErrorsOf } from "../support/contracts.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const fixturesDir = join(__dirname, "../fixtures");

function loadYaml(relativePath: string): unknown {
  const full = join(fixturesDir, relativePath);
  return parseYaml(readFileSync(full, "utf8"));
}

const minimalValidSystem = {
  id: "sys",
  name: "System",
  default_workflow_order: ["a", "b"],
};

const minimalValidAgent = {
  role_name: "Role",
  purpose: "Purpose",
};

const minimalValidTask = {
  description: "Do work",
  target_agent: "agent-1",
  allowed_from_agents: ["agent-1"],
  workflow: "implement",
  input_artifacts: ["art-1"],
  invocation_handoff: "h-in",
  result_handoff: "h-out",
};

const minimalValidArtifact = {
  type: "code",
  owner: "agent-1",
  producers: ["agent-1"],
  editors: ["agent-1"],
  consumers: ["agent-1"],
  states: ["draft"],
};

const minimalValidTool = {
  kind: "cli",
  invokable_by: ["agent-1"],
};

const minimalValidValidation = {
  target_artifact: "art-1",
  kind: "schema" as const,
  executor_type: "tool" as const,
  executor: "tool-1",
  blocking: true,
};

const minimalValidHandoffType = {
  version: 1,
  schema: { type: "object" },
};

const minimalValidWorkflow = {
  steps: [
    {
      type: "handoff" as const,
      handoff_kind: "task-delegation",
    },
    {
      type: "validation" as const,
      validation: "val-1",
    },
    {
      type: "decision" as const,
      on: "some.field",
      branches: { PASS: ["next"], BLOCK: ["stop"] },
    },
  ],
};

const minimalValidPolicy = {
  when: { workflow: "implement" },
};

describe("schema normal cases", () => {
  it("parses SystemSchema", async () => {
    await expect(SystemSchema.parse(minimalValidSystem)).resolves.toBeDefined();
  });

  it("parses system.states array", async () => {
    const s = await SystemSchema.parse({
      ...minimalValidSystem,
      states: ["idle", "work", "maintenance"],
    });
    expect(s.states).toEqual(["idle", "work", "maintenance"]);
  });

  it("defaults system.states to [] when omitted", async () => {
    const s = await SystemSchema.parse(minimalValidSystem);
    expect(s.states).toEqual([]);
  });

  it("parses AgentSchema", async () => {
    const a = await AgentSchema.parse(minimalValidAgent);
    expect(a.can_read_artifacts).toEqual([]);
  });

  it("parses TaskSchema", async () => {
    await expect(TaskSchema.parse(minimalValidTask)).resolves.toBeDefined();
  });

  it("defaults TaskSchema validations to []", async () => {
    const t = await TaskSchema.parse(minimalValidTask);
    expect(t.validations).toEqual([]);
  });

  it("parses TaskSchema with validations", async () => {
    const t = await TaskSchema.parse({ ...minimalValidTask, validations: ["v1", "v2"] });
    expect(t.validations).toEqual(["v1", "v2"]);
  });

  it("parses TaskSchema with model_class", async () => {
    for (const mc of ["fast", "standard", "thinking"] as const) {
      const t = await TaskSchema.parse({ ...minimalValidTask, model_class: mc });
      expect(t.model_class).toBe(mc);
    }
  });

  it("allows TaskSchema without model_class", async () => {
    const t = await TaskSchema.parse(minimalValidTask);
    expect(t.model_class).toBeUndefined();
  });

  it("rejects invalid model_class value", async () => {
    await expect(TaskSchema.parse({ ...minimalValidTask, model_class: "ultra" })).rejects.toThrow();
  });

  it("parses ArtifactSchema", async () => {
    const a = await ArtifactSchema.parse(minimalValidArtifact);
    expect(a.required_validations).toEqual([]);
  });

  it("parses ToolSchema", async () => {
    const t = await ToolSchema.parse(minimalValidTool);
    expect(t.input_artifacts).toEqual([]);
  });

  it("parses ValidationSchema for each kind enum", async () => {
    const kinds = ["schema", "mechanical", "semantic", "approval", "provenance", "traceability", "fidelity"] as const;
    for (const kind of kinds) {
      await expect(ValidationSchema.parse({ ...minimalValidValidation, kind })).resolves.toBeDefined();
    }
  });

  it("parses HandoffTypeSchema", async () => {
    await expect(HandoffTypeSchema.parse(minimalValidHandoffType)).resolves.toBeDefined();
  });

  it("parses WorkflowSchema with handoff, validation, and decision steps", async () => {
    await expect(WorkflowSchema.parse(minimalValidWorkflow)).resolves.toBeDefined();
  });

  it("parses WorkflowStepSchema evaluate step (Closed Agent Looping)", async () => {
    await expect(WorkflowStepSchema.parse({
        type: "evaluate",
        task: "implementation-quality-check",
        from_agent: "architect",
        evaluator_agent: "test-police",
        loop_to: "plan-and-implement",
        max_iterations: 3,
        inject_as: "gap_feedback",
        on_exhausted: "fail_partial",
      })).resolves.toBeDefined();
  });

  it("accepts a minimal evaluate step (only required fields)", async () => {
    await expect(WorkflowStepSchema.parse({
        type: "evaluate",
        task: "gap-analysis",
        from_agent: "architect",
        loop_to: "plan",
        max_iterations: 1,
      })).resolves.toBeDefined();
  });

  it("rejects an evaluate step with max_iterations out of range (1-10)", async () => {
    await expect(WorkflowStepSchema.parse({
        type: "evaluate",
        task: "gap-analysis",
        from_agent: "architect",
        loop_to: "plan",
        max_iterations: 0,
      })).rejects.toThrow();
    await expect(WorkflowStepSchema.parse({
        type: "evaluate",
        task: "gap-analysis",
        from_agent: "architect",
        loop_to: "plan",
        max_iterations: 11,
      })).rejects.toThrow();
  });

  it("rejects an evaluate step with invalid on_exhausted", async () => {
    await expect(WorkflowStepSchema.parse({
        type: "evaluate",
        task: "gap-analysis",
        from_agent: "architect",
        loop_to: "plan",
        max_iterations: 2,
        on_exhausted: "retry-forever",
      })).rejects.toThrow();
  });

  it("parses PolicySchema", async () => {
    await expect(PolicySchema.parse(minimalValidPolicy)).resolves.toBeDefined();
  });
});

describe("boundary values", () => {
  it("accepts empty strings on required string fields where applicable", async () => {
    await expect(SystemSchema.parse({
        id: "",
        name: "",
        default_workflow_order: [],
      })).resolves.toBeDefined();
    const agent = await AgentSchema.parse({
      role_name: "",
      purpose: "",
    });
    expect(agent.role_name).toBe("");
  });

  it("accepts empty arrays on list fields (task, artifact, tool)", async () => {
    await expect(TaskSchema.parse({
        ...minimalValidTask,
        allowed_from_agents: [],
        input_artifacts: [],
      })).resolves.toBeDefined();
    await expect(ArtifactSchema.parse({
        ...minimalValidArtifact,
        producers: [],
        editors: [],
        consumers: [],
        states: [],
      })).resolves.toBeDefined();
    await expect(ToolSchema.parse({
        ...minimalValidTool,
        invokable_by: [],
      })).resolves.toBeDefined();
  });

  it("accepts explicit empty permission arrays on AgentSchema", async () => {
    const a = await AgentSchema.parse({
      ...minimalValidAgent,
      can_read_artifacts: [],
      can_write_artifacts: [],
      can_execute_tools: [],
      can_perform_validations: [],
      can_invoke_agents: [],
      can_return_handoffs: [],
    });
    expect(a.can_read_artifacts).toEqual([]);
    expect(a.can_write_artifacts).toEqual([]);
  });

  it("parses AgentSchema with optional dispatch_only, mode, and prerequisites", async () => {
    const a = await AgentSchema.parse({
      ...minimalValidAgent,
      dispatch_only: true,
      mode: "read-write",
      prerequisites: [
        { action: "read", target: "art-1", required: false },
        { action: "execute", target: "tool-1", required: true },
      ],
    });
    expect(a.dispatch_only).toBe(true);
    expect(a.mode).toBe("read-write");
    expect(a.prerequisites).toHaveLength(2);
  });

  it("omits optional agent fields when absent", async () => {
    const a = await AgentSchema.parse(minimalValidAgent);
    expect(a.dispatch_only).toBeUndefined();
    expect(a.mode).toBeUndefined();
    expect(a.prerequisites).toBeUndefined();
  });
});

describe("memory capability", () => {
  it("parses agent with memory block", async () => {
    const result = await AgentSchema.safeParse({
      role_name: "test",
      purpose: "test",
      memory: {
        resumable: true,
        ref_required: false,
        emits_memory_ref: true,
      },
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.memory).toEqual({
        resumable: true,
        ref_required: false,
        emits_memory_ref: true,
      });
    }
  });

  it("allows agent without memory block", async () => {
    const result = await AgentSchema.safeParse({
      role_name: "test",
      purpose: "test",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.memory).toBeUndefined();
    }
  });

  it("allows partial memory block", async () => {
    const result = await AgentSchema.safeParse({
      role_name: "test",
      purpose: "test",
      memory: { resumable: true },
    });
    expect(result.success).toBe(true);
  });
});

describe("schema default values", () => {
  it("defaults all AgentSchema permission arrays to [] when omitted", async () => {
    const a = await AgentSchema.parse(minimalValidAgent);
    expect(a.can_read_artifacts).toEqual([]);
    expect(a.can_write_artifacts).toEqual([]);
    expect(a.can_execute_tools).toEqual([]);
    expect(a.can_perform_validations).toEqual([]);
    expect(a.can_invoke_agents).toEqual([]);
    expect(a.can_return_handoffs).toEqual([]);
  });

  it("defaults ToolSchema input_artifacts, output_artifacts, and side_effects to []", async () => {
    const t = await ToolSchema.parse(minimalValidTool);
    expect(t.input_artifacts).toEqual([]);
    expect(t.output_artifacts).toEqual([]);
    expect(t.side_effects).toEqual([]);
  });

  it("accepts extends and command fields on ToolSchema", async () => {
    const t = await ToolSchema.parse({
      extends: "speckeeper-base",
      command: "lint",
    });
    expect(t.extends).toBe("speckeeper-base");
    expect(t.command).toBe("lint");
  });

  it("accepts ToolSchema without kind", async () => {
    const t = await ToolSchema.parse({
      extends: "speckeeper-base",
      command: "lint",
    });
    expect(t.kind).toBeUndefined();
  });

  it("accepts component_contract on ToolSchema", async () => {
    const t = await ToolSchema.parse({
      ...minimalValidTool,
      component_contract: "components/review.yaml",
      command: "review",
    });
    expect(t.component_contract).toBe("components/review.yaml");
  });

  it("accepts effects on AgentSchema and TaskSchema", async () => {
    const a = await AgentSchema.parse({
      ...minimalValidAgent,
      effects: ["read:spec"],
    });
    expect(a.effects).toEqual(["read:spec"]);

    const t = await TaskSchema.parse({
      ...minimalValidTask,
      effects: ["write:output"],
    });
    expect(t.effects).toEqual(["write:output"]);
  });

  it("accepts derived_from on ArtifactSchema", async () => {
    const single = await ArtifactSchema.parse({
      ...minimalValidArtifact,
      derived_from: "source-art",
    });
    expect(single.derived_from).toBe("source-art");

    const multi = await ArtifactSchema.parse({
      ...minimalValidArtifact,
      derived_from: ["source-a", "source-b"],
    });
    expect(multi.derived_from).toEqual(["source-a", "source-b"]);
  });

  it("defaults WorkflowSchema entry_conditions to [] when omitted", async () => {
    const w = await WorkflowSchema.parse({
      steps: [
        { type: "handoff" as const, handoff_kind: "task-delegation" },
      ],
    });
    expect(w.entry_conditions).toEqual([]);
  });

  it("defaults the collection fields of a DSL when omitted", async () => {
    const d = dslOf({
      version: 1,
      system: minimalValidSystem,
    });
    expect(d.agents).toEqual({});
    expect(d.tasks).toEqual({});
    expect(d.artifacts).toEqual({});
    expect(d.tools).toEqual({});
    expect(d.validations).toEqual({});
    expect(d.handoff_types).toEqual({});
    expect(d.workflow).toEqual({});
    expect(d.policies).toEqual({});
    expect(d.guardrails).toEqual({});
    expect(d.guardrail_policies).toEqual({});
  });
});

describe("WorkflowStepSchema discriminated union", () => {
  it("parses gate step with model_class", async () => {
    for (const mc of ["fast", "standard", "thinking"] as const) {
      const s = await WorkflowStepSchema.parse({ type: "gate", gate_kind: "audit-result", model_class: mc });
      expect(s.type).toBe("gate");
      if (s.type === "gate") {
        expect(s.model_class).toBe(mc);
      }
    }
  });

  it("allows gate step without model_class", async () => {
    const s = await WorkflowStepSchema.parse({ type: "gate", gate_kind: "audit-result" });
    if (s.type === "gate") {
      expect(s.model_class).toBeUndefined();
    }
  });

  it("rejects invalid gate step model_class value", async () => {
    await expect(WorkflowStepSchema.parse({ type: "gate", gate_kind: "audit-result", model_class: "ultra" })).rejects.toThrow();
  });

  it("parses handoff step", async () => {
    const s = await WorkflowStepSchema.parse({
      type: "handoff",
      handoff_kind: "task-delegation",
    });
    expect(s.type).toBe("handoff");
    if (s.type === "handoff") {
      expect(s.handoff_kind).toBe("task-delegation");
    }
  });

  it("parses validation step", async () => {
    const s = await WorkflowStepSchema.parse({
      type: "validation",
      validation: "val-1",
    });
    expect(s.type).toBe("validation");
    if (s.type === "validation") {
      expect(s.validation).toBe("val-1");
    }
  });

  it("parses decision step with on (deprecated)", async () => {
    const s = await WorkflowStepSchema.parse({
      type: "decision",
      on: "field.path",
      branches: { A: ["s1"], B: [] },
    });
    expect(s.type).toBe("decision");
    if (s.type === "decision") {
      expect(s.on).toBe("field.path");
      expect(s.branches.B).toEqual([]);
    }
  });

  it("parses decision step with routing_key", async () => {
    const s = await WorkflowStepSchema.parse({
      type: "decision",
      routing_key: "field.path",
      branches: { A: ["s1"], B: [] },
    });
    expect(s.type).toBe("decision");
    if (s.type === "decision") {
      expect(s.routing_key).toBe("field.path");
      expect(s.branches.B).toEqual([]);
    }
  });

  it("parses decision step with both on and routing_key", async () => {
    const s = await WorkflowStepSchema.parse({
      type: "decision",
      on: "legacy.path",
      routing_key: "field.path",
      branches: { A: ["s1"] },
    });
    expect(s.type).toBe("decision");
    if (s.type === "decision") {
      expect(s.routing_key).toBe("field.path");
      expect(s.on).toBe("legacy.path");
    }
  });

  it("parses delegate step", async () => {
    const s = await WorkflowStepSchema.parse({
      type: "delegate",
      task: "implement-feature",
      from_agent: "architect",
    });
    expect(s.type).toBe("delegate");
    if (s.type === "delegate") {
      expect(s.task).toBe("implement-feature");
      expect(s.from_agent).toBe("architect");
    }
  });

  it("parses delegate step with retry and group", async () => {
    const s = await WorkflowStepSchema.parse({
      type: "delegate",
      task: "implement-feature",
      from_agent: "architect",
      group: "impl-group",
      retry: { condition: "Lint fails", fix_task: "fix-lint" },
    });
    expect(s.type).toBe("delegate");
    if (s.type === "delegate") {
      expect(s.group).toBe("impl-group");
      expect(s.retry).toBeDefined();
    }
  });

  it("parses gate step", async () => {
    const s = await WorkflowStepSchema.parse({
      type: "gate",
      gate_kind: "evidence-gate",
    });
    expect(s.type).toBe("gate");
    if (s.type === "gate") {
      expect(s.gate_kind).toBe("evidence-gate");
    }
  });

  it("parses gate step with group", async () => {
    const s = await WorkflowStepSchema.parse({
      type: "gate",
      gate_kind: "evidence-gate",
      group: "review-group",
    });
    expect(s.type).toBe("gate");
    if (s.type === "gate") {
      expect(s.group).toBe("review-group");
    }
  });

  it("rejects an unknown key on a handoff step (the Schema is closed, `x-` keys are open)", async () => {
    const r = await WorkflowStepSchema.safeParse({
      type: "handoff",
      handoff_kind: "k",
      extra: 1,
    });
    expect(r.success).toBe(false);
    const open = await WorkflowStepSchema.safeParse({
      type: "handoff",
      handoff_kind: "k",
      "x-extra": 1,
    });
    expect(open.success).toBe(true);
  });

  it("parses team_task step", async () => {
    const s = await WorkflowStepSchema.parse({
      type: "team_task",
      to_team: "backend",
      workflow: "implement",
      handoff: "feature-request",
      expects: "implementation-result",
    });
    expect(s.type).toBe("team_task");
    if (s.type === "team_task") {
      expect(s.to_team).toBe("backend");
      expect(s.workflow).toBe("implement");
    }
  });

  it("parses team_task step with description and group", async () => {
    const s = await WorkflowStepSchema.parse({
      type: "team_task",
      to_team: "backend",
      workflow: "implement",
      handoff: "feature-request",
      expects: "implementation-result",
      description: "Delegate to backend",
      group: "cross-team",
    });
    expect(s.type).toBe("team_task");
    if (s.type === "team_task") {
      expect(s.description).toBe("Delegate to backend");
      expect(s.group).toBe("cross-team");
    }
  });

  it("allows x- properties on team_task step", async () => {
    const s = await WorkflowStepSchema.parse({
      type: "team_task",
      to_team: "backend",
      workflow: "implement",
      handoff: "h1",
      expects: "h2",
      "x-meta": true,
    });
    expect((s as Record<string, unknown>)["x-meta"]).toBe(true);
  });
});

describe("schema error cases", () => {
  it("rejects AgentSchema without role_name", async () => {
    const r = await AgentSchema.safeParse({
      purpose: "p",
    });
    expect(r.success).toBe(false);
  });

  it("rejects AgentSchema without purpose", async () => {
    const r = await AgentSchema.safeParse({
      role_name: "r",
    });
    expect(r.success).toBe(false);
  });

  it("rejects TaskSchema when required fields are missing", async () => {
    const r = await TaskSchema.safeParse({
      target_agent: "a",
      allowed_from_agents: [],
      workflow: "p",
      input_artifacts: [],
      invocation_handoff: "i",
      result_handoff: "r",
    });
    expect(r.success).toBe(false);
  });

  it("rejects ValidationSchema with invalid kind", async () => {
    const r = await ValidationSchema.safeParse({
      ...minimalValidValidation,
      kind: "unknown",
    });
    expect(r.success).toBe(false);
  });

  it("rejects a workflow whose step type is invalid (the step is an Instance of its own Contract)", async () => {
    const errors = await schemaErrorsOf("dsl", {
      version: 1,
      system: minimalValidSystem,
      workflow: { w: { steps: [{ type: "not-a-step" }] } },
    });
    expect(errors.map((e) => e.path)).toEqual(["/workflow/w/steps/0/type"]);
  });
});

describe("x- prefix passthrough on passthrough schemas", () => {
  it("allows x-identity on AgentSchema", async () => {
    const a = await AgentSchema.parse({
      ...minimalValidAgent,
      "x-identity": "extra",
    });
    expect((a as Record<string, unknown>)["x-identity"]).toBe("extra");
  });

  it("allows x-custom on TaskSchema", async () => {
    const t = await TaskSchema.parse({
      ...minimalValidTask,
      "x-custom": { n: 1 },
    });
    expect((t as Record<string, unknown>)["x-custom"]).toEqual({ n: 1 });
  });

  it("allows x- properties on ArtifactSchema", async () => {
    const x = await ArtifactSchema.parse({
      ...minimalValidArtifact,
      "x-artifact-meta": true,
    });
    expect((x as Record<string, unknown>)["x-artifact-meta"]).toBe(true);
  });

  it("allows x- properties on ToolSchema", async () => {
    const x = await ToolSchema.parse({
      ...minimalValidTool,
      "x-rate-limit": "low",
    });
    expect((x as Record<string, unknown>)["x-rate-limit"]).toBe("low");
  });

  it("allows x- properties on ValidationSchema", async () => {
    const x = await ValidationSchema.parse({
      ...minimalValidValidation,
      "x-validation-meta": { depth: "full" },
    });
    expect((x as Record<string, unknown>)["x-validation-meta"]).toEqual({
      depth: "full",
    });
  });

  it("allows x- properties on HandoffTypeSchema", async () => {
    const x = await HandoffTypeSchema.parse({
      ...minimalValidHandoffType,
      "x-handoff-meta": { stable: true },
    });
    expect((x as Record<string, unknown>)["x-handoff-meta"]).toEqual({
      stable: true,
    });
  });

  it("allows x- properties on WorkflowSchema", async () => {
    const x = await WorkflowSchema.parse({
      ...minimalValidWorkflow,
      "x-workflow-meta": { fixture: true },
    });
    expect((x as Record<string, unknown>)["x-workflow-meta"]).toEqual({
      fixture: true,
    });
  });

  it("allows x- properties on PolicySchema", async () => {
    const x = await PolicySchema.parse({
      ...minimalValidPolicy,
      "x-policy-meta": { severity: "high" },
    });
    expect((x as Record<string, unknown>)["x-policy-meta"]).toEqual({
      severity: "high",
    });
  });

  it("allows x- properties on SystemSchema", async () => {
    const s = await SystemSchema.parse({
      ...minimalValidSystem,
      "x-system-meta": { tier: "fixture" },
    });
    expect((s as Record<string, unknown>)["x-system-meta"]).toEqual({
      tier: "fixture",
    });
  });
});

describe("nested schemas allow x- properties via passthrough", () => {
  it("allows x- properties on WorkflowStepSchema (handoff)", async () => {
    const s = await WorkflowStepSchema.parse({
      type: "handoff",
      handoff_kind: "task-delegation",
      "x-description": "Delegate to sub-agent",
    });
    expect((s as Record<string, unknown>)["x-description"]).toBe("Delegate to sub-agent");
  });

  it("allows x- properties on WorkflowStepSchema (validation)", async () => {
    const s = await WorkflowStepSchema.parse({
      type: "validation",
      validation: "val-1",
      "x-timeout": 30,
    });
    expect((s as Record<string, unknown>)["x-timeout"]).toBe(30);
  });

  it("allows x- properties on WorkflowStepSchema (decision)", async () => {
    const s = await WorkflowStepSchema.parse({
      type: "decision",
      on: "field.path",
      branches: { A: ["s1"] },
      "x-meta": { info: true },
    });
    expect((s as Record<string, unknown>)["x-meta"]).toEqual({ info: true });
  });

  it("allows x- properties on RuleSchema", async () => {
    const r = await RuleSchema.parse({
      id: "R",
      description: "d",
      severity: "mandatory",
      "x-rule-meta": "extra",
    });
    expect((r as Record<string, unknown>)["x-rule-meta"]).toBe("extra");
  });

  it("allows x- properties on ExecutionStepSchema", async () => {
    const s = await ExecutionStepSchema.parse({
      id: "s",
      action: "act",
      "x-step-info": 42,
    });
    expect((s as Record<string, unknown>)["x-step-info"]).toBe(42);
  });

  it("allows x- properties on EscalationCriterionSchema", async () => {
    const e = await EscalationCriterionSchema.parse({
      condition: "c",
      action: "stop_and_report",
      "x-escalation-meta": true,
    });
    expect((e as Record<string, unknown>)["x-escalation-meta"]).toBe(true);
  });

  it("allows x- properties on PrerequisiteSchema", async () => {
    const p = await PrerequisiteSchema.parse({
      action: "read",
      target: "t",
      required: true,
      "x-prereq-note": "important",
    });
    expect((p as Record<string, unknown>)["x-prereq-note"]).toBe("important");
  });
});

describe("the Contracts of a DSL with fixture YAMLs", () => {
  it("accepts the minimal fixture", async () => {
    const data = loadYaml("minimal/agent-contracts.yaml");
    expect(await schemaErrorsOf("dsl", data)).toEqual([]);
    const d = dslOf(data);
    expect(d.version).toBe(1);
    expect(d.system.id).toBe("minimal-system");
  });

  it("accepts the full fixture including x- properties", async () => {
    const data = loadYaml("full/agent-contracts.yaml");
    expect(await schemaErrorsOf("dsl", data)).toEqual([]);
    const d = dslOf(data);
    const arch = d.agents["main-architect"];
    expect(arch).toBeDefined();
    expect(
      (arch as Record<string, unknown> | undefined)?.["x-identity"],
    ).toBeDefined();
    expect(d.extends).toBe("@agent-contracts/base-team");
  });

  it("rejects invalid fixtures with violations of a Schema", async () => {
    const invalidDir = join(fixturesDir, "invalid");
    const skipFiles = new Set(["bad-yaml-syntax.yaml"]);
    const files = readdirSync(invalidDir).filter(
      (f) => f.endsWith(".yaml") && !skipFiles.has(f),
    );
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const data = loadYaml(join("invalid", file));
      expect((await schemaErrorsOf("dsl", data)).length, `expected ${file} to fail validation`).toBeGreaterThan(0);
    }
  });

  it("invalid-enum fixture fails on validation kind", async () => {
    const data = loadYaml("invalid/invalid-enum.yaml");
    const found = await schemaErrorsOf("dsl", data);
    expect(found.length).toBeGreaterThan(0);
    expect(found.some((v) => v.path.includes("kind"))).toBe(true);
  });

  it("missing-required fixture fails on agent fields", async () => {
    const data = loadYaml("invalid/missing-required.yaml");
    const found = await schemaErrorsOf("dsl", data);
    expect(found.length).toBeGreaterThan(0);
    expect(
      found.some(
        (v) =>
          v.path.includes("role_name") ||
          v.path.includes("purpose") ||
          v.path.includes("agents"),
      ),
    ).toBe(true);
  });

  it("missing-version fixture fails", async () => {
    const data = loadYaml("invalid/missing-version.yaml");
    const found = await schemaErrorsOf("dsl", data);
    expect(found.length).toBeGreaterThan(0);
    expect(found.some((v) => v.path === "" || v.path === "/version")).toBe(true);
  });

  it("bad-type fixture fails (version must be number literal 1)", async () => {
    const data = loadYaml("invalid/bad-type.yaml");
    const found = await schemaErrorsOf("dsl", data);
    expect(found.length).toBeGreaterThan(0);
    expect(found.some((v) => v.path === "/version")).toBe(true);
  });
});

describe("new standard properties", () => {
  it("parses ExecutionStepSchema with optional description", async () => {
    const s = await ExecutionStepSchema.parse({
      id: "step-1",
      action: "Do something",
      description: "Detailed explanation of step",
    });
    expect(s.description).toBe("Detailed explanation of step");
  });

  it("omits ExecutionStepSchema description when absent", async () => {
    const s = await ExecutionStepSchema.parse({ id: "s", action: "a" });
    expect(s.description).toBeUndefined();
  });

  it("parses WorkflowStepSchema (handoff) with description", async () => {
    const s = await WorkflowStepSchema.parse({
      type: "handoff",
      handoff_kind: "task-delegation",
      description: "Delegate to sub-agent",
    });
    expect(s.type).toBe("handoff");
    if (s.type === "handoff") {
      expect(s.description).toBe("Delegate to sub-agent");
    }
  });

  it("parses WorkflowStepSchema (validation) with description", async () => {
    const s = await WorkflowStepSchema.parse({
      type: "validation",
      validation: "val-1",
      description: "Run lint checks",
    });
    expect(s.type).toBe("validation");
    if (s.type === "validation") {
      expect(s.description).toBe("Run lint checks");
    }
  });

  it("parses WorkflowStepSchema (decision) with description", async () => {
    const s = await WorkflowStepSchema.parse({
      type: "decision",
      on: "status",
      branches: { pass: ["next"] },
      description: "Route based on status",
    });
    expect(s.type).toBe("decision");
    if (s.type === "decision") {
      expect(s.description).toBe("Route based on status");
    }
  });

  it("parses WorkflowSchema with optional trigger", async () => {
    const w = await WorkflowSchema.parse({
      steps: [{ type: "handoff" as const, handoff_kind: "k" }],
      trigger: "on_task_complete",
    });
    expect(w.trigger).toBe("on_task_complete");
  });

  it("omits WorkflowSchema trigger when absent", async () => {
    const w = await WorkflowSchema.parse({
      steps: [{ type: "handoff" as const, handoff_kind: "k" }],
    });
    expect(w.trigger).toBeUndefined();
  });

  it("parses HandoffTypeSchema with optional example", async () => {
    const h = await HandoffTypeSchema.parse({
      version: 1,
      schema: { type: "object" },
      example: { summary: "Fix login bug", status: "complete" },
    });
    expect(h.example).toEqual({ summary: "Fix login bug", status: "complete" });
  });

  it("omits HandoffTypeSchema example when absent", async () => {
    const h = await HandoffTypeSchema.parse(minimalValidHandoffType);
    expect(h.example).toBeUndefined();
  });
});

describe("TeamInterfaceSchema", () => {
  it("parses a full team_interface", async () => {
    const ti = await TeamInterfaceSchema.parse({
      version: 1,
      description: "Backend team interface",
      accepts: {
        workflows: {
          implement: {
            internal_workflow: "feature-implement",
            input_handoff: "feature-request",
            output_handoff: "implementation-result",
            description: "Request implementation",
          },
        },
      },
      exposes: { artifacts: ["api-contract"] },
      constraints: ["must include acceptance_criteria"],
    });
    expect(ti.version).toBe(1);
    expect(ti.accepts!.workflows.implement.input_handoff).toBe("feature-request");
    expect(ti.exposes!.artifacts).toEqual(["api-contract"]);
  });

  it("parses minimal team_interface (version only)", async () => {
    const ti = await TeamInterfaceSchema.parse({ version: 1 });
    expect(ti.version).toBe(1);
    expect(ti.accepts).toBeUndefined();
    expect(ti.exposes).toBeUndefined();
  });

  it("allows x- properties", async () => {
    const ti = await TeamInterfaceSchema.parse({ version: 1, "x-meta": true });
    expect((ti as Record<string, unknown>)["x-meta"]).toBe(true);
  });
});

describe("TeamImportSchema", () => {
  it("parses a full import entry", async () => {
    const imp = await TeamImportSchema.parse({
      interface: "./teams/backend/team-interface.yaml",
      version: ">=1",
    });
    expect(imp.interface).toBe("./teams/backend/team-interface.yaml");
    expect(imp.version).toBe(">=1");
  });

  it("parses import without version", async () => {
    const imp = await TeamImportSchema.parse({
      interface: "./backend-interface.yaml",
    });
    expect(imp.version).toBeUndefined();
  });

  it("allows x- properties", async () => {
    const imp = await TeamImportSchema.parse({
      interface: "./x.yaml",
      "x-source": "generated",
    });
    expect((imp as Record<string, unknown>)["x-source"]).toBe("generated");
  });
});

describe("a DSL with team_interface and imports", () => {
  it("parses DSL with team_interface", async () => {
    const d = dslOf({
      version: 1,
      system: minimalValidSystem,
      team_interface: {
        version: 1,
        accepts: {
          workflows: {
            implement: {
              input_handoff: "h-in",
              output_handoff: "h-out",
            },
          },
        },
      },
    });
    expect(d.team_interface).toBeDefined();
    expect(d.team_interface!.version).toBe(1);
  });

  it("parses DSL with imports", async () => {
    const d = dslOf({
      version: 1,
      system: minimalValidSystem,
      imports: {
        backend: {
          interface: "./backend-interface.yaml",
          version: ">=1",
        },
      },
    });
    expect(d.imports).toBeDefined();
    expect(d.imports!.backend.interface).toBe("./backend-interface.yaml");
  });

  it("omits team_interface and imports when absent", async () => {
    const d = dslOf({
      version: 1,
      system: minimalValidSystem,
    });
    expect(d.team_interface).toBeUndefined();
    expect(d.imports).toBeUndefined();
  });
});

describe("multi-team schema error cases", () => {
  it("rejects team_task step missing required to_team", async () => {
    const r = await WorkflowStepSchema.safeParse({
      type: "team_task",
      workflow: "implement",
      handoff: "h1",
      expects: "h2",
    });
    expect(r.success).toBe(false);
  });

  it("rejects team_task step missing required workflow", async () => {
    const r = await WorkflowStepSchema.safeParse({
      type: "team_task",
      to_team: "backend",
      handoff: "h1",
      expects: "h2",
    });
    expect(r.success).toBe(false);
  });

  it("rejects team_task step missing required handoff", async () => {
    const r = await WorkflowStepSchema.safeParse({
      type: "team_task",
      to_team: "backend",
      workflow: "implement",
      expects: "h2",
    });
    expect(r.success).toBe(false);
  });

  it("rejects team_task step missing required expects", async () => {
    const r = await WorkflowStepSchema.safeParse({
      type: "team_task",
      to_team: "backend",
      workflow: "implement",
      handoff: "h1",
    });
    expect(r.success).toBe(false);
  });

  it("rejects TeamInterfaceSchema without version", async () => {
    const r = await TeamInterfaceSchema.safeParse({
      description: "no version",
    });
    expect(r.success).toBe(false);
  });

  it("rejects TeamImportSchema without interface field", async () => {
    const r = await TeamImportSchema.safeParse({
      version: ">=1",
    });
    expect(r.success).toBe(false);
  });

  it("rejects TeamInterfaceSchema with non-number version", async () => {
    const r = await TeamInterfaceSchema.safeParse({
      version: "1",
    });
    expect(r.success).toBe(false);
  });
});

describe("resolveAllOf", () => {
  it("returns schema as-is when no allOf", async () => {
    const schema = {
      type: "object",
      required: ["a"],
      properties: { a: { type: "string" } },
    };
    expect(resolveAllOf(schema)).toEqual(schema);
  });

  it("merges allOf sub-schemas", async () => {
    const schema = {
      allOf: [
        {
          type: "object",
          required: ["from_agent"],
          properties: { from_agent: { type: "string" } },
        },
        {
          type: "object",
          required: ["payload"],
          properties: {
            payload: { type: "object", properties: { x: { type: "string" } } },
          },
        },
      ],
    };
    const result = resolveAllOf(schema);
    expect(result["type"]).toBe("object");
    expect(result["required"]).toEqual(
      expect.arrayContaining(["from_agent", "payload"]),
    );
    const props = result["properties"] as Record<string, unknown>;
    expect(props["from_agent"]).toEqual({ type: "string" });
    expect(props["payload"]).toBeDefined();
  });

  it("deduplicates required fields", async () => {
    const schema = {
      allOf: [
        { required: ["a", "b"] },
        { required: ["b", "c"] },
      ],
    };
    const result = resolveAllOf(schema);
    expect(result["required"]).toEqual(["a", "b", "c"]);
  });

  it("merges inline properties alongside allOf", async () => {
    const schema = {
      allOf: [
        { properties: { a: { type: "string" } } },
      ],
      properties: { b: { type: "number" } },
    };
    const result = resolveAllOf(schema);
    const props = result["properties"] as Record<string, unknown>;
    expect(props["a"]).toEqual({ type: "string" });
    expect(props["b"]).toEqual({ type: "number" });
  });

  it("is flattenAllOf of ssot-contracts (the function of the Leaf Std.flattenAllOf)", () => {
    expect(resolveAllOf).toBe(flattenAllOf);
  });

  it("keeps the allOf of a member that the parts give differently", () => {
    const schema = {
      allOf: [
        { properties: { a: { type: "string" } } },
        { properties: { a: { type: "integer" } } },
      ],
    };
    expect(resolveAllOf(schema)).toEqual({ properties: { a: { allOf: [{ type: "string" }, { type: "integer" }] } } });
  });
});

describe("ContextTypeSchema", () => {
  it("accepts navigation_index as a valid context type", async () => {
    expect(await ContextTypeSchema.parse("navigation_index")).toBe("navigation_index");
  });

  it("excludes navigation_index from iterable context types", async () => {
    expect(ITERABLE_CONTEXT_TYPES).not.toContain("navigation_index");
    expect(ITERABLE_CONTEXT_TYPES).not.toContain("system");
  });
});
