/**
 * The members of a document in the order of the Schema of their Contract.
 *
 * A document is read in a stable order: the members the Schema names come first, in the order of its `properties`,
 * then the other members in the order the author wrote them. The generated files and the audit text list the members
 * of an object in the order of its value, so the order must not depend on how the author wrote the document, and it
 * is the one the Schemas declare. The order is applied to the value that ssot-contracts returns (the defaults are
 * appended to a value, not placed where the Schema declares them).
 */

import { escapePointerToken } from "./pointer.js";

type Schema = Record<string, unknown>;

function isSchema(v: unknown): v is Schema {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** The sub-Schemas of a keyword that holds a list of Schemas. */
function listOf(schema: Schema, keyword: string): Schema[] {
  const found = schema[keyword];
  return Array.isArray(found) ? found.filter(isSchema) : [];
}

/**
 * Whether the object `value` has the shape that `schema` states with `type`, `required` and the `const` members of
 * `properties`: the test of the branch of a union (`oneOf`, `anyOf`) and of the condition of an `if`.
 */
function selects(schema: Schema, value: Record<string, unknown>): boolean {
  const type = schema["type"];
  if (typeof type === "string" && type !== "object") return false;
  const required = schema["required"];
  if (Array.isArray(required) && !required.every((k) => typeof k === "string" && k in value)) return false;
  const properties = schema["properties"];
  if (isSchema(properties)) {
    for (const [name, sub] of Object.entries(properties)) {
      if (isSchema(sub) && "const" in sub && !(name in value && value[name] === sub["const"])) return false;
    }
  }
  return true;
}

/** The properties of an object value: those of the Schema, then those of the branches of it that the value selects. */
function propertiesOf(schema: Schema, value: Record<string, unknown>, found: Map<string, Schema>): void {
  const properties = schema["properties"];
  if (isSchema(properties)) {
    for (const [name, sub] of Object.entries(properties)) if (!found.has(name) && isSchema(sub)) found.set(name, sub);
  }
  for (const member of listOf(schema, "allOf")) {
    const condition = member["if"];
    if (isSchema(condition)) {
      const branch = isSchema(member["then"]) ? member["then"] : undefined;
      if (selects(condition, value) && branch) propertiesOf(branch, value, found);
      continue;
    }
    propertiesOf(member, value, found);
  }
  for (const keyword of ["oneOf", "anyOf"]) {
    const branch = listOf(schema, keyword).find((b) => selects(b, value));
    if (branch) propertiesOf(branch, value, found);
  }
}

function orderValue(value: unknown, pointer: string, inherited: Schema | undefined, byPointer: ReadonlyMap<string, Schema>): unknown {
  const schema = byPointer.get(pointer) ?? inherited;
  if (Array.isArray(value)) {
    const items = schema !== undefined && isSchema(schema["items"]) ? schema["items"] : undefined;
    return value.map((item, i) => orderValue(item, `${pointer}/${i}`, items, byPointer));
  }
  if (!isObject(value)) return value;
  const known = new Map<string, Schema>();
  if (schema !== undefined) propertiesOf(schema, value, known);
  const rest = schema !== undefined && isSchema(schema["additionalProperties"]) ? schema["additionalProperties"] : undefined;
  const result: Record<string, unknown> = {};
  const member = (name: string, sub: Schema | undefined): void => {
    result[name] = orderValue(value[name], `${pointer}/${escapePointerToken(name)}`, sub, byPointer);
  };
  for (const [name, sub] of known) if (name in value) member(name, sub);
  for (const name of Object.keys(value)) if (!known.has(name)) member(name, rest);
  return result;
}

/**
 * `document` with the members of every object in the order of the Schema that governs it. `schemas` maps the
 * JSON Pointer of each Instance (the document as a whole is `""`) to the Schema of its Contract; the Schema of
 * a position below an Instance is the sub-Schema that states it.
 */
export function orderByContract(document: unknown, schemas: ReadonlyMap<string, Record<string, unknown>>): unknown {
  return orderValue(document, "", undefined, schemas);
}
