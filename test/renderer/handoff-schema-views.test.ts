import { describe, it, expect, afterAll } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { resolveDsl } from "../../src/ssot/index.js";
import { contextOf, dslOf } from "../support/dsl.js";
import { lookupPayloadFields } from "../support/handoff-helpers.js";

/**
 * The views of the schema of a handoff type in the context of an agent - the fields and the resolved schema of the
 * handoffs it produces, the payload keys of the tasks it may delegate and the resolved handoff types (the operation
 * promptView of foo.log.contracts.agent.handoff-type: Std.flattenAllOf, Std.schemaProperties, Std.memberNames and Std.jsonText) and the fields
 * that the helper lookupPayloadFields of the templates renders (the operation payloadFields of foo.log.contracts.agent.payload-schema) - against
 * the views of the functions they replaced (extractSchemaFields and the helper lookupPayloadFields, extractSchemaFieldNames and
 * resolveSchemaRefs, which read the schema with resolveAllOfBefore; written below as they were), for every handoff schema of the composed DSLs of
 * sample/ and test/fixtures/ (the documents of the diagnostics, which have faults, are not read) and for one input of
 * each declared difference. A view differs only where the schema has one of the declared differences:
 *   - allOf: a member that the parts of an allOf give differently (resolveAllOfBefore took the last one; Std.flattenAllOf keeps the allOf)
 *   - enum: a value of an enum that is neither a string nor null (resolveAllOfBefore joined it as JavaScript prints it; now its JSON text)
 *   - type: a `type` that is not a string (a list of types: the field showed the list; now `any`)
 */

const ROOT = resolve(import.meta.dirname, "../..");

/** The composed DSLs of sample/ and test/fixtures/ that have handoff types (test/fixtures/full without its `extends`, whose package is not installed, as scripts/render-baseline.ts reads it). */
const INPUTS = [
  "sample/agent-contracts.yaml",
  "sample/multi-team/backend-team.yaml",
  "sample/multi-team/qa-consumer.yaml",
  "test/fixtures/file-fragment-ref/agent-contracts.yaml",
  "test/fixtures/json-pointer-ref/agent-contracts.yaml",
  "test/fixtures/lazy-typescript/reference-stage.yaml",
  "test/fixtures/minimal/agent-contracts.yaml",
  "test/fixtures/with-bindings/agent-contracts.yaml",
  "test/fixtures/full/agent-contracts.yaml",
];

/** One schema for each declared difference, and their combination. */
const DECLARED: Record<string, Record<string, unknown>> = {
  "declared-allof": {
    allOf: [{ type: "object", properties: { a: { type: "string" } } }, { properties: { a: { type: "integer" } } }],
  },
  "declared-enum": { type: "object", properties: { mode: { enum: ["fast", 2, true, null, { k: "v" }, ["a", "b"]] } } },
  "declared-type": { type: "object", required: ["kinds"], properties: { kinds: { type: ["string", "null"] } } },
};

type Schema = Record<string, unknown>;

/**
 * A schema with its allOf merged as resolveAllOf of agent-contracts before 0.36.0 merged it (the parts in order, a later part overwriting a member
 * and a keyword of an earlier one; the package now gives flattenAllOf of ssot-contracts under the name resolveAllOf).
 */
function resolveAllOfBefore(schema: Schema): Schema {
  const allOf = schema["allOf"];
  if (!Array.isArray(allOf)) return resolveNestedProperties(schema);

  let mergedProperties: Schema = {};
  let mergedRequired: string[] = [];
  const mergedTop: Schema = {};

  for (const sub of allOf) {
    if (typeof sub !== "object" || sub === null || Array.isArray(sub)) continue;
    const subSchema = resolveAllOfBefore(sub as Schema);
    if (subSchema["properties"] && typeof subSchema["properties"] === "object") {
      mergedProperties = { ...mergedProperties, ...(subSchema["properties"] as Schema) };
    }
    if (Array.isArray(subSchema["required"])) {
      mergedRequired = [...mergedRequired, ...(subSchema["required"] as string[])];
    }
    for (const [key, value] of Object.entries(subSchema)) {
      if (key !== "properties" && key !== "required" && key !== "allOf") mergedTop[key] = value;
    }
  }

  for (const [key, value] of Object.entries(schema)) {
    if (key === "allOf") continue;
    if (key === "properties" && typeof value === "object") {
      mergedProperties = { ...mergedProperties, ...(value as Schema) };
    } else if (key === "required" && Array.isArray(value)) {
      mergedRequired = [...mergedRequired, ...(value as string[])];
    } else {
      mergedTop[key] = value;
    }
  }

  const result: Schema = { ...mergedTop };
  if (Object.keys(mergedProperties).length > 0) result["properties"] = resolvePropertySchemas(mergedProperties);
  if (mergedRequired.length > 0) result["required"] = [...new Set(mergedRequired)];
  return result;
}

function resolveNestedProperties(schema: Schema): Schema {
  const props = schema["properties"];
  if (!props || typeof props !== "object") return schema;
  return { ...schema, properties: resolvePropertySchemas(props as Schema) };
}

function resolvePropertySchemas(properties: Schema): Schema {
  const result: Schema = {};
  for (const [key, value] of Object.entries(properties)) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const propSchema = value as Schema;
      result[key] = propSchema["allOf"] ? resolveAllOfBefore(propSchema) : propSchema;
    } else {
      result[key] = value;
    }
  }
  return result;
}

