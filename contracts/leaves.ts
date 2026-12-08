// The Leaves of agent-contracts: what a Behavior of the Contracts cannot express in the BC vocabulary (behavior-contracts 0.13.6).
// contracts/ssot.config.yaml names the class in `leaves`; ssot-contracts composes this source into the module of a Contract that
// calls `AgentContracts.<leaf>(...)`. `bc` reads the signatures; the bodies are the implementations. The module imports nothing
// but behavior-contracts. A Leaf is called with JSON values.
import { leaf, type Float, type WireValue } from "behavior-contracts";

export class AgentContracts {
  /**
   * The colour of a text in a Mermaid diagram (`rgb(r,g,b)`): the hue is the 32-bit hash of the UTF-16 code units of `s`, with
   * the saturation and the lightness given (0 to 1). The integer arithmetic that wraps at 32 bits, the code units and the
   * rounding of floats are not in the BC vocabulary.
   */
  @leaf static hashToColor(s: string, saturation: Float, lightness: Float): string {
    let hash = 0;
    for (const ch of s) hash = ((hash << 5) - hash + ch.charCodeAt(0)) | 0;
    const h = ((hash % 360) + 360) % 360;
    const c = (1 - Math.abs(2 * lightness - 1)) * saturation;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = lightness - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    return `rgb(${Math.round((r + m) * 255)},${Math.round((g + m) * 255)},${Math.round((b + m) * 255)})`;
  }

  /**
   * An example of a value of the Schema `schema` (the payload of a handoff type without an `example`), which the caller passes
   * with its `allOf` combined (`Std.flattenAllOf`): an object Schema gives its required properties, each the `example`, the
   * `const` or the first of the `enum` of its Schema, else `<name>` for a string (or a Schema with a `format` and no type), 0 for
   * an integer or a number, false for a boolean, an array of the example of its items, the example of an object Schema, or null.
   * Anything else, and a Schema that is only a `$ref`, gives an empty object. The value is built by recursion over the Schema.
   */
  @leaf static exampleFromSchema(schema: WireValue): WireValue {
    type AnyRecord = Record<string, unknown>;
    const isRecord = (v: unknown): v is AnyRecord => typeof v === "object" && v !== null && !Array.isArray(v);
    const ofObject = (s: AnyRecord): AnyRecord => {
      const props = s["properties"];
      if (!isRecord(props)) return {};
      const required = new Set(Array.isArray(s["required"]) ? (s["required"] as unknown[]) : []);
      const result: AnyRecord = {};
      for (const [key, sub] of Object.entries(props)) {
        if (required.has(key)) result[key] = ofProperty(isRecord(sub) ? sub : {}, key);
      }
      return result;
    };
    const ofProperty = (s: AnyRecord, name: string): unknown => {
      if (s["example"] !== undefined) return s["example"];
      if (s["const"] !== undefined) return s["const"];
      const values = s["enum"];
      if (Array.isArray(values) && values.length > 0) return values[0];
      const type = s["type"];
      if (type === "string" || (!type && s["format"])) return `<${name}>`;
      if (type === "integer" || type === "number") return 0;
      if (type === "boolean") return false;
      const items = s["items"];
      if (type === "array") return typeof items === "object" && items !== null ? [ofProperty(items as AnyRecord, "item")] : [];
      if (type === "object" || s["properties"]) return ofObject(s);
      return null;
    };
    if (!isRecord(schema)) return {};
    if (schema["$ref"] && !schema["properties"] && !schema["type"]) return {};
    return schema["type"] === "object" || schema["properties"] ? (ofObject(schema) as WireValue) : {};
  }
}
