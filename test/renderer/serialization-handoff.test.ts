import { describe, it, expect } from "vitest";
import { parse } from "yaml";
import { templateRenderer } from "../../src/render-runtime/index.js";
import { handoffEnvelope, handoffPayload, lookupPayloadFields } from "../support/handoff-helpers.js";

const renderTemplate = await templateRenderer();

/** The serialization helpers that the templates call (the standard helpers of ssot-contracts/render), rendered through the Render Runtime of agent-contracts. */
const toYamlString = (value: unknown): string => renderTemplate("{{{yamlBlock value}}}", { value });
const toJsonString = (value: unknown): string => renderTemplate("{{{jsonBlock value}}}", { value });
const toYamlFrontmatter = (value: unknown): string => renderTemplate("{{{yamlFrontmatter value}}}", { value });

describe("serialization helpers of the templates", () => {
  it("toYamlString renders nested objects", () => {
    expect(toYamlString({ task_id: "specify", nested: { a: 1 } })).toBe(
      'task_id: "specify"\nnested:\n  a: 1',
    );
  });

  it("toYamlString keeps arrays nested inside arrays", () => {
    const value = { rows: [[1, 2], [3, 4]] };
    expect(parse(toYamlString(value))).toEqual(value);
  });

  it("toYamlString renders a one-element array on the line after its key", () => {
    const value = { tags: ["x"] };
    expect(toYamlString(value)).toBe('tags:\n  - "x"');
    expect(parse(toYamlString(value))).toEqual(value);
  });

  it("toYamlString output reads back to the same value", () => {
    const value = {
      text: "line1\nline2",
      empty_list: [],
      empty_map: {},
      nested: { only: { a: 1 } },
      items: [{ id: "a", tags: ["t"] }, [["deep"]]],
      "key: with colon": "v",
    };
    expect(parse(toYamlString(value))).toEqual(value);
  });

  it("toJsonString pretty-prints JSON", () => {
    expect(toJsonString({ a: 1, b: ["x"] })).toBe(
      '{\n  "a": 1,\n  "b": [\n    "x"\n  ]\n}',
    );
  });

  it("toYamlFrontmatter wraps content with delimiters", () => {
    expect(toYamlFrontmatter({ type: "task-delegation", version: 1 })).toBe(
      '---\ntype: "task-delegation"\nversion: 1\n---\n',
    );
  });

  it("toYamlFrontmatter handles empty object", () => {
    expect(toYamlFrontmatter({})).toBe("---\n---\n");
  });
});

describe("handoff payload resolution", () => {
  it("prefers example over schema skeleton", () => {
    const payload = handoffPayload({
      version: 1,
      schema: {
        type: "object",
        required: ["task_id"],
        properties: { task_id: { type: "string" } },
      },
      example: { task_id: "from-example" },
    });
    expect(payload).toEqual({ task_id: "from-example" });
  });

  it("generates skeleton from schema required fields", () => {
    const payload = handoffPayload({
      version: 1,
      schema: {
        type: "object",
        required: ["task_id", "validation_result"],
        properties: {
          task_id: { type: "string" },
          validation_result: { type: "string", enum: ["pass", "fail"] },
          notes: { type: "string" },
        },
      },
    });
    expect(payload).toEqual({
      task_id: "<task_id>",
      validation_result: "pass",
    });
  });

  it("resolves allOf composed schemas", () => {
    const payload = handoffPayload({
      version: 1,
      schema: {
        allOf: [
          {
            type: "object",
            required: ["from_agent"],
            properties: { from_agent: { type: "string" } },
          },
          {
            type: "object",
            required: ["objective"],
            properties: { objective: { type: "string" } },
          },
        ],
      },
    });
    expect(payload).toEqual({
      from_agent: "<from_agent>",
      objective: "<objective>",
    });
  });

  it("handoffEnvelope wraps payload with type and version", () => {
    const envelope = handoffEnvelope(
      {
        id: "dsl-task-request",
        version: 1,
        schema: {
          type: "object",
          required: ["task_id"],
          properties: { task_id: { type: "string" } },
        },
      },
    );
    expect(envelope).toEqual({
      type: "dsl-task-request",
      version: 1,
      payload: { task_id: "<task_id>" },
    });
  });

  it("handoffEnvelope accepts id override for record iteration", () => {
    const envelope = handoffEnvelope(
      {
        version: 2,
        schema: { type: "object" },
        example: { ok: true },
      },
      "custom-id",
    );
    expect(envelope).toEqual({
      type: "custom-id",
      version: 2,
      payload: { ok: true },
    });
  });

  it("lookupPayloadFields gives each property of the schema with the allOf combined", () => {
    expect(
      lookupPayloadFields({
        allOf: [
          { type: "object", required: ["mode"], properties: { mode: { type: "string", enum: ["fast", "slow"] } } },
          { properties: { note: { type: "string" } } },
        ],
      }),
    ).toEqual([
      { name: "mode", type: "string", required: true, enum: "fast | slow" },
      { name: "note", type: "string", required: false },
    ]);
  });

  it("a value that is not a handoff type fails the render with the violation of the Schema of the helper's Contract", () => {
    expect(() => renderTemplate("{{{json (handoffPayload h)}}}", { h: { version: 1 } })).toThrow(
      /the input of the operation 'payload' of the Contract foo\.log\.contracts\.agent\.handoff-message@1\.0\.0 violates its Schema/,
    );
    expect(() => renderTemplate("{{{json (lookupPayloadFields schema)}}}", { schema: "text" })).toThrow(/foo\.log\.contracts\.agent\.payload-schema@1\.0\.0 violates its Schema: \/schema/);
  });
});
