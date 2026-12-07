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

describe("yamlReservedKeySafetyRule", () => {
  it("warns when decision step uses 'on' without 'routing_key'", async () => {
    const dsl = makeDsl({
      workflow: {
        implement: {
          steps: [
            {
              type: "decision",
              on: "some-field.verdict",
              branches: { PASS: ["next"], FAIL: ["stop"] },
            },
          ],
        },
      },
    });
    const diags = await lintDiagnosticsOf(dsl, "yaml-reserved-key-safety");
    expect(diags).toHaveLength(1);
    expect(diags[0].ruleId).toBe("yaml-reserved-key-safety");
    expect(diags[0].severity).toBe("warning");
    expect(diags[0].path).toBe("workflow.implement.steps[0].on");
    expect(diags[0].message).toContain("routing_key");
  });

  it("does not warn when decision step uses 'routing_key'", async () => {
    const dsl = makeDsl({
      workflow: {
        implement: {
          steps: [
            {
              type: "decision",
              routing_key: "some-field.verdict",
              branches: { PASS: ["next"], FAIL: ["stop"] },
            },
          ],
        },
      },
    });
    const diags = await lintDiagnosticsOf(dsl, "yaml-reserved-key-safety");
    const onWarnings = diags.filter((d) => d.path.endsWith(".on"));
    expect(onWarnings).toHaveLength(0);
  });

  it("does not warn about 'on' when 'routing_key' is also present", async () => {
    const dsl = makeDsl({
      workflow: {
        implement: {
          steps: [
            {
              type: "decision",
              on: "legacy.path",
              routing_key: "some-field.verdict",
              branches: { PASS: ["next"] },
            },
          ],
        },
      },
    });
    const diags = await lintDiagnosticsOf(dsl, "yaml-reserved-key-safety");
    const onWarnings = diags.filter((d) => d.path.endsWith(".on"));
    expect(onWarnings).toHaveLength(0);
  });

  it("warns on YAML reserved words in branch keys", async () => {
    const dsl = makeDsl({
      workflow: {
        implement: {
          steps: [
            {
              type: "decision",
              routing_key: "field.path",
              branches: { yes: ["a"], no: ["b"] },
            },
          ],
        },
      },
    });
    const diags = await lintDiagnosticsOf(dsl, "yaml-reserved-key-safety");
    const branchWarnings = diags.filter((d) => d.path.includes("branches"));
    expect(branchWarnings).toHaveLength(2);
    expect(branchWarnings[0].message).toContain("YAML 1.1 reserved word");
  });

  it("warns on case-insensitive YAML reserved branch keys", async () => {
    const dsl = makeDsl({
      workflow: {
        implement: {
          steps: [
            {
              type: "decision",
              routing_key: "field",
              branches: { TRUE: ["a"], FALSE: ["b"], NORMAL: ["c"] },
            },
          ],
        },
      },
    });
    const diags = await lintDiagnosticsOf(dsl, "yaml-reserved-key-safety");
    const branchWarnings = diags.filter((d) => d.path.includes("branches"));
    expect(branchWarnings).toHaveLength(2);
  });

  it("returns no warnings when no decision steps exist", async () => {
    const dsl = makeDsl({
      workflow: {
        implement: {
          steps: [
            { type: "gate", gate_kind: "evidence-gate" },
          ],
        },
      },
    });
    const diags = await lintDiagnosticsOf(dsl, "yaml-reserved-key-safety");
    expect(diags).toHaveLength(0);
  });

  it("scans multiple workflows", async () => {
    const dsl = makeDsl({
      workflow: {
        phase1: {
          steps: [
            {
              type: "decision",
              on: "field1",
              branches: { A: ["a"] },
            },
          ],
        },
        phase2: {
          steps: [
            {
              type: "decision",
              on: "field2",
              branches: { B: ["b"] },
            },
          ],
        },
      },
    });
    const diags = await lintDiagnosticsOf(dsl, "yaml-reserved-key-safety");
    const onWarnings = diags.filter((d) => d.path.endsWith(".on"));
    expect(onWarnings).toHaveLength(2);
  });
});
