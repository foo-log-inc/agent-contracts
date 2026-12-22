import { resolve, join } from "node:path";
import { describe, it, expect } from "vitest";
import { type Dsl } from "../../src/types.js";
import { deriveDsl } from "../../src/ssot/index.js";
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

const doc = { type: "doc", owner: "a1", producers: ["a1"], editors: ["a1"], consumers: ["a1"], states: ["draft"] };

function agentWithSpeckeeper(effects?: string[]): Dsl {
  return makeDsl({
    agents: {
      a1: { role_name: "R", purpose: "P", can_execute_tools: ["speckeeper"], ...(effects === undefined ? {} : { effects }) },
    },
    artifacts: { spec: doc, output: doc },
    tools: {
      speckeeper: {
        kind: "cli",
        invokable_by: ["a1"],
        cli_contract: speckeeperCliContract,
        command: "build",
        artifact_bindings: { "spec-source": "spec", "output-docs": "output" },
      },
    },
  });
}

function taskOfSpeckeeper(effects: string[]): Dsl {
  return makeDsl({
    agents: { a1: { role_name: "R", purpose: "P", can_execute_tools: [] } },
    artifacts: { spec: doc },
    tools: {
      speckeeper: { kind: "cli", invokable_by: ["a1"], cli_contract: speckeeperCliContract, command: "lint", artifact_bindings: { "spec-source": "spec" } },
    },
    tasks: {
      t1: {
        description: "Lint",
        target_agent: "a1",
        allowed_from_agents: ["a1"],
        workflow: "implement",
        input_artifacts: [],
        invocation_handoff: "h",
        result_handoff: "h",
        effects,
        execution_steps: [{ id: "s1", action: "lint", uses_tool: "speckeeper" }],
      },
    },
  });
}

describe("the effects of an agent (the operation effectiveEffects of foo.log.contracts.agent.agent)", () => {
  it("aggregates read/write effects from cli_contract artifact_bindings", async () => {
    const dsl = agentWithSpeckeeper();
    const effects = (await deriveDsl(dsl)).agentEffects["a1"];
    expect(effects.derived).toContain("read:spec");
    expect(effects.derived).toContain("write:output");
    expect(effects.effective).toEqual(effects.derived);
    expect(effects.override).toBeUndefined();
  });

  it("applies narrow-only override from agent.effects", async () => {
    const dsl = agentWithSpeckeeper(["read:spec"]);
    const effects = (await deriveDsl(dsl)).agentEffects["a1"];
    expect(effects.override).toEqual(["read:spec"]);
    expect(effects.effective).toEqual(["read:spec"]);
    expect((await lintDiagnosticsOf(dsl, "artifact-dataflow")).filter((d) => d.path.endsWith(".effects"))).toEqual([]);
  });

  it("reports an override that is not derived", async () => {
    const diags = await lintDiagnosticsOf(agentWithSpeckeeper(["network:api"]), "artifact-dataflow");
    expect(diags.filter((d) => d.path.endsWith(".effects")).map((d) => [d.path, d.severity])).toEqual([["agents.a1.effects", "error"]]);
  });
});

describe("the effects of a task (the invariant effectsNarrowDerived of foo.log.contracts.agent.task)", () => {
  it("includes execution step tool effects in derived set", async () => {
    expect((await lintDiagnosticsOf(taskOfSpeckeeper(["read:spec"]), "artifact-dataflow")).filter((d) => d.path.endsWith(".effects"))).toEqual([]);
  });

  it("reports an override that is not derived", async () => {
    const diags = await lintDiagnosticsOf(taskOfSpeckeeper(["write:spec"]), "artifact-dataflow");
    expect(diags.filter((d) => d.path.endsWith(".effects")).map((d) => [d.path, d.severity])).toEqual([["tasks.t1.effects", "error"]]);
  });
});

describe("artifact producers (the invariant hasProducer of foo.log.contracts.agent.artifact)", () => {
  const bare = { type: "doc", owner: "a1", producers: [], editors: [], consumers: ["a1"], states: ["draft"] };
  const task = { description: "D", target_agent: "a1", allowed_from_agents: ["a1"], workflow: "implement", input_artifacts: [], invocation_handoff: "h", result_handoff: "h" };
  const producerWarnings = async (partial: Partial<Record<string, unknown>>): Promise<string[]> =>
    (await lintDiagnosticsOf(makeDsl({ artifacts: { out: bare }, ...partial }), "artifact-dataflow"))
      .filter((d) => d.message.includes("produces"))
      .map((d) => d.path);

  it("collects producers from agents, tools, and execution steps", async () => {
    expect(await producerWarnings({ agents: { a1: { role_name: "R", purpose: "P" } } })).toEqual(["artifacts.out"]);
    expect(await producerWarnings({ agents: { a1: { role_name: "R", purpose: "P", can_write_artifacts: ["out"] } } })).toEqual([]);
    expect(
      await producerWarnings({ agents: { a1: { role_name: "R", purpose: "P" } }, tools: { t1: { kind: "cli", invokable_by: ["a1"], output_artifacts: ["out"] } } }),
    ).toEqual([]);
    expect(
      await producerWarnings({
        agents: { a1: { role_name: "R", purpose: "P" } },
        tasks: { t1: { ...task, execution_steps: [{ id: "s1", action: "write", produces_artifact: "out" }] } },
      }),
    ).toEqual([]);
  });
});
