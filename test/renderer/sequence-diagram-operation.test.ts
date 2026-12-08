import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "yaml";
import { generate } from "ssot-contracts";
import type { Dsl } from "../../src/types.js";
import { resolveDsl } from "../../src/ssot/index.js";
import { operationSource } from "../../src/ssot/source.js";
import { compiledBehaviors } from "../../src/generated/behaviors/index.js";
import { generateSequenceDiagram } from "../../src/renderer/sequence-diagram.js";
import { contextOf, dslOf } from "../support/dsl.js";

/**
 * The sequence diagram of each workflow that the operation sequenceDiagram of agent.workflow gives is the one of the helper
 * sequenceDiagram (generateSequenceDiagram with the tasks of the context of the workflow), for the DSLs of sample/multi-team, dsl_base and
 * test/fixtures/full (without its `extends`), and test/fixtures/workflow-diagrams, whose steps take every branch of the diagram.
 */

const ROOT = resolve(import.meta.dirname, "../..");

/** The DSL of the file, composed (test/fixtures/full without its `extends`, whose package is not installed, as scripts/render-baseline.ts reads it), with the defaults applied. */
function dslAt(path: string): Dsl {
  if (path === "test/fixtures/full/agent-contracts.yaml") return dslOf(parse(readFileSync(resolve(ROOT, path), "utf8").replace(/^extends:.*\n/m, "")));
  return dslOf(resolveDsl(resolve(ROOT, path)).data);
}

/** The diagrams of the workflows of `dsl` that the operation gives, by the ID of the workflow. */
async function diagramsOf(dsl: Dsl): Promise<Record<string, string>> {
  const output = ".agent-contracts-embedded/out/sequence-diagrams.json";
  const report = await generate(operationSource(dsl, [{ contract: "agent.workflow@1.0.0", operation: "sequenceDiagram", output }]), { content: true }, { behaviors: compiledBehaviors });
  const texts = JSON.parse(report.files.find((f) => f.path === output)!.content!) as string[];
  return Object.fromEntries(Object.keys(dsl.workflow).map((id, i) => [id, texts[i]]));
}

describe("the operation sequenceDiagram of agent.workflow", () => {
  for (const path of ["sample/multi-team/backend-team.yaml", "dsl_base/agent-contracts.yaml", "test/fixtures/full/agent-contracts.yaml", "test/fixtures/workflow-diagrams/agent-contracts.yaml"]) {
    it(`gives the diagram of the helper for every workflow of ${path}`, async () => {
      const dsl = dslAt(path);
      const diagrams = await diagramsOf(dsl);
      expect(Object.keys(diagrams).length).toBeGreaterThan(0);
      for (const id of Object.keys(dsl.workflow)) {
        const context = await contextOf(dsl, "workflow", id);
        expect(diagrams[id], id).toBe(generateSequenceDiagram(context.workflow, context.relatedTasks, dsl));
      }
    });
  }
});
