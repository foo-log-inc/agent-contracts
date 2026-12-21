import type { ValidateReport } from "ssot-contracts";
import { contracts } from "../generated/behaviors/layout.js";
import type { RelationInstance } from "../generated/behaviors/relations.js";
import { io, type documentSource } from "./source.js";
import { loadSchemaLeaves } from "./schema-leaves.js";
import { pointerTokens } from "./pointer.js";

type Violation = ValidateReport["violations"][number];

function position(instance: RelationInstance, path: string, inDocument = false) {
  if (inDocument) return path;
  const added = instance.addedMembers.length && instance.addedMembers.includes(pointerTokens(path)[0]);
  return instance.pointer + (added ? "" : path);
}

// 構造、ID、合成、参照、不変条件の順に返す。参照の照合結果は検査全体で共有する。
export async function check({ doc, instances }: ReturnType<typeof documentSource>) {
  const violations: Violation[] = [];
  const relations: Violation[] = [];
  const invariants: Violation[] = [];
  const { validators } = await import("../generated/behaviors/index.js");
  const { prepareOperations, relationResolve } = await import("../generated/behaviors/relations.js");
  const run = instances.length > 1 ? prepareOperations(instances, io) : undefined;
  const ids = run?.identityViolations() ?? [];
  const identities = new Map<string, Violation[]>();
  for (const id of ids) {
    const k = id.contract + "#" + id.instance;
    const entries = identities.get(k) ?? [];
    entries.push(id);
    identities.set(k, entries);
  }
  if (instances.some(i => contracts[i.contract.id].schema)) await loadSchemaLeaves();
  if (run) for (let i = instances.length - 1; i >= 0; --i) {
    const instance = instances[i];
    const names = contracts[instance.contract.id].settle;
    if (names.length) await run.settle(i, names);
  }
  const results = run?.results() ?? relationResolve(instances, io);
  for (const [i, instance] of instances.entries()) {
    const contract = contracts[instance.contract.id].key as keyof typeof validators;
    const { location: file, pointer } = instance;
    const name = instance.templateId || (pointer ? file + "#" + pointer : file);
    const base = { contract, instance: name, file };
    const result = results[i];
    const found = validators[contract](instance.value, result.arguments);
    let invalid = false;
    for (const v of found) {
      if (v.kind === "schema" && v.severity === "error") invalid = true;
      const path = v.path === undefined && !pointer ? undefined : position(instance, v.path ?? "");
      (v.kind === "schema" ? violations : invariants).push({ ...base, ...v, path });
    }
    const key = contract + "#" + name;
    const matching = identities.get(key);
    if (matching) {
      for (const v of matching) if (v.path === pointer || v.path?.startsWith(pointer + "/")) violations.push(v);
    }
    if (!invalid) for (const p of result.problems) {
      const { inDocument, path, ...fields } = p;
      relations.push({ ...base, kind: "relation", ...fields, severity: p.severity as Violation["severity"], path: path === undefined ? undefined : position(instance, path, inDocument) });
    }
  }
  for (const f of doc.findings) {
    let holder = instances[0];
    for (const i of instances) if (i.pointer.length > holder.pointer.length && (f.pointer === i.pointer || f.pointer.startsWith(i.pointer + "/"))) holder = i;
    violations.push({ contract: contracts[holder.contract.id].key, instance: holder.templateId ?? holder.location,
      file: holder.location, kind: "composition", code: f.code, severity: f.severity as Violation["severity"], path: f.pointer, origin: f.origin, reason: f.message });
  }
  return { violations: violations.concat(relations, invariants), prepared: run && { instances, run } };
}
