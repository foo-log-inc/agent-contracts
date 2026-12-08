import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "yaml";
import type { Dsl } from "../../src/types.js";
import { resolveDsl } from "../../src/ssot/index.js";
import { templateRenderer } from "../../src/render-runtime/index.js";
import { contextOf, dslOf } from "../support/dsl.js";

/**
 * The helper sequenceDiagram of the templates (renderers/template.yaml: the operation sequenceDiagram of agent.workflow on the Instance
 * of the workflow) in the two forms of README.md, for the DSLs of sample/multi-team, dsl_base and test/fixtures/full (without its
 * `extends`), and test/fixtures/workflow-diagrams, whose steps take every branch of the diagram. The diagrams are those that the helper
 * of TypeScript rendered before the helper ran the operation (test/fixtures/workflow-diagrams/diagrams.json, by the ID of the workflow).
 */

const ROOT = resolve(import.meta.dirname, "../..");
const DIAGRAMS = JSON.parse(readFileSync(resolve(ROOT, "test/fixtures/workflow-diagrams/diagrams.json"), "utf8")) as Record<string, Record<string, string>>;

/** The DSL of the file, composed (test/fixtures/full without its `extends`, whose package is not installed, as scripts/render-baseline.ts reads it), with the defaults applied. */
function dslAt(path: string): Dsl {
  if (path === "test/fixtures/full/agent-contracts.yaml") return dslOf(parse(readFileSync(resolve(ROOT, path), "utf8").replace(/^extends:.*\n/m, "")));
  return dslOf(resolveDsl(resolve(ROOT, path)).data);
}

describe("the helper sequenceDiagram (the operation sequenceDiagram of agent.workflow)", () => {
  for (const path of Object.keys(DIAGRAMS)) {
    it(`renders the diagram of every workflow of ${path}, in the context of the workflow and in the context of the system`, async () => {
      const dsl = dslAt(path);
      const expected = DIAGRAMS[path]!;
      expect(Object.keys(expected)).toEqual(Object.keys(dsl.workflow));
      const render = await templateRenderer(dsl);
      for (const id of Object.keys(dsl.workflow)) {
        expect(render("{{{sequenceDiagram}}}", await contextOf(dsl, "workflow", id)), id).toBe(expected[id]);
      }
      const system = await contextOf(dsl, "system", "system");
      expect(render("{{#each dsl.workflow}}{{{sequenceDiagram @key ../dsl}}}{{/each}}", system)).toBe(Object.values(expected).join(""));
    });
  }
});
