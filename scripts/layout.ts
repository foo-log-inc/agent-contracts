import type { CompiledBehavior, Config, ContractResolutions } from "ssot-contracts";
import type { Layout } from "../src/ssot/order.js";

interface Shape {
  type?: string;
  properties?: Record<string, Shape>;
  items?: Shape;
  additionalProperties?: Shape;
  required?: string[];
  const?: unknown;
  allOf?: (Shape & { if?: Shape; then?: Shape })[];
  oneOf?: Shape[];
  anyOf?: Shape[];
}
type Diagnostics = { relations?: Record<string, unknown>; behaviors?: Record<string, unknown> };
interface Declaration { id: string; extends?: string; "x-diagnostics"?: Diagnostics }

// 実行時の順序付けに必要なキーと分岐だけを残す。
function order(s: Shape): Layout["order"] {
  const result: Layout["order"] = {};
  if (s.properties) result.keys = Object.entries(s.properties).map(([key, sub]) => [key, order(sub)]);
  if (s.items) result.items = order(s.items);
  if (typeof s.additionalProperties === "object") result.rest = order(s.additionalProperties);
  const branches: NonNullable<Layout["order"]["branches"]> = [];
  for (const member of s.allOf ?? []) {
    if (member.if) {
      if (member.then) branches.push([[condition(member.if), order(member.then)]]);
    } else branches.push([[{}, order(member)]]);
  }
  for (const union of [s.oneOf, s.anyOf]) if (union) branches.push(union.map(v => [condition(v), order(v)]));
  if (branches.length) result.branches = branches;
  return result;
}
function condition(s: Shape): { skip?: boolean; required?: string[]; equals: [string, unknown][] } {
  return { skip: typeof s.type === "string" && s.type !== "object" || undefined, required: s.required,
    equals: Object.entries(s.properties ?? {}).flatMap(([name, v]) => v && typeof v === "object" && "const" in v ? [[name, v.const]] : []) };
}

export function layout(config: Config, outputs: Map<string, string>) {
  const docs = outputs.get("documents.js")!;
  const record = (name: string) => {
    const line = docs.split("\n").find(l => l.startsWith("export const " + name + " = JSON.parse("))!;
    return JSON.parse(JSON.parse(line.slice(line.indexOf("JSON.parse(") + 11, -2)));
  };
  const declared = new Map(Object.values<Declaration>(record("documents")).map(c => [c.id, c]));
  const resolved: ContractResolutions = record("resolutions");
  function diagnostics(id: string): Diagnostics {
    const doc = declared.get(id)!;
    const base = doc.extends ? diagnostics(doc.extends.split("@")[0]) : {};
    const own = doc["x-diagnostics"] ?? {};
    return { ...base, ...own, relations: { ...base.relations, ...own.relations }, behaviors: { ...base.behaviors, ...own.behaviors } };
  }
  const groups: Record<string, number[]> = {};
  const contracts: Record<string, Layout> = {};
  config.instances.forEach(({files, contract}, i) => {
    const id = contract.split("@")[0];
    const file = files![0];
    const group = file.startsWith("vars/") ? "vars:" + id
      : file.startsWith("file/") ? "file:" + id
      : file === "agent-contracts.yaml" ? "foo.log.contracts.agent.dsl" : id;
    (groups[group] ??= []).push(i);
    if (contracts[id]) return;
    const res = resolved[contract];
    const text = outputs.get(contract + ".js")!;
    const methods: CompiledBehavior["methods"] = JSON.parse(text.match(/^export const methods = (.*);$/m)?.[1] ?? "[]");
    const pending = new Set(methods.filter(m => m.kind === "invariant" && m.effective).flatMap(m => m.relations));
    contracts[id] = { key: contract, order: order(res.schema as Shape), diagnostics: diagnostics(id),
      inverse: Object.keys(res.inverseRelations ?? {}),
      settle: [...pending].filter((k) => (res.relations[k] ?? res.inverseRelations[k])?.with),
      schema: text.includes('from "ssot-contracts/schema-leaves"') };
  });
  return "export const groups: Record<string, number[]> = " + JSON.stringify(groups) + ";\n" +
    'export const contracts: Record<string, import("../../ssot/order.js").Layout> = JSON.parse(' + JSON.stringify(JSON.stringify(contracts)) + ");\n";
}
