import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "yaml";
import type { Dsl } from "../../src/types.js";
import { deriveDsl, resolveDsl, type PromptContextKind } from "../../src/ssot/index.js";
import { templateRenderer } from "../../src/render-runtime/index.js";
import { contextOf, dslOf } from "../support/dsl.js";

/**
 * The helpers of the templates that run an operation of an Instance of the document (renderers/template.yaml: sequenceDiagram, the
 * operation of foo.log.contracts.agent.workflow on the Instance of the workflow; overviewFlowchart, the operation of foo.log.contracts.agent.dsl on the Instance of the
 * document) in the forms of README.md, for the DSLs of sample, sample/multi-team, dsl_base and test/fixtures/full (without its
 * `extends`), and test/fixtures/workflow-diagrams, whose steps take every branch of the diagram. The outputs are those that the helpers
 * of TypeScript rendered before the helpers ran the operations (test/fixtures/workflow-diagrams: diagrams.json by the ID of the
 * workflow, overview-flowcharts.json in the context of the system).
 */

const ROOT = resolve(import.meta.dirname, "../..");
const fixture = (name: string): unknown => JSON.parse(readFileSync(resolve(ROOT, "test/fixtures/workflow-diagrams", name), "utf8"));
const DIAGRAMS = fixture("diagrams.json") as Record<string, Record<string, string>>;
const FLOWCHARTS = fixture("overview-flowcharts.json") as Record<string, string>;

/** The kinds of the contexts of an element, each of which holds the document (`dsl`). */
const ELEMENT_KINDS: PromptContextKind[] = ["agent", "task", "artifact", "tool", "workflow"];

/** The DSL of the file, composed (test/fixtures/full without its `extends`, whose package is not installed, as scripts/render-baseline.ts reads it), with the defaults applied. */
function dslAt(path: string): Dsl {
  if (path === "test/fixtures/full/agent-contracts.yaml") return dslOf(parse(readFileSync(resolve(ROOT, path), "utf8").replace(/^extends:.*\n/m, "")));
  return dslOf(resolveDsl(resolve(ROOT, path)).data);
}

describe("the helper sequenceDiagram (the operation sequenceDiagram of foo.log.contracts.agent.workflow)", () => {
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

describe("the helper overviewFlowchart (the operation overviewFlowchart of foo.log.contracts.agent.dsl)", () => {
  for (const path of Object.keys(FLOWCHARTS)) {
    it(`renders the tables of the phases of ${path}, in the context of the system and in the context of an element`, async () => {
      const dsl = dslAt(path);
      const expected = FLOWCHARTS[path]!;
      const render = await templateRenderer(dsl);
      const system = await contextOf(dsl, "system", "system");
      expect(render("{{{overviewFlowchart dsl}}}", system)).toBe(expected);
      expect(render("{{{overviewFlowchart}}}", system)).toBe(expected);
      expect(render("{{#with system}}{{{overviewFlowchart ../dsl}}}{{/with}}", system)).toBe(expected);
      const { contexts } = await deriveDsl(dsl, ELEMENT_KINDS);
      for (const kind of ELEMENT_KINDS) {
        for (const [id, context] of Object.entries(contexts[kind] ?? {})) {
          expect(render("{{{overviewFlowchart dsl}}}", context), `${kind} ${id}`).toBe(expected);
          expect(render("{{{overviewFlowchart}}}", context), `${kind} ${id}`).toBe(expected);
        }
      }
    });
  }
});
