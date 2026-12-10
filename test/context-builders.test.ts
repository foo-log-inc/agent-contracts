import { describe, it, expect } from "vitest";
import type { Dsl } from "../src/types.js";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { contextOf, dslOf } from "./support/dsl.js";

function createMinimalDsl(): Dsl {
  return {
    version: 1,
    system: {
      id: "test-system",
      name: "Test System",
      default_workflow_order: ["plan", "implement"],
    },
    agents: {
      dev: {
        role_name: "Developer",
        purpose: "Write code",
        can_read_artifacts: ["source-code"],
        can_write_artifacts: ["source-code"],
        can_execute_tools: ["lint"],
        can_perform_validations: [],
        can_invoke_agents: [],
        can_return_handoffs: ["task-result"],
      },
      reviewer: {
        role_name: "Reviewer",
        purpose: "Review code",
        can_read_artifacts: ["source-code"],
        can_write_artifacts: [],
        can_execute_tools: [],
        can_perform_validations: ["code-review"],
        can_invoke_agents: [],
        can_return_handoffs: ["task-result"],
      },
    },
    tasks: {
      "implement-feature": {
        description: "Implement a feature",
        target_agent: "dev",
        allowed_from_agents: ["reviewer"],
        workflow: "implement",
        input_artifacts: ["source-code"],
        invocation_handoff: "task-request",
        result_handoff: "task-result",
      },
      "review-code": {
        description: "Review code changes",
        target_agent: "reviewer",
        allowed_from_agents: ["dev"],
        workflow: "implement",
        input_artifacts: ["source-code"],
        invocation_handoff: "task-request",
        result_handoff: "task-result",
      },
    },
    artifacts: {
      "source-code": {
        type: "code",
        description: "Application source code",
        owner: "dev",
        producers: ["dev"],
        editors: ["dev"],
        consumers: ["reviewer"],
        states: ["draft", "reviewed"],
        required_validations: ["code-review"],
      },
    },
    tools: {
      lint: {
        kind: "static-analysis",
        description: "Run linter",
        input_artifacts: ["source-code"],
        output_artifacts: [],
        invokable_by: ["dev"],
        side_effects: [],
      },
    },
    validations: {
      "code-review": {
        target_artifact: "source-code",
        kind: "semantic",
        executor_type: "agent",
        executor: "reviewer",
        blocking: true,
      },
    },
    handoff_types: {
      "task-request": {
        version: 1,
        description: "Task invocation",
        schema: { properties: { message: { type: "string" } } },
      },
      "task-result": {
        version: 1,
        description: "Task result",
        schema: { properties: { result: { type: "string" } } },
      },
    },
    workflow: {
      plan: {
        entry_conditions: ["requirement exists"],
        steps: [
          { type: "handoff", handoff_kind: "task-request", task: "implement-feature" },
        ],
      },
      implement: {
        entry_conditions: [],
        steps: [
          { type: "validation", validation: "code-review" },
        ],
      },
    },
    policies: {
      "review-before-merge": {
        when: { artifact_type: "code" },
        requires_validations: ["code-review"],
      },
    },
    guardrails: {
      "no-force-push": {
        description: "Force push forbidden",
        scope: { tools: ["lint"] },
        tags: ["safety"],
      },
    },
    guardrail_policies: {
      default: {
        rules: [{ guardrail: "no-force-push", severity: "critical", action: "block" }],
      },
    },
  };
}

describe("the context of the system (promptContext of foo.log.contracts.agent.system)", () => {
  it("provides system and full dsl", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "system", "system");
    expect(ctx.system).toEqual(dslOf(dsl).system);
    expect(ctx.dsl).toEqual(dslOf(dsl));
    expect(ctx.system.name).toBe("Test System");
  });
});

