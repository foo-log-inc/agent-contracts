import { describe, expect, it } from "vitest";
import { dslOf, referenceDiagnosticsOf } from "../support/dsl.js";

const handoff = { version: 1, schema: { type: "object" } };

function minimalArtifact(owner = "a1") {
  return {
    type: "code",
    owner,
    producers: [owner],
    editors: [owner],
    consumers: [owner],
    states: ["draft"],
  };
}

function buildBaseDsl() {
  return {
    version: 1,
    system: {
      id: "sys",
      name: "System",
      default_workflow_order: ["feature-implement", "w1"],
    },
    agents: {
      a1: {
        role_name: "R",
        purpose: "P",
        can_read_artifacts: ["api_contract"],
      },
    },
    artifacts: {
      api_contract: minimalArtifact(),
    },
    handoff_types: {
      "task-delegation": handoff,
      "feature-request": handoff,
      "implementation-result": handoff,
      "h-in": handoff,
      "h-out": handoff,
    },
    workflow: {
      "feature-implement": {
        steps: [{ type: "handoff" as const, handoff_kind: "task-delegation" }],
      },
      w1: {
        steps: [
          {
            type: "team_task" as const,
            to_team: "backend",
            workflow: "implement",
            handoff: "h-in",
            expects: "h-out",
          },
        ],
      },
    },
    imports: {
      backend: { interface: "./teams/backend/team-interface.yaml" },
    },
    team_interface: {
      version: 1,
      accepts: {
        workflows: {
          implement: {
            internal_workflow: "feature-implement",
            input_handoff: "feature-request",
            output_handoff: "implementation-result",
          },
        },
      },
      exposes: { artifacts: ["api_contract"] },
    },
  };
}

describe("reference diagnostics team_interface and team_task", () => {
  it("has no diagnostics for team_interface with valid internal refs", async () => {
    const dsl = dslOf(buildBaseDsl());
    expect(await referenceDiagnosticsOf(dsl)).toEqual([]);
  });

  it("reports team-interface-workflow-not-found for unknown internal workflow", async () => {
    const raw = buildBaseDsl();
    raw.team_interface = {
      version: 1,
      accepts: {
        workflows: {
          implement: {
            internal_workflow: "missing-workflow",
            input_handoff: "feature-request",
            output_handoff: "implementation-result",
          },
        },
      },
    };
    const dsl = dslOf(raw);
    const diagnostics = await referenceDiagnosticsOf(dsl);
    expect(diagnostics.some((d) => d.code === "team-interface-workflow-not-found")).toBe(true);
  });

  it("reports team-interface-handoff-not-found for unknown handoff ref", async () => {
    const raw = buildBaseDsl();
    raw.team_interface = {
      version: 1,
      accepts: {
        workflows: {
          implement: {
            internal_workflow: "feature-implement",
            input_handoff: "no-such-handoff",
            output_handoff: "implementation-result",
          },
        },
      },
    };
    const dsl = dslOf(raw);
    const diagnostics = await referenceDiagnosticsOf(dsl);
    expect(diagnostics.some((d) => d.code === "team-interface-handoff-not-found")).toBe(true);
  });

  it("reports team-interface-artifact-not-found for unknown exposed artifact", async () => {
    const raw = buildBaseDsl();
    raw.team_interface = {
      version: 1,
      accepts: {
        workflows: {
          implement: {
            internal_workflow: "feature-implement",
            input_handoff: "feature-request",
            output_handoff: "implementation-result",
          },
        },
      },
      exposes: { artifacts: ["ghost-artifact"] },
    };
    const dsl = dslOf(raw);
    const diagnostics = await referenceDiagnosticsOf(dsl);
    expect(diagnostics.some((d) => d.code === "team-interface-artifact-not-found")).toBe(true);
  });

  it("has no diagnostics for team_task step when imports and handoffs are valid", async () => {
    const dsl = dslOf(buildBaseDsl());
    const teamTaskDiags = (await referenceDiagnosticsOf(dsl)).filter((d) =>
      d.path.includes("steps[0]"),
    );
    expect(teamTaskDiags).toEqual([]);
  });

  it("reports team-task-missing-imports when dsl.imports is absent", async () => {
    const raw = buildBaseDsl();
    delete (raw as { imports?: unknown }).imports;
    const dsl = dslOf(raw);
    const diagnostics = await referenceDiagnosticsOf(dsl);
    expect(diagnostics.some((d) => d.code === "team-task-missing-imports")).toBe(true);
  });

  it("reports team-import-not-found for team_task to_team not in imports", async () => {
    const raw = buildBaseDsl();
    raw.imports = { other_team: { interface: "./other.yaml" } };
    const dsl = dslOf(raw);
    const diagnostics = await referenceDiagnosticsOf(dsl);
    expect(diagnostics.some((d) => d.code === "team-import-not-found")).toBe(true);
  });

  it("reports reference-not-found for team_task handoff / expects", async () => {
    const raw = buildBaseDsl();
    raw.workflow = {
      ...raw.workflow,
      w1: {
        steps: [
          {
            type: "team_task" as const,
            to_team: "backend",
            workflow: "implement",
            handoff: "unknown-handoff",
            expects: "h-out",
          },
        ],
      },
    };
    const dsl = dslOf(raw);
    const diagnostics = await referenceDiagnosticsOf(dsl);
    const handoffRefs = diagnostics.filter(
      (d) => d.code === "reference-not-found" && d.path.includes("handoff"),
    );
    expect(handoffRefs.length).toBeGreaterThan(0);

    const raw2 = buildBaseDsl();
    raw2.workflow = {
      ...raw2.workflow,
      w1: {
        steps: [
          {
            type: "team_task" as const,
            to_team: "backend",
            workflow: "implement",
            handoff: "h-in",
            expects: "unknown-expects",
          },
        ],
      },
    };
    const dsl2 = dslOf(raw2);
    const diagnostics2 = await referenceDiagnosticsOf(dsl2);
    expect(
      diagnostics2.some(
        (d) => d.code === "reference-not-found" && d.path.includes("expects"),
      ),
    ).toBe(true);
  });
});
