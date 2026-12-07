import { describe, it, expect } from "vitest";
import { type Dsl } from "../src/types.js";
import { contextOf, dslOf, lintDiagnosticsOf } from "./support/dsl.js";

function makeDsl(partial: Partial<Record<string, unknown>>): Dsl {
  return dslOf({
    version: 1,
    system: { id: "s", name: "S", default_workflow_order: ["implement"] },
    ...partial,
  });
}

describe("the related validations of the context of a tool", () => {
  it("lists the validations that the tool executes in the code point order of their IDs", async () => {
    const dsl = makeDsl({
      agents: { a1: { role_name: "R", purpose: "P" } },
      tools: { t1: { kind: "cli", invokable_by: ["a1"] } },
      validations: {
        zlast: {
          target_artifact: "x",
          kind: "mechanical",
          executor_type: "tool",
          executor: "t1",
          blocking: true,
        },
        afirst: {
          target_artifact: "x",
          kind: "mechanical",
          executor_type: "tool",
          executor: "t1",
          blocking: false,
        },
        Bupper: {
          target_artifact: "x",
          kind: "mechanical",
          executor_type: "tool",
          executor: "t1",
          blocking: false,
        },
      },
    });
    const entries = (await contextOf(dsl, "tool", "t1")).relatedValidations as { validation_id: string }[];
    // The code point order puts an upper case letter before a lower case one (the order of localeCompare put "Bupper" second).
    expect(entries.map((e) => e.validation_id)).toEqual(["Bupper", "afirst", "zlast"]);
  });
});

describe("validation-executor-no-context lint rule", () => {
  it("warns when agent executor exists but can_perform_validations omits the validation", async () => {
    const dsl = makeDsl({
      agents: { reviewer: { role_name: "R", purpose: "P", can_perform_validations: [] } },
      validations: {
        "code-review": {
          target_artifact: "source-code",
          kind: "semantic",
          executor_type: "agent",
          executor: "reviewer",
          blocking: true,
        },
      },
    });
    const diags = await lintDiagnosticsOf(dsl, "validation-executor-no-context");
    expect(diags).toHaveLength(1);
    expect(diags[0].severity).toBe("warning");
    expect(diags[0].ruleId).toBe("validation-executor-no-context");
    expect(diags[0].path).toBe("agents.reviewer.can_perform_validations");
  });

  it("is clean when the agent lists the validation in can_perform_validations", async () => {
    const dsl = makeDsl({
      agents: {
        reviewer: { role_name: "R", purpose: "P", can_perform_validations: ["code-review"] },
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
    });
    const diags = await lintDiagnosticsOf(dsl, "validation-executor-no-context");
    expect(diags).toHaveLength(0);
  });

  it("warns when tool executor is not defined in tools", async () => {
    const dsl = makeDsl({
      agents: { a1: { role_name: "R", purpose: "P" } },
      tools: { t1: { kind: "cli", invokable_by: ["a1"] } },
      validations: {
        "gate": {
          target_artifact: "x",
          kind: "mechanical",
          executor_type: "tool",
          executor: "no-such-tool",
          blocking: true,
        },
      },
    });
    const diags = await lintDiagnosticsOf(dsl, "validation-executor-no-context");
    expect(diags).toHaveLength(1);
    expect(diags[0].path).toBe("validations.gate.executor");
  });

  it("is clean for tool executor when the tool exists", async () => {
    const dsl = makeDsl({
      agents: { a1: { role_name: "R", purpose: "P" } },
      tools: { t1: { kind: "cli", invokable_by: ["a1"] } },
      validations: {
        "gate": {
          target_artifact: "x",
          kind: "mechanical",
          executor_type: "tool",
          executor: "t1",
          blocking: true,
        },
      },
    });
    const diags = await lintDiagnosticsOf(dsl, "validation-executor-no-context");
    expect(diags).toHaveLength(0);
  });
});

describe("lint integration", () => {
  it("includes validation-executor-no-context when agent wiring is wrong", async () => {
    const dsl = makeDsl({
      agents: { reviewer: { role_name: "R", purpose: "P", can_perform_validations: [] } },
      validations: {
        v1: {
          target_artifact: "a",
          kind: "mechanical",
          executor_type: "agent",
          executor: "reviewer",
          blocking: false,
        },
      },
    });
    const diags = await lintDiagnosticsOf(dsl);
    expect(diags.some((d) => d.ruleId === "validation-executor-no-context")).toBe(true);
  });
});
