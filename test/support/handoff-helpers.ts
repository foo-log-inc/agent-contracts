import { templateRenderer } from "../../src/render-runtime/index.js";

/** The renderer of the templates without a DSL: the helpers of the handoffs take the values that a template gives them. */
const renderTemplate = await templateRenderer();

/**
 * The helpers handoffPayload, handoffEnvelope and lookupPayloadFields of the templates (renderers/template.yaml: the operations of
 * foo.log.contracts.agent.handoff-message and foo.log.contracts.agent.payload-schema), rendered through the Render Runtime of agent-contracts and read back as JSON.
 */
export function handoffPayload(handoffType: Record<string, unknown>): unknown {
  return JSON.parse(renderTemplate("{{{json (handoffPayload h)}}}", { h: handoffType }));
}

export function handoffEnvelope(handoffType: Record<string, unknown>, id?: string): Record<string, unknown> {
  const template = id === undefined ? "{{{json (handoffEnvelope h)}}}" : "{{{json (handoffEnvelope h id=id)}}}";
  return JSON.parse(renderTemplate(template, { h: handoffType, id })) as Record<string, unknown>;
}

export function lookupPayloadFields(schema: Record<string, unknown>): Record<string, unknown>[] {
  return JSON.parse(renderTemplate("{{{json (lookupPayloadFields schema)}}}", { schema })) as Record<string, unknown>[];
}
