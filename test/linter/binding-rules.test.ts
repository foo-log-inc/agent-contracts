import { resolve, join } from "node:path";
import { describe, it, expect } from "vitest";
import { type Dsl } from "../../src/types.js";
import { dslOf, lintDiagnosticsOf } from "../support/dsl.js";

const fixturesDir = resolve(import.meta.dirname, "../fixtures");
const speckeeperCliContract = join(fixturesDir, "cli-contracts/speckeeper-cli-contract.yaml");

function makeDsl(partial: Partial<Record<string, unknown>>): Dsl {
  return dslOf({
    version: 1,
    system: { id: "s", name: "S", default_workflow_order: ["implement"] },
    ...partial,
  });
}

describe("bindingCompletenessRule", () => {
  it("warns when command effects reference slots missing from artifact_bindings", async () => {
    const dsl = makeDsl({
      agents: { a1: { role_name: "R", purpose: "P" } },
      artifacts: {
        spec: { type: "doc", owner: "a1", producers: ["a1"], editors: ["a1"], consumers: ["a1"], states: ["draft"] },
        output: { type: "doc", owner: "a1", producers: ["a1"], editors: ["a1"], consumers: ["a1"], states: ["draft"] },
      },
      tools: {
        speckeeper: {
          kind: "cli",
          invokable_by: ["a1"],
          cli_contract: speckeeperCliContract,
          command: "build",
          artifact_bindings: {
            "spec-source": "spec",
          },
        },
      },
    });

    const diags = await lintDiagnosticsOf(dsl, "binding-completeness");
    expect(diags.length).toBe(1);
    expect(diags[0].severity).toBe("warning");
    expect(diags[0].ruleId).toBe("binding-completeness");
    expect(diags[0].message).toContain("output-docs");
  });

  it("passes when artifact_bindings cover all referenced slots", async () => {
    const dsl = makeDsl({
      agents: { a1: { role_name: "R", purpose: "P" } },
      artifacts: {
        spec: { type: "doc", owner: "a1", producers: ["a1"], editors: ["a1"], consumers: ["a1"], states: ["draft"] },
        output: { type: "doc", owner: "a1", producers: ["a1"], editors: ["a1"], consumers: ["a1"], states: ["draft"] },
      },
      tools: {
        speckeeper: {
          kind: "cli",
          invokable_by: ["a1"],
          cli_contract: speckeeperCliContract,
          command: "build",
          artifact_bindings: {
            "spec-source": "spec",
            "output-docs": "output",
          },
        },
      },
    });

    const diags = await lintDiagnosticsOf(dsl, "binding-completeness");
    expect(diags).toHaveLength(0);
  });

  it("skips when cli-contract file cannot be loaded", async () => {
    const dsl = makeDsl({
      agents: { a1: { role_name: "R", purpose: "P" } },
      tools: {
        missing: {
          kind: "cli",
          invokable_by: ["a1"],
          cli_contract: "nonexistent-tool/cli-contract.yaml",
          command: "build",
          artifact_bindings: { slot: "art1" },
        },
      },
    });

    const diags = await lintDiagnosticsOf(dsl, "binding-completeness");
    expect(diags).toHaveLength(0);
  });
});

describe("bindingDirectionMatchRule", () => {
  it("warns when invoking agent lacks can_write_artifacts for a write slot", async () => {
    const dsl = makeDsl({
      agents: { a1: { role_name: "R", purpose: "P", can_write_artifacts: [] } },
      artifacts: {
        spec: { type: "doc", owner: "a1", producers: ["a1"], editors: ["a1"], consumers: ["a1"], states: ["draft"] },
        output: { type: "doc", owner: "a1", producers: ["a1"], editors: ["a1"], consumers: ["a1"], states: ["draft"] },
      },
      tools: {
        speckeeper: {
          kind: "cli",
          invokable_by: ["a1"],
          cli_contract: speckeeperCliContract,
          command: "build",
          artifact_bindings: {
            "spec-source": "spec",
            "output-docs": "output",
          },
        },
      },
    });

    const diags = await lintDiagnosticsOf(dsl, "binding-direction-match");
    expect(diags.length).toBe(1);
    expect(diags[0].severity).toBe("warning");
    expect(diags[0].ruleId).toBe("binding-direction-match");
    expect(diags[0].message).toContain("output");
    expect(diags[0].message).toContain("a1");
  });

  it("passes when invoking agent has can_write_artifacts for write slot", async () => {
    const dsl = makeDsl({
      agents: { a1: { role_name: "R", purpose: "P", can_write_artifacts: ["output"] } },
      artifacts: {
        spec: { type: "doc", owner: "a1", producers: ["a1"], editors: ["a1"], consumers: ["a1"], states: ["draft"] },
        output: { type: "doc", owner: "a1", producers: ["a1"], editors: ["a1"], consumers: ["a1"], states: ["draft"] },
      },
      tools: {
        speckeeper: {
          kind: "cli",
          invokable_by: ["a1"],
          cli_contract: speckeeperCliContract,
          command: "build",
          artifact_bindings: {
            "spec-source": "spec",
            "output-docs": "output",
          },
        },
      },
    });

    const diags = await lintDiagnosticsOf(dsl, "binding-direction-match");
    expect(diags).toHaveLength(0);
  });

  it("passes when invoking agent owns the write artifact via own_artifacts", async () => {
    const dsl = makeDsl({
      agents: { a1: { role_name: "R", purpose: "P", own_artifacts: ["output"] } },
      artifacts: {
        spec: { type: "doc", owner: "a1", producers: ["a1"], editors: ["a1"], consumers: ["a1"], states: ["draft"] },
        output: { type: "doc", owner: "a1", producers: ["a1"], editors: ["a1"], consumers: ["a1"], states: ["draft"] },
      },
      tools: {
        speckeeper: {
          kind: "cli",
          invokable_by: ["a1"],
          cli_contract: speckeeperCliContract,
          command: "build",
          artifact_bindings: {
            "spec-source": "spec",
            "output-docs": "output",
          },
        },
      },
    });

    const diags = await lintDiagnosticsOf(dsl, "binding-direction-match");
    expect(diags).toHaveLength(0);
  });

  it("skips when cli-contract file cannot be loaded", async () => {
    const dsl = makeDsl({
      agents: { a1: { role_name: "R", purpose: "P" } },
      tools: {
        missing: {
          kind: "cli",
          invokable_by: ["a1"],
          cli_contract: "nonexistent-tool/cli-contract.yaml",
          command: "build",
          artifact_bindings: { "output-docs": "output" },
        },
      },
    });

    const diags = await lintDiagnosticsOf(dsl, "binding-direction-match");
    expect(diags).toHaveLength(0);
  });
});

