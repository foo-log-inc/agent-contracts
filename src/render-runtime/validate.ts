import Ajv2020 from "ajv/dist/2020.js";
import type { ValidateSchema } from "ssot-contracts/render";

const ajv = new Ajv2020({ allErrors: true, strict: false });

/**
 * The validation function the Render Runtime receives (it has no JSON Schema processor of its own):
 * validates a Renderer Contract, an input and an Engine configuration against a JSON Schema (Draft 2020-12).
 * A Schema that cannot be compiled throws, and the Runtime reports INVALID_CONTRACT.
 */
export const validateSchema: ValidateSchema = (schema, value) => {
  const validate = ajv.compile(schema);
  if (validate(value)) return [];
  return (validate.errors ?? []).map((error) => ({
    pointer: error.instancePath,
    reason: error.message ?? "does not satisfy the Schema",
  }));
};