describe("the context of an agent (promptContext of foo.log.contracts.agent.agent)", () => {
  it("includes dsl reference", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "agent", "dev");
    expect(ctx.dsl).toEqual(dslOf(dsl));
    expect(ctx.agent.id).toBe("dev");
    expect(ctx.receivableTasks.length).toBeGreaterThan(0);
    expect(ctx.relatedTools).toHaveProperty("lint");
  });

  it("includes relatedValidations from can_perform_validations as full entries", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "agent", "reviewer");
    expect(ctx.relatedValidations).toHaveLength(1);
    const entry = ctx.relatedValidations[0];
    expect(entry.validation_id).toBe("code-review");
    expect(entry.kind).toBe("semantic");
    expect(entry.target_artifact).toBe("source-code");
    expect(entry.executor_type).toBe("agent");
    expect(entry.blocking).toBe(true);
  });

  it("includes handoff types from delegatable tasks", async () => {
    const dsl = createMinimalDsl();
    dsl.handoff_types["delegation-request"] = {
      version: 1,
      description: "Delegation invocation",
      schema: { properties: { target: { type: "string" } } },
    };
    dsl.handoff_types["delegation-result"] = {
      version: 1,
      description: "Delegation result",
      schema: { properties: { status: { type: "string" } } },
    };
    dsl.tasks["delegated-work"] = {
      description: "Work delegated by coordinator",
      target_agent: "dev",
      allowed_from_agents: ["coordinator"],
      workflow: "implement",
      input_artifacts: [],
      invocation_handoff: "delegation-request",
      result_handoff: "delegation-result",
    };
    dsl.agents["coordinator"] = {
      role_name: "Coordinator",
      purpose: "Dispatch only",
      can_read_artifacts: [],
      can_write_artifacts: [],
      can_execute_tools: [],
      can_perform_validations: [],
      can_invoke_agents: ["dev"],
      can_return_handoffs: [],
    };
    const ctx = await contextOf(dsl, "agent", "coordinator");
    expect(ctx.relatedHandoffTypes).toHaveProperty("delegation-request");
    expect(ctx.relatedHandoffTypes).toHaveProperty("delegation-result");
    expect(ctx.delegatableTasks).toHaveLength(1);
    expect(ctx.delegatableTasks[0].id).toBe("delegated-work");
  });

  it("propagates model_class to delegatableTasks", async () => {
    const dsl = createMinimalDsl();
    dsl.tasks["implement-feature"].model_class = "thinking";
    const ctx = await contextOf(dsl, "agent", "reviewer");
    const dt = ctx.delegatableTasks.find((t) => t.id === "implement-feature");
    expect(dt).toBeDefined();
    expect(dt!.model_class).toBe("thinking");
  });

  it("omits model_class from delegatableTasks when not set", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "agent", "reviewer");
    const dt = ctx.delegatableTasks.find((t) => t.id === "implement-feature");
    expect(dt).toBeDefined();
    expect(dt!.model_class).toBeUndefined();
  });

  it("has empty relatedValidations when agent runs no validations", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "agent", "dev");
    expect(ctx.relatedValidations).toHaveLength(0);
  });

  it("skips non-existent validation IDs in can_perform_validations", async () => {
    const dsl = createMinimalDsl();
    const patched = {
      ...dsl,
      agents: {
        ...dsl.agents,
        dev: { ...dsl.agents.dev, can_perform_validations: ["not-a-validation", "code-review"] },
      },
    };
    const ctx = await contextOf(patched, "agent", "dev");
    expect(ctx.relatedValidations).toHaveLength(1);
    expect(ctx.relatedValidations[0].validation_id).toBe("code-review");
  });
});

describe("the context of a task (promptContext of foo.log.contracts.agent.task)", () => {
  it("provides task with id, target agent, and dsl", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "task", "implement-feature");
    expect(ctx.task.id).toBe("implement-feature");
    expect(ctx.task.description).toBe("Implement a feature");
    expect(ctx.targetAgent).not.toBeNull();
    expect(ctx.targetAgent!.id).toBe("dev");
    expect(ctx.dsl).toEqual(dslOf(dsl));
  });

  it("includes relatedValidations from task.validations as full entries", async () => {
    const dsl = createMinimalDsl();
    const extended = {
      ...dsl,
      validations: {
        ...dsl.validations,
        "pre-merge-check": {
          target_artifact: "source-code",
          kind: "mechanical" as const,
          executor_type: "agent" as const,
          executor: "dev",
          blocking: false,
        },
      },
      tasks: {
        ...dsl.tasks,
        "implement-feature": {
          ...dsl.tasks["implement-feature"],
          validations: ["code-review", "pre-merge-check", "missing-val"],
        },
      },
    };
    const ctx = await contextOf(extended, "task", "implement-feature");
    expect(ctx.relatedValidations).toHaveLength(2);
    const ids = ctx.relatedValidations.map((e) => e.validation_id).sort();
    expect(ids).toEqual(["code-review", "pre-merge-check"]);
  });

  it("has empty relatedValidations when task lists no validations", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "task", "review-code");
    expect(ctx.relatedValidations).toHaveLength(0);
  });
});

describe("the context of an artifact (promptContext of foo.log.contracts.agent.artifact)", () => {
  it("provides artifact with id and dsl", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "artifact", "source-code");
    expect(ctx.artifact.id).toBe("source-code");
    expect(ctx.artifact.type).toBe("code");
    expect(ctx.dsl).toEqual(dslOf(dsl));
  });

  it("includes relatedTools that reference the artifact as input or output", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "artifact", "source-code");
    expect(ctx.relatedTools).toHaveProperty("lint");
  });

  it("includes relatedValidations targeting the artifact", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "artifact", "source-code");
    expect(ctx.relatedValidations).toHaveProperty("code-review");
  });

  it("resolves producer, consumer, and editor agents", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "artifact", "source-code");
    expect(ctx.producerAgents).toHaveProperty("dev");
    expect(ctx.consumerAgents).toHaveProperty("reviewer");
    expect(ctx.editorAgents).toHaveProperty("dev");
  });

  it("lists workflows where the artifact is written", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "artifact", "source-code");
    expect(ctx.createdInWorkflows).toContain("implement");
  });
});

