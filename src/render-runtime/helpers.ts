import Handlebars from "handlebars";
import type { Helper } from "ssot-contracts/render";
import type { Dsl } from "../schema/index.js";
import { resolveAllOf } from "../schema/index.js";
import { buildWorkflowContext } from "../renderer/context.js";
import { generateSequenceDiagram } from "../renderer/sequence-diagram.js";
import { generateOverviewFlowchart } from "../renderer/overview-flowchart.js";
import { toYamlString, toJsonString, toYamlFrontmatter } from "../renderer/serialization.js";
import { resolveHandoffPayload, buildHandoffEnvelope } from "../renderer/handoff-payload.js";

/**
 * The helpers a template can call (the Render Runtime registers these and no others).
 * None of them depends on the time, random numbers or the environment.
 */
export const templateHelpers: Record<string, Helper> = {};

function registerHelper(name: string, helper: Helper): void {
  templateHelpers[name] = helper;
}

registerHelper("eq", (a: unknown, b: unknown) => a === b);

registerHelper("notEmpty", (obj: unknown) => {
  if (!obj || typeof obj !== "object") return false;
  return Object.keys(obj as Record<string, unknown>).length > 0;
});

registerHelper("inc", (val: number) => val + 1);

interface PayloadFieldInfo {
  name: string;
  type: string;
  required: boolean;
  enum?: string;
}

registerHelper(
  "lookupPayloadFields",
  (schema: Record<string, unknown>): PayloadFieldInfo[] => {
    const effective = resolveAllOf(schema ?? {});
    const props = effective["properties"] as
      | Record<string, Record<string, unknown>>
      | undefined;
    if (!props) return [];
    const requiredSet = new Set(
      (effective["required"] as string[] | undefined) ?? [],
    );
    return Object.entries(props).map(([name, sub]) => {
      const enumVals = sub["enum"] as string[] | undefined;
      return {
        name,
        type: (sub["type"] as string) ?? "any",
        required: requiredSet.has(name),
        enum: enumVals ? enumVals.join(" | ") : undefined,
      };
    });
  },
);

registerHelper("yamlBlock", (obj: unknown): string => {
  return toYamlString(obj);
});

registerHelper("jsonBlock", (obj: unknown): string => {
  return toJsonString(obj);
});

registerHelper("yamlFrontmatter", (obj: unknown): string => {
  return toYamlFrontmatter(obj);
});

registerHelper(
  "handoffPayload",
  (handoffType: Record<string, unknown> | null | undefined) => {
    return resolveHandoffPayload(handoffType ?? undefined);
  },
);

registerHelper(
  "handoffEnvelope",
  (
    handoffType: Record<string, unknown> | null | undefined,
    options?: { hash?: { id?: string } },
  ) => {
    const idOverride =
      typeof options?.hash?.id === "string" ? options.hash.id : undefined;
    return buildHandoffEnvelope(handoffType ?? undefined, idOverride);
  },
);

registerHelper(
  "join",
  (arr: unknown, separator: unknown): string => {
    if (!Array.isArray(arr)) return "";
    const sep = typeof separator === "string" ? separator : ", ";
    return arr.join(sep);
  },
);

registerHelper("contains", (arr: unknown, value: unknown): boolean => {
  if (!Array.isArray(arr)) return false;
  return arr.includes(value);
});

registerHelper(
  "groupBy",
  (arr: unknown, key: string): Record<string, unknown[]> => {
    if (!Array.isArray(arr)) return {};
    const result: Record<string, unknown[]> = {};
    for (const item of arr) {
      const k = String(
        (item as Record<string, unknown>)?.[key] ?? "undefined",
      );
      (result[k] ??= []).push(item);
    }
    return result;
  },
);

registerHelper(
  "keys",
  (obj: unknown): string[] => {
    if (!obj || typeof obj !== "object") return [];
    return Object.keys(obj as Record<string, unknown>);
  },
);

registerHelper(
  "values",
  (obj: unknown): unknown[] => {
    if (!obj || typeof obj !== "object") return [];
    return Object.values(obj as Record<string, unknown>);
  },
);

registerHelper(
  "filterByField",
  (arr: unknown, field: string, value: unknown): unknown[] => {
    if (!Array.isArray(arr)) return [];
    return arr.filter(
      (item) => (item as Record<string, unknown>)?.[field] === value,
    );
  },
);

registerHelper("not", (value: unknown): boolean => !value);

registerHelper("or", (...args: unknown[]): boolean => {
  const _options = args.pop();
  return args.some((a) => !!a);
});

registerHelper("coalesce", (...args: unknown[]): unknown => {
  const _options = args.pop();
  return args.find((a) => a != null && a !== false && a !== "");
});

registerHelper("and", (...args: unknown[]): boolean => {
  const _options = args.pop();
  return args.every((a) => !!a);
});

registerHelper("gt", (a: number, b: number): boolean => a > b);

registerHelper("gte", (a: number, b: number): boolean => a >= b);

registerHelper("lt", (a: number, b: number): boolean => a < b);

registerHelper("size", (obj: unknown): number => {
  if (Array.isArray(obj)) return obj.length;
  if (obj && typeof obj === "object") return Object.keys(obj as Record<string, unknown>).length;
  return 0;
});

