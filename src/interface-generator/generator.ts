import { parse as parseYaml, stringify } from "yaml";
import { renderText, RENDERERS } from "../render-runtime/index.js";
import { escapePointerToken } from "../ssot/pointer.js";
import type { Dsl } from "../types.js";

export interface GenerateInterfaceOptions {
  dsl: Dsl;
  output?: string;
  dryRun: boolean;
  format: "yaml" | "json";
}

export interface GenerateInterfaceResult {
  outputPath: string;
  content: string;
}

function buildInterfaceDocument(dsl: Dsl, generatedAt: string): Record<string, unknown> {
  const ti = dsl.team_interface!;
  const doc: Record<string, unknown> = {
    team_id: dsl.system.id,
    team_name: dsl.system.name,
    version: ti.version,
    generated_at: generatedAt,
  };

  if (ti.description !== undefined) {
    doc.description = ti.description;
  }

  if (ti.accepts?.workflows && Object.keys(ti.accepts.workflows).length > 0) {
    doc.accepts = { workflows: { ...ti.accepts.workflows } };
  }

  const handoffKeys = new Set<string>();
  if (ti.accepts?.workflows) {
    for (const spec of Object.values(ti.accepts.workflows)) {
      handoffKeys.add(spec.input_handoff);
      handoffKeys.add(spec.output_handoff);
    }
  }

  const handoff_types: Record<string, unknown> = {};
  for (const k of [...handoffKeys].sort()) {
    const ht = dsl.handoff_types[k];
    if (ht) {
      const entry: Record<string, unknown> = {
        version: ht.version,
        schema: ht.schema,
      };
      if (ht.description !== undefined) {
        entry.description = ht.description;
      }
      handoff_types[k] = entry;
    }
  }
  if (Object.keys(handoff_types).length > 0) {
    doc.handoff_types = handoff_types;
  }

  const artifactsOut: Record<string, unknown> = {};
  if (ti.exposes?.artifacts) {
    for (const key of [...ti.exposes.artifacts].sort()) {
      const art = dsl.artifacts[key];
      if (art) {
        const entry: Record<string, unknown> = {
          type: art.type,
          states: art.states,
        };
        if (art.description !== undefined) {
          entry.description = art.description;
        }
        artifactsOut[key] = entry;
      }
    }
  }
  // A rule that the team exposes: its index only (its name as the summary, and where its definition is, a JSON Pointer
  // into the composed DSL of the team of team_id), not its text.
  const rulesOut: Record<string, unknown> = {};
  for (const key of [...(ti.exposes?.rules ?? [])].sort()) {
    const rule = dsl.rules?.[key];
    if (rule) {
      rulesOut[key] = { summary: rule.name, pointer: `/rules/${escapePointerToken(key)}` };
    }
  }
  const exposes: Record<string, unknown> = {};
  if (Object.keys(artifactsOut).length > 0) {
    exposes.artifacts = artifactsOut;
  }
  if (Object.keys(rulesOut).length > 0) {
    exposes.rules = rulesOut;
  }
  if (Object.keys(exposes).length > 0) {
    doc.exposes = exposes;
  }

  if (ti.constraints !== undefined && ti.constraints.length > 0) {
    doc.constraints = ti.constraints;
  }

  return doc;
}

/** The file name used when no output path is given; its extension follows the format of the content. */
export function defaultInterfaceOutput(format: "yaml" | "json"): string {
  return `team-interface.${format}`;
}

export function generateInterface(options: GenerateInterfaceOptions): GenerateInterfaceResult {
  if (!options.dsl.team_interface) {
    throw new Error("DSL has no team_interface section");
  }

  const doc = buildInterfaceDocument(options.dsl, new Date().toISOString());
  const content = renderText(options.format === "json" ? RENDERERS.jsonDocument : RENDERERS.teamInterfaceYaml, doc);

  const outputPath = options.output ?? defaultInterfaceOutput(options.format);

  return { outputPath, content };
}

/**
 * Whether the content of a team interface file (`existing`) differs from the YAML the DSL generates now. The time
 * of the generation (`generated_at`) is not compared, nor the order of the members of a YAML mapping; a content that
 * is not a YAML mapping is compared as its text without the surrounding white space.
 */
export function interfaceDiffers(dsl: Dsl, existing: string): boolean {
  const normalize = (raw: string): string => {
    try {
      const parsed = parseYaml(raw) as Record<string, unknown>;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const { generated_at: _t, ...rest } = parsed;
        return `${stringify(rest, { sortMapEntries: true })}\n`;
      }
    } catch { /* fall through */ }
    return raw.trim();
  };
  return normalize(existing) !== normalize(generateInterface({ dsl, dryRun: true, format: "yaml" }).content);
}