describe("the context of a tool (promptContext of foo.log.contracts.agent.tool)", () => {
  it("provides tool with id and dsl", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "tool", "lint");
    expect(ctx.tool.id).toBe("lint");
    expect(ctx.tool.kind).toBe("static-analysis");
    expect(ctx.dsl).toEqual(dslOf(dsl));
  });

  it("resolves invokableAgents from invokable_by", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "tool", "lint");
    expect(ctx.invokableAgents).toHaveProperty("dev");
    expect(Object.keys(ctx.invokableAgents)).toHaveLength(1);
  });

  it("resolves input and output artifact details", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "tool", "lint");
    expect(ctx.inputArtifactDetails).toHaveProperty("source-code");
    expect(Object.keys(ctx.outputArtifactDetails)).toHaveLength(0);
  });

  it("includes relatedValidations for validations where this tool is executor", async () => {
    const dsl = createMinimalDsl();
    const extended = {
      ...dsl,
      validations: {
        ...dsl.validations,
        "static-lint-gate": {
          target_artifact: "source-code",
          kind: "mechanical" as const,
          executor_type: "tool" as const,
          executor: "lint",
          blocking: true,
        },
      },
    };
    const ctx = await contextOf(extended, "tool", "lint");
    expect(ctx.relatedValidations).toHaveLength(1);
    expect(ctx.relatedValidations[0].validation_id).toBe("static-lint-gate");
    expect(ctx.relatedValidations[0].executor_type).toBe("tool");
    expect(ctx.relatedValidations[0].target_artifact).toBe("source-code");
  });

  it("has empty relatedValidations when no tool-executor validations reference the tool", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "tool", "lint");
    expect(ctx.relatedValidations).toHaveLength(0);
  });
});

describe("the context of a validation (promptContext of foo.log.contracts.agent.validation)", () => {
  it("provides validation with id and dsl", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "validation", "code-review");
    expect(ctx.validation.id).toBe("code-review");
    expect(ctx.validation.kind).toBe("semantic");
    expect(ctx.dsl).toEqual(dslOf(dsl));
  });
});

describe("the context of a handoff type (promptContext of foo.log.contracts.agent.handoff-type)", () => {
  it("provides handoff type with related tasks", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "handoff_type", "task-request");
    expect(ctx.handoff_type.id).toBe("task-request");
    expect(ctx.relatedTasks.length).toBeGreaterThan(0);
    expect(ctx.dsl).toEqual(dslOf(dsl));
  });
});

describe("the context of a workflow (promptContext of foo.log.contracts.agent.workflow)", () => {
  it("provides workflow phase with id and dsl", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "workflow", "plan");
    expect(ctx.workflow.id).toBe("plan");
    expect(ctx.workflow.steps).toHaveLength(1);
    expect(ctx.dsl).toEqual(dslOf(dsl));
  });

  it("collects relatedTasks matching the workflow phase", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "workflow", "implement");
    const taskIds = ctx.relatedTasks.map((t) => t.id);
    expect(taskIds).toContain("implement-feature");
    expect(taskIds).toContain("review-code");
  });

  it("includes tasks referenced by workflow steps even from other phases", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "workflow", "plan");
    const taskIds = ctx.relatedTasks.map((t) => t.id);
    expect(taskIds).toContain("implement-feature");
    expect(taskIds).not.toContain("review-code");
  });

  it("collects relatedAgents from tasks and workflow steps", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "workflow", "implement");
    expect(ctx.relatedAgents).toHaveProperty("dev");
    expect(ctx.relatedAgents).toHaveProperty("reviewer");
  });

  it("collects relatedTools from agents involved in the phase", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "workflow", "implement");
    expect(ctx.relatedTools).toHaveProperty("lint");
  });

  it("collects relatedArtifacts from tasks and agents", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "workflow", "implement");
    expect(ctx.relatedArtifacts).toHaveProperty("source-code");
  });

  it("collects relatedValidations from workflow steps", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "workflow", "implement");
    expect(ctx.relatedValidations).toHaveProperty("code-review");
  });

  it("includes agent executor from validation step", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "workflow", "implement");
    expect(ctx.relatedAgents).toHaveProperty("reviewer");
  });
});

describe("the context of a policy (promptContext of foo.log.contracts.agent.policy)", () => {
  it("provides policy with id and dsl", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "policy", "review-before-merge");
    expect(ctx.policy.id).toBe("review-before-merge");
    expect(ctx.policy.when.artifact_type).toBe("code");
    expect(ctx.dsl).toEqual(dslOf(dsl));
  });
});