registerHelper(
  "sequenceDiagram",
  function (this: Record<string, unknown>, ...args: unknown[]): string {
    const opts = args[args.length - 1] as { hash?: Record<string, unknown> };
    const positionalArgs = args.slice(0, -1);

    if (typeof positionalArgs[0] === "string" && positionalArgs[1]) {
      const workflowId = positionalArgs[0] as string;
      const dsl = positionalArgs[1] as Dsl;
      if (!dsl.workflow[workflowId]) return "";
      const ctx = buildWorkflowContext(dsl, workflowId);
      return generateSequenceDiagram(
        ctx.workflow as Parameters<typeof generateSequenceDiagram>[0],
        ctx.relatedTasks as Parameters<typeof generateSequenceDiagram>[1],
        dsl,
      );
    }

    const workflow = this["workflow"] as Parameters<typeof generateSequenceDiagram>[0];
    const relatedTasks = this["relatedTasks"] as Parameters<typeof generateSequenceDiagram>[1];
    const dsl = (opts?.hash?.["dsl"] ?? this["dsl"]) as Parameters<typeof generateSequenceDiagram>[2];
    if (!workflow || !dsl) return "";
    return generateSequenceDiagram(workflow, relatedTasks ?? [], dsl);
  },
);

registerHelper(
  "overviewFlowchart",
  function (this: Record<string, unknown>, ...args: unknown[]): string {
    const positionalArgs = args.slice(0, -1);

    if (positionalArgs[0] && typeof positionalArgs[0] === "object") {
      return generateOverviewFlowchart(positionalArgs[0] as Dsl);
    }

    const dsl = this["dsl"] as Dsl | undefined;
    if (!dsl) return "";
    return generateOverviewFlowchart(dsl);
  },
);

registerHelper(
  "guardrailCoverageMatrix",
  function (this: Record<string, unknown>): string {
    const enforcement = this["guardrailEnforcement"] as Array<Record<string, unknown>> | undefined;
    if (!enforcement || enforcement.length === 0) return "";

    const header = "| Guardrail | Severity | Action | Agents | Tasks | Workflows | Tools | Artifacts | Trigger | Override | Escalation |";
    const divider = "|-----------|----------|--------|--------|-------|-----------|-------|-----------|---------|----------|------------|";
    const rows = enforcement.map((e) => {
      const agents = (e["scoped_agents"] as string[])?.join(", ") || "—";
      const tasks = (e["scoped_tasks"] as string[])?.join(", ") || "—";
      const workflows = (e["scoped_workflows"] as string[])?.join(", ") || "—";
      const tools = (e["scoped_tools"] as string[])?.join(", ") || "—";
      const artifacts = (e["scoped_artifacts"] as string[])?.join(", ") || "—";
      const trigger = (e["trigger"] as string) || "—";
      const override = e["allow_override"] ? "yes" : "no";
      const esc = e["escalation"] as Record<string, string> | null;
      const escalation = esc ? esc["target"] : "—";
      return `| ${e["guardrail_id"]} | ${e["severity"]} | ${e["action"]} | ${agents} | ${tasks} | ${workflows} | ${tools} | ${artifacts} | ${trigger} | ${override} | ${escalation} |`;
    });

    return [header, divider, ...rows].join("\n");
  },
);

registerHelper(
  "taskGuardrailMatrix",
  function (this: Record<string, unknown>): string {
    const dsl = this["dsl"] as Dsl | undefined;
    const enforcement = this["guardrailEnforcement"] as Array<Record<string, unknown>> | undefined;
    if (!dsl || !enforcement || enforcement.length === 0) return "";

    const taskIds = Object.keys(dsl.tasks);
    if (taskIds.length === 0) return "";

    const guardrailIds = enforcement.map((e) => e["guardrail_id"] as string);
    const header = `| Task | ${guardrailIds.join(" | ")} |`;
    const divider = `|------|${guardrailIds.map(() => "------").join("|")}|`;

    const rows = taskIds.map((taskId) => {
      const cells = enforcement.map((e) => {
        const scopedTasks = e["scoped_tasks"] as string[];
        if (scopedTasks.length > 0 && !scopedTasks.includes(taskId)) return "n/a";
        return e["action"] as string;
      });
      return `| ${taskId} | ${cells.join(" | ")} |`;
    });

    return [header, divider, ...rows].join("\n");
  },
);

registerHelper("defaultTo", (value: unknown, fallback: unknown): unknown => value ?? fallback);

registerHelper("json", (value: unknown) => {
  return new Handlebars.SafeString(JSON.stringify(value, null, 2));
});

// Expands the placeholders of a reporting command: {{expand pattern key=value}}
registerHelper(
  "expand",
  (pattern: string, options: Handlebars.HelperOptions) => {
    if (typeof pattern !== "string") return "";
    const hash = options.hash as Record<string, string>;
    let result = pattern;
    for (const [key, val] of Object.entries(hash)) {
      result = result.replace(new RegExp(`\\{\\{${key}\\}\\}`, "g"), String(val));
    }
    return new Handlebars.SafeString(result);
  },
);
