import { describe, it, expect } from "vitest";
import { type Dsl } from "../../src/types.js";
import { dslOf, lintDiagnosticsOf } from "../support/dsl.js";

function makeDsl(partial: Partial<Record<string, unknown>>): Dsl {
  return dslOf({
    version: 1,
    system: { id: "s", name: "S", default_workflow_order: ["implement"] },
    ...partial,
  });
}

describe("guardrailPolicyActionStateUndefinedRule", () => {
  it("returns no diagnostics when all when keys are in system.states", async () => {
    const dsl = makeDsl({
      system: {
        id: "s",
        name: "S",
        default_workflow_order: ["implement"],
        states: ["idle", "maintenance"],
      },
      guardrails: { g1: { description: "d", scope: {} } },
      guardrail_policies: {
        p1: {
          rules: [
            {
              guardrail: "g1",
              severity: "critical",
              action: { default: "block", when: { maintenance: "shadow" } },
            },
          ],
        },
      },
    });
    expect(await lintDiagnosticsOf(dsl, "guardrail-policy-action-state-undefined")).toHaveLength(0);
  });

  it("returns error when a when key is not in system.states", async () => {
    const dsl = makeDsl({
      system: {
        id: "s",
        name: "S",
        default_workflow_order: ["implement"],
        states: ["idle"],
      },
      guardrails: { g1: { description: "d", scope: {} } },
      guardrail_policies: {
        p1: {
          rules: [
            {
              guardrail: "g1",
              severity: "critical",
              action: { default: "block", when: { maintenance: "shadow" } },
            },
          ],
        },
      },
    });
    const diags = await lintDiagnosticsOf(dsl, "guardrail-policy-action-state-undefined");
    expect(diags).toHaveLength(1);
    expect(diags[0].severity).toBe("error");
    expect(diags[0].ruleId).toBe("guardrail-policy-action-state-undefined");
    expect(diags[0].message).toContain("maintenance");
  });

  it("returns no diagnostics when action is a simple string", async () => {
    const dsl = makeDsl({
      system: {
        id: "s",
        name: "S",
        default_workflow_order: ["implement"],
        states: ["idle"],
      },
      guardrails: { g1: { description: "d", scope: {} } },
      guardrail_policies: {
        p1: {
          rules: [{ guardrail: "g1", severity: "critical", action: "block" }],
        },
      },
    });
    expect(await lintDiagnosticsOf(dsl, "guardrail-policy-action-state-undefined")).toHaveLength(0);
  });

  it("returns no diagnostics when system.states is empty and no when is used", async () => {
    const dsl = makeDsl({
      guardrails: { g1: { description: "d", scope: {} } },
      guardrail_policies: {
        p1: {
          rules: [{ guardrail: "g1", severity: "critical", action: "block" }],
        },
      },
    });
    expect(await lintDiagnosticsOf(dsl, "guardrail-policy-action-state-undefined")).toHaveLength(0);
  });

  it("returns error when system.states is empty but action.when references a state", async () => {
    const dsl = makeDsl({
      guardrails: { g1: { description: "d", scope: {} } },
      guardrail_policies: {
        p1: {
          rules: [
            {
              guardrail: "g1",
              severity: "critical",
              action: { default: "block", when: { maintenance: "shadow" } },
            },
          ],
        },
      },
    });
    const diags = await lintDiagnosticsOf(dsl, "guardrail-policy-action-state-undefined");
    expect(diags).toHaveLength(1);
    expect(diags[0].severity).toBe("error");
    expect(diags[0].message).toContain("maintenance");
  });
});

describe("systemStatesUnusedRule", () => {
  it("returns no diagnostics when all states are referenced", async () => {
    const dsl = makeDsl({
      system: {
        id: "s",
        name: "S",
        default_workflow_order: ["implement"],
        states: ["idle", "maintenance"],
      },
      guardrails: { g1: { description: "d", scope: {} } },
      guardrail_policies: {
        p1: {
          rules: [
            {
              guardrail: "g1",
              severity: "critical",
              action: {
                default: "block",
                when: { idle: "warn", maintenance: "shadow" },
              },
            },
          ],
        },
      },
    });
    expect(await lintDiagnosticsOf(dsl, "system-states-unused")).toHaveLength(0);
  });

  it("returns info when a state is declared but never used in any policy when", async () => {
    const dsl = makeDsl({
      system: {
        id: "s",
        name: "S",
        default_workflow_order: ["implement"],
        states: ["idle", "orphan"],
      },
      guardrails: { g1: { description: "d", scope: {} } },
      guardrail_policies: {
        p1: {
          rules: [
            {
              guardrail: "g1",
              severity: "critical",
              action: { default: "block", when: { idle: "warn" } },
            },
          ],
        },
      },
    });
    const diags = await lintDiagnosticsOf(dsl, "system-states-unused");
    expect(diags).toHaveLength(1);
    expect(diags[0].severity).toBe("info");
    expect(diags[0].ruleId).toBe("system-states-unused");
    expect(diags[0].message).toContain("orphan");
  });

  it("returns no diagnostics when system.states is empty", async () => {
    const dsl = makeDsl({
      guardrails: { g1: { description: "d", scope: {} } },
      guardrail_policies: {
        p1: {
          rules: [
            {
              guardrail: "g1",
              severity: "critical",
              action: { default: "block", when: { maintenance: "shadow" } },
            },
          ],
        },
      },
    });
    expect(await lintDiagnosticsOf(dsl, "system-states-unused")).toHaveLength(0);
  });

  it("returns info for all states when all policy rules use simple string action", async () => {
    const dsl = makeDsl({
      system: {
        id: "s",
        name: "S",
        default_workflow_order: ["implement"],
        states: ["idle", "maintenance"],
      },
      guardrails: { g1: { description: "d", scope: {} } },
      guardrail_policies: {
        p1: {
          rules: [{ guardrail: "g1", severity: "critical", action: "block" }],
        },
      },
    });
    const diags = await lintDiagnosticsOf(dsl, "system-states-unused");
    expect(diags).toHaveLength(2);
    expect(diags.every(d => d.severity === "info")).toBe(true);
  });
});
