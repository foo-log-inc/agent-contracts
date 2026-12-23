import { describe, it, expect } from "vitest";
import { resolve } from "node:path";
import { configFileOf, loadBindings, loadConfig } from "../../src/ssot/config.js";
import { deriveDsl, resolveDsl } from "../../src/ssot/index.js";
import { validateSchema } from "../../src/ssot/validate.js";

/**
 * The bindings of the context of the system of a render with bindings (the operation systemContext of foo.log.contracts.agent.team,
 * which refers to the binding files that the configuration names, `match: file`) are the values that loadBindings
 * reads (the binding files composed with the bindings they extend, the defaults applied, the members in the order of
 * the Schema), member for member, for every configuration with bindings of sample/ and test/fixtures/.
 */

const ROOT = resolve(import.meta.dirname, "../..");

const CONFIGS = [
  "sample/agent-contracts.config.yaml",
  "test/fixtures/with-bindings/agent-contracts.config.yaml",
  "test/fixtures/render-baseline/inputs/guardrails-builtin/config.yaml",
  "test/fixtures/render-baseline/inputs/guardrails-renders/config.yaml",
  "test/fixtures/render-baseline/inputs/guardrails-patch/config.yaml",
  "test/fixtures/render-baseline/inputs/skip-empty/config.yaml",
];

describe("the bindings of the context of the system", () => {
  for (const file of CONFIGS) {
    it(`are those that loadBindings reads: ${file}`, async () => {
      const config = (await loadConfig(resolve(ROOT, file)))!;
      expect(config.bindings.length).toBeGreaterThan(0);
      const checked = await validateSchema(resolveDsl(config.dsl, config.vars).data);
      expect(checked.success).toBe(true);
      const bindings = await loadBindings(config.bindings);
      const derivation = await deriveDsl(checked.data, ["system"], { config: configFileOf(resolve(ROOT, file)), dsl: config.dsl, bindings });
      const context = derivation.contexts.system?.["system"] as Record<string, unknown>;
      expect(JSON.stringify(context["bindings"])).toBe(JSON.stringify(bindings.map((b) => b.binding)));
    });
  }
});