describe("the context of a guardrail (promptContext of foo.log.contracts.agent.guardrail)", () => {
  it("provides guardrail with id and dsl", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "guardrail", "no-force-push");
    expect(ctx.guardrail.id).toBe("no-force-push");
    expect(ctx.guardrail.description).toBe("Force push forbidden");
    expect(ctx.dsl).toEqual(dslOf(dsl));
  });
});

describe("the context of a guardrail policy (promptContext of foo.log.contracts.agent.guardrail-policy)", () => {
  it("provides guardrail_policy with id and dsl", async () => {
    const dsl = createMinimalDsl();
    const ctx = await contextOf(dsl, "guardrail_policy", "default");
    expect(ctx.guardrail_policy.id).toBe("default");
    expect(ctx.guardrail_policy.rules).toHaveLength(1);
    expect(ctx.guardrail_policy.rules[0].guardrail).toBe("no-force-push");
    expect(ctx.dsl).toEqual(dslOf(dsl));
  });
});

describe("the context of the system of a render with bindings (systemContext of foo.log.contracts.agent.team)", () => {
  const binding = {
    software: "cursor",
    version: 1 as const,
    guardrail_impl: {
      "no-force-push": {
        checks: [
          { matcher: { type: "command_regex" as const, pattern: "git push.*--force" }, message: "Force push blocked" },
        ],
      },
    },
  };

  /** The context of the system of the render of a configuration in a new directory (the configuration file `config`, the DSL and the binding files of `bindings` beside it). */
  async function systemContextOf(dsl: ReturnType<typeof createMinimalDsl>, config: string, bindings: Record<string, unknown>): Promise<Record<string, unknown>> {
    const dir = mkdtempSync(join(tmpdir(), "agent-contracts-system-context-"));
    try {
      writeFileSync(join(dir, "agent-contracts.config.yaml"), config);
      writeFileSync(join(dir, "agent-contracts.yaml"), JSON.stringify(dsl));
      for (const [file, value] of Object.entries(bindings)) writeFileSync(join(dir, file), JSON.stringify(value));
      const loaded = Object.keys(bindings).map((file) => ({ filePath: join(dir, file), binding: bindings[file] }));
      return await contextOf(dsl, "system", "system", { config: join(dir, "agent-contracts.config.yaml"), dsl: join(dir, "agent-contracts.yaml"), bindings: loaded });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("returns the basic context when the configuration names no bindings", async () => {
    const ctx = await systemContextOf(createMinimalDsl(), "dsl: ./agent-contracts.yaml\nactive_guardrail_policy: default\n", {});
    expect(ctx.guardrailEnforcement).toBeUndefined();
    expect(ctx.bindings).toBeUndefined();
    expect(Object.keys(ctx)).toEqual(["system", "dsl"]);
  });

  it("includes the bindings that the configuration names", async () => {
    const ctx = await systemContextOf(createMinimalDsl(), "dsl: ./agent-contracts.yaml\nbindings: [./binding.yaml]\nactive_guardrail_policy: default\n", { "binding.yaml": binding });
    expect(ctx.bindings).toEqual([binding]);
  });

  it("builds guardrailEnforcement from the active policy and the bindings", async () => {
    const ctx = await systemContextOf(createMinimalDsl(), "dsl: ./agent-contracts.yaml\nbindings: [./binding.yaml]\nactive_guardrail_policy: default\n", { "binding.yaml": binding });
    const enforcement = ctx.guardrailEnforcement as Record<string, unknown>[];
    expect(enforcement).toHaveLength(1);
    const entry = enforcement[0];
    expect(entry.guardrail_id).toBe("no-force-push");
    expect(entry.severity).toBe("critical");
    expect(entry.action).toBe("block");
    expect(entry.scoped_tools).toEqual(["lint"]);
    expect(entry.trigger).toBe("command_regex");
  });

  it("skips guardrailEnforcement without an active policy", async () => {
    const ctx = await systemContextOf(createMinimalDsl(), "dsl: ./agent-contracts.yaml\nbindings: [./binding.yaml]\n", { "binding.yaml": binding });
    expect(ctx.guardrailEnforcement).toBeUndefined();
    expect(ctx.bindings).toHaveLength(1);
  });

  it("sets trigger to null when no binding implements the guardrail", async () => {
    const ctx = await systemContextOf(createMinimalDsl(), "dsl: ./agent-contracts.yaml\nbindings: [./binding.yaml]\nactive_guardrail_policy: default\n", { "binding.yaml": { software: "cursor", version: 1 } });
    const enforcement = ctx.guardrailEnforcement as Record<string, unknown>[];
    expect(enforcement).toHaveLength(1);
    expect(enforcement[0].trigger).toBeNull();
  });
});
