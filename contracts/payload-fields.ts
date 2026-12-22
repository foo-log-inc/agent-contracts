// The Behavior that the handoff types (the context of an agent, foo.log.contracts.agent.handoff-type promptView) and the helper lookupPayloadFields of the
// templates (foo.log.contracts.agent.payload-schema) share: their Contracts name it with `sourceRef: ./payload-fields.ts#PayloadFields.payloadFields`. The
// Self of each has the member `schema` (an object).
// This file is not compiled by itself: ssot-contracts takes the source of the method into the module of each Contract.

export class PayloadFields {
  /**
   * The fields of the Schema `schema` with its allOf combined (Std.flattenAllOf): each property in the order of the document with its
   * type (a string type, else `any`), whether it is required and its enum as text (a string is itself, null is empty and any other
   * value is its JSON text; the values are joined by " | "; none when the property has no enum).
   */
  @behavior static payloadFields(self: Self): { name: string; type: string; required: boolean; enum?: string | null }[] {
    const properties: SchemaProperty[] = Std.schemaProperties(Std.flattenAllOf(self.schema));
    // The values of each enum, each with its JSON text (a Leaf is called by a top-level map only).
    const values: { prop: string; value: WireValue }[] = properties.map((p) => (p.enum ?? []).map((v) => ({ prop: p.name, value: v }))).flat();
    const texts = values.map((q) => Std.jsonText(q.value));
    const joined: { name: string; type: string; required: boolean; hasEnum: boolean; text: string }[] = properties.map((p) => ({
      name: p.name,
      type: Wire.typeOf(p.type) === "string" ? (Wire.asString(p.type) ?? "any") : "any",
      required: p.required,
      hasEnum: p.enum != null,
      text: values.reduce<{ index: Int; seen: boolean; text: string }>((acc, t) => ({
        index: (acc.index + 1) as Int,
        seen: acc.seen || t.prop === p.name,
        text: t.prop !== p.name ? acc.text : acc.text + (acc.seen ? " | " : "") +
          (Wire.typeOf(t.value) === "string" ? (Wire.asString(t.value) ?? "") : Wire.typeOf(t.value) === "null" ? "" : (texts[acc.index] ?? "")),
      }), { index: 0 as Int, seen: false, text: "" }).text,
    }));
    return joined.map((f) => {
      const enumeration = f.hasEnum ? f.text : null;
      return { name: f.name, type: f.type, required: f.required, ...(enumeration != null ? { enum: enumeration } : {}) };
    });
  }
}