/** The fields of a schema as extractSchemaFields and the helper lookupPayloadFields gave them. */
function fieldsBefore(schema: Schema): unknown[] {
  const effective = resolveAllOfBefore(schema);
  const props = effective["properties"] as Record<string, Record<string, unknown>> | undefined;
  if (!props) return [];
  const requiredSet = new Set((effective["required"] as string[] | undefined) ?? []);
  return Object.entries(props).map(([name, sub]) => {
    const enumVals = sub["enum"] as string[] | undefined;
    return { name, type: (sub["type"] as string) ?? "any", required: requiredSet.has(name), enum: enumVals ? enumVals.join(" | ") : undefined };
  });
}

/** The payload keys of a schema as extractSchemaFieldNames gave them. */
function keysBefore(schema: Schema): string[] {
  const props = resolveAllOfBefore(schema)["properties"];
  return props && typeof props === "object" ? Object.keys(props as Schema) : Object.keys(schema);
}

/** Whether `schema` has a member `key` at any depth. */
function has(value: unknown, key: string): boolean {
  if (Array.isArray(value)) return value.some((v) => has(v, key));
  if (typeof value !== "object" || value === null) return false;
  return Object.entries(value).some(([k, v]) => k === key || has(v, key));
}

/** The declared differences that `schema` has. */
function differencesOf(schema: Schema): Set<string> {
  const found = new Set<string>();
  if (has(schema, "allOf")) found.add("allOf");
  const props = Object.values((resolveAllOfBefore(schema)["properties"] ?? {}) as Record<string, Schema>);
  if (props.some((p) => Array.isArray(p["enum"]) && (p["enum"] as unknown[]).some((v) => typeof v !== "string" && v !== null))) found.add("enum");
  if (props.some((p) => p["type"] !== undefined && typeof p["type"] !== "string")) found.add("type");
  return found;
}

const work = mkdtempSync(join(tmpdir(), "agent-contracts-handoff-views-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

/** The handoff schemas of the inputs (each once) and of the declared differences, by a name. */
function schemas(): Record<string, Schema> {
  const found: Record<string, Schema> = {};
  const seen = new Set<string>();
  for (const input of INPUTS) {
    let file = join(ROOT, input);
    if (input === "test/fixtures/full/agent-contracts.yaml") {
      file = join(work, "dsl-full.yaml");
      writeFileSync(file, readFileSync(join(ROOT, input), "utf8").replace(/^extends:.*\n/m, ""));
    }
    const handoffs = (resolveDsl(file).data["handoff_types"] ?? {}) as Record<string, { schema: Schema }>;
    for (const [id, handoff] of Object.entries(handoffs)) {
      const text = JSON.stringify(handoff.schema);
      if (seen.has(text)) continue;
      seen.add(text);
      found[`${input}#${id}`] = handoff.schema;
    }
  }
  return { ...found, ...DECLARED };
}

describe("the views of the handoff schemas against the functions they replaced", () => {
  it("differ only where a schema has a declared difference", async () => {
    const all = Object.entries(schemas());
    // One DSL with every schema as a handoff type, an agent that returns them all and, for each, a task that the agent may delegate.
    const names = all.map((_, i) => `h-${i}`);
    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: ["w"] },
      agents: { probe: { role_name: "Probe", purpose: "Reads the handoff types", can_return_handoffs: names } },
      tasks: Object.fromEntries(names.map((h) => [`task-${h}`, { description: "d", target_agent: "probe", allowed_from_agents: ["probe"], workflow: "w", input_artifacts: [], invocation_handoff: h, result_handoff: h }])),
      handoff_types: Object.fromEntries(all.map(([, schema], i) => [names[i], { version: 1, schema }])),
    });
    const ctx = await contextOf(dsl, "agent", "probe");
    const returned = (ctx.producerHandoffs as { handoffId: string; taskId?: string; fields: unknown[]; resolvedSchema: Schema }[]).filter((v) => v.taskId === undefined);
    const delegated = ctx.delegatableTasks as { invocation_handoff: string; invocation_payload_keys: string[] }[];
    const resolved = ctx.resolvedHandoffTypes as Record<string, Schema>;

    const differing: Record<string, string[]> = {};
    const unexplained: string[] = [];
    all.forEach(([name, schema], i) => {
      const h = names[i];
      const view = returned.find((v) => v.handoffId === h);
      const keys = delegated.find((t) => t.invocation_handoff === h)?.invocation_payload_keys;
      const same =
        JSON.stringify(view?.fields) === JSON.stringify(fieldsBefore(schema)) &&
        JSON.stringify(lookupPayloadFields(schema)) === JSON.stringify(fieldsBefore(schema)) &&
        JSON.stringify(view?.resolvedSchema) === JSON.stringify(resolveAllOfBefore(schema)) &&
        JSON.stringify(resolved[h]) === JSON.stringify(resolveAllOfBefore(schema)) &&
        JSON.stringify(keys) === JSON.stringify(keysBefore(schema));
      if (same) return;
      const differences = [...differencesOf(schema)];
      if (differences.length === 0) unexplained.push(name);
      for (const d of differences) (differing[d] ??= []).push(name);
    });

    expect(unexplained).toEqual([]);
    // The schemas of sample/ and test/fixtures/ have none of the declared differences: each differing view is one of the inputs of a difference.
    expect(differing).toEqual({ allOf: ["declared-allof"], enum: ["declared-enum"], type: ["declared-type"] });
    // 17 schemas of the inputs (21 handoff types, 4 of them the same as another; 2 with an allOf that has no conflict) and the 3 declared.
    expect(all.length).toBe(20);
  });
});
