import type { Dsl } from "../../src/schema/index.js";
import { applyDefaults } from "../../src/ssot/index.js";

/**
 * A DSL value with the defaults of the Schemas of the Contracts applied (the typed value that the code under test
 * reads). The value is not checked: the tests that check a DSL call validateSchema.
 */
export function dslOf(raw: unknown): Dsl {
  return applyDefaults("dsl", raw) as Dsl;
}
