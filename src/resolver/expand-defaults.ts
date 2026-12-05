import { checkDocument } from "../ssot/index.js";

/**
 * Fill all the defaults of the Schemas of the Contracts (contracts/) into the resolved DSL, and return the
 * fully-expanded plain object.
 *
 * If the DSL breaks a Schema, the original data is returned unchanged so that `resolve` remains non-destructive.
 */
export async function expandDefaults(
  data: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const { value } = await checkDocument("dsl", data);
  if (value === undefined) return data;
  return value as Record<string, unknown>;
}