describe("slotDeclarationExistsRule", () => {
  it("warns when artifact_bindings key is not in cli-contract artifactSlots", async () => {
    const dsl = makeDsl({
      agents: { a1: { role_name: "R", purpose: "P" } },
      artifacts: {
        spec: { type: "doc", owner: "a1", producers: ["a1"], editors: ["a1"], consumers: ["a1"], states: ["draft"] },
      },
      tools: {
        speckeeper: {
          kind: "cli",
          invokable_by: ["a1"],
          cli_contract: speckeeperCliContract,
          command: "lint",
          artifact_bindings: {
            "spec-source": "spec",
            "unknown-slot": "spec",
          },
        },
      },
    });

    const diags = await lintDiagnosticsOf(dsl, "slot-declaration-exists");
    expect(diags.length).toBe(1);
    expect(diags[0].severity).toBe("warning");
    expect(diags[0].ruleId).toBe("slot-declaration-exists");
    expect(diags[0].message).toContain("unknown-slot");
  });

  it("passes when all artifact_bindings keys exist in artifactSlots", async () => {
    const dsl = makeDsl({
      agents: { a1: { role_name: "R", purpose: "P" } },
      artifacts: {
        spec: { type: "doc", owner: "a1", producers: ["a1"], editors: ["a1"], consumers: ["a1"], states: ["draft"] },
        design: { type: "doc", owner: "a1", producers: ["a1"], editors: ["a1"], consumers: ["a1"], states: ["draft"] },
      },
      tools: {
        speckeeper: {
          kind: "cli",
          invokable_by: ["a1"],
          cli_contract: speckeeperCliContract,
          command: "lint",
          artifact_bindings: {
            "spec-source": "spec",
            "design-models": "design",
          },
        },
      },
    });

    const diags = await lintDiagnosticsOf(dsl, "slot-declaration-exists");
    expect(diags).toHaveLength(0);
  });

  it("skips when cli-contract file cannot be loaded", async () => {
    const dsl = makeDsl({
      agents: { a1: { role_name: "R", purpose: "P" } },
      tools: {
        missing: {
          kind: "cli",
          invokable_by: ["a1"],
          cli_contract: "nonexistent-tool/cli-contract.yaml",
          artifact_bindings: { "unknown-slot": "spec" },
        },
      },
    });

    const diags = await lintDiagnosticsOf(dsl, "slot-declaration-exists");
    expect(diags).toHaveLength(0);
  });
});

describe("configPathConsistencyRule", () => {
  it("emits info when control artifact has no path_patterns", async () => {
    const dsl = makeDsl({
      agents: { a1: { role_name: "R", purpose: "P" } },
      artifacts: {
        config: {
          type: "config",
          authority: "control",
          owner: "a1",
          producers: ["a1"],
          editors: ["a1"],
          consumers: ["a1"],
          states: ["draft"],
        },
      },
      tools: {
        t1: {
          kind: "cli",
          invokable_by: ["a1"],
          artifact_bindings: {
            "config-slot": "config",
          },
        },
      },
    });

    const diags = await lintDiagnosticsOf(dsl, "config-path-consistency");
    expect(diags.length).toBe(1);
    expect(diags[0].severity).toBe("info");
    expect(diags[0].ruleId).toBe("config-path-consistency");
    expect(diags[0].message).toContain("config");
    expect(diags[0].message).toContain("path_patterns");
  });

  it("passes when control artifact has path_patterns", async () => {
    const dsl = makeDsl({
      agents: { a1: { role_name: "R", purpose: "P" } },
      artifacts: {
        config: {
          type: "config",
          authority: "control",
          path_patterns: ["**/*.yaml"],
          owner: "a1",
          producers: ["a1"],
          editors: ["a1"],
          consumers: ["a1"],
          states: ["draft"],
        },
      },
      tools: {
        t1: {
          kind: "cli",
          invokable_by: ["a1"],
          artifact_bindings: {
            "config-slot": "config",
          },
        },
      },
    });

    const diags = await lintDiagnosticsOf(dsl, "config-path-consistency");
    expect(diags).toHaveLength(0);
  });
});
