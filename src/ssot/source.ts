import { chmodSync, globSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import type { Config, ErrorEntry, SpecSource } from "ssot-contracts";
import { parseYaml } from "../generated/yaml.js";
import { bindingTable, composeDocuments, type ComposedDocument, type OverlayValues } from "../generated/behaviors/bindings.js";
import type { RelationInstance } from "../generated/behaviors/relations.js";
import { contracts, groups } from "../generated/behaviors/layout.js";
import { orderByContract, type Layout } from "./order.js";

export type DocumentKind = "dsl" | "config" | "binding";
export type GenerateBinding = NonNullable<Config["generate"]>[number];
export const TEMPLATE_RENDERER = ".agent-contracts-embedded/renderers/template.yaml";
export const inlineTemplateFile = (n: number) => `.agent-contracts-embedded/templates/${n}.hbs`;
export const absolutePath = (file: string) => resolve("/", file);
export const rootPath = (file: string) => relative("/", resolve(file));

export class ResolveError extends Error {
  constructor(readonly errors: ErrorEntry[]) {
    super(errors.map(e => e.code + ": " + e.message).join("\n"));
    this.name = "ResolveError";
  }
}

function kindOf(stat: { isFile(): boolean; isDirectory(): boolean }) {
  return stat.isFile() ? "file" : stat.isDirectory() ? "directory" : "other";
}

export const io: SpecSource = {
  readText: path => readFileSync(absolutePath(path), "utf8"),
  readDocuments(path) {
    try { return parseYaml(io.readText(path), path); }
    catch (error) {
      if (error instanceof Error && "errors" in error) throw new ResolveError(error.errors as ErrorEntry[]);
      if (["ENOENT", "ENOTDIR", "EISDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) {
        throw new ResolveError([{ code: "instance-file-missing", message: `the path '${rootPath(path)}' is not a file`, path: "ssot.config.yaml#/instances/0/paths" }]);
      }
      throw new ResolveError([{ code: "file-unreadable", message: (error as Error).message, path }]);
    }
  },
  readBytes(path) {
    try { return readFileSync(absolutePath(path)); }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
  },
  stat: path => kindOf(statSync(absolutePath(path))),
  list: path => readdirSync(absolutePath(path), { withFileTypes: true }).map(d => ({ name: d.name, kind: kindOf(d) })),
  glob: pattern => globSync(pattern, { cwd: "/" }).map(absolutePath),
  resolve: (from, path) => resolve("/", from, path),
  realPath(path) {
    try { return realpathSync(absolutePath(path)); }
    catch { return absolutePath(path); }
  },
  writeText(path, text) {
    const file = absolutePath(path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text, "utf8");
  },
  remove: path => unlinkSync(absolutePath(path)),
  fileMode: path => statSync(absolutePath(path)).mode & 0o777,
  setFileMode: (path, mode) => chmodSync(absolutePath(path), mode),
};

const rows = bindingTable();
export function selectsOf(kind: DocumentKind) {
  return groups["agent." + kind].flatMap(i => rows[i].select ?? []);
}
export const diagnosticsDeclarationOf = (key: string) => contracts[key.split("@")[0]].diagnostics;
export const isInverseRelationOf = (key: string, name: string) => contracts[key.split("@")[0]].inverse.includes(name);

export function compose(group: string, file: string, input: unknown[], vars?: Record<string, string>, overlay?: OverlayValues[]) {
  const composed = composeDocuments(groups[group], file, input, io, vars, overlay);
  if ("errors" in composed) throw new ResolveError(composed.errors);
  if (composed.documents.length !== 1) throw new Error(`Expected one YAML document in ${absolutePath(file)}, found ${composed.documents.length}`);
  return composed.documents[0];
}

function split(group: string, file: string, doc: ComposedDocument, global = false) {
  const instances: RelationInstance[] = [];
  const errors: ErrorEntry[] = [];
  for (const index of groups[group]) {
    const result = rows[index].split(doc.value, file, doc.location);
    if ("errors" in result) errors.push(...result.errors);
    else for (const part of result.instances) instances.push({ ...part, scope: global ? "global" : part.scope,
      document: doc.value, file, location: doc.location, origins: doc.origins });
  }
  if (errors.length) throw new ResolveError(errors);
  return instances;
}

export function documentSource(kind: DocumentKind, document: unknown, file = resolve(".agent-contracts-document.yaml"), global = false) {
  const group = "agent." + kind;
  const doc = compose(group, file, [document]);
  const instances = split(group, file, doc, global);
  return { doc, instances };
}

export function ordered({ doc, instances }: ReturnType<typeof documentSource>, positions?: Map<string, unknown>) {
  const orders = new Map<string, Layout["order"]>();
  for (const i of instances) if (!orders.has(i.pointer)) orders.set(i.pointer, contracts[i.contract.id].order);
  return orderByContract(doc.value, orders, positions);
}

// 描画で見える列挙順を確定してから検査と operation に同じ Instance を渡す。
// binding が追加した仮想メンバーは元の文書には含めない。
export function orderedSource(source: ReturnType<typeof documentSource>) {
  const positions = new Map<string, unknown>();
  const document = ordered(source, positions);
  const instances = source.instances.map(instance => {
    const at = positions.get(instance.pointer);
    if (at === undefined) return { ...instance, document };
    const value = instance.addedMembers.length ? { ...(at as object) } : at;
    for (const key of instance.addedMembers) {
      (value as Record<string, unknown>)[key] = (instance.value as Record<string, unknown>)[key];
    }
    return { ...instance, document, value };
  });
  return { doc: { ...source.doc, value: document as Record<string, unknown> }, instances };
}

export interface ReadDocument {
  path: string;
  value: unknown;
}

/**
 * The documents of a run with the bindings of a configuration: the configuration file (`config`) and the team of a
 * configuration with several teams (`team`), and the DSL and the binding files that it names, as they were read.
 */
export interface ConfigurationDocuments {
  config: string;
  team?: string;
  dsl: ReadDocument;
  bindings: readonly ReadDocument[];
}


export function teamInstanceOf(run: { config: string; team?: string }): string {
  return run.team ?? resolve(run.config);
}

export async function operations(dsl: unknown, config?: ConfigurationDocuments, navigation?: unknown) {
  const instances: RelationInstance[] = [];
  function add(group: string, path: string, input: unknown[]) {
    const file = resolve(path);
    instances.push(...split(group, file, compose(group, file, input)));
  }
  if (config) add("agent.team", config.config, io.readDocuments(resolve(config.config)));
  instances.push(...documentSource("dsl", dsl, config && resolve(config.dsl.path), !!config).instances);
  for (const b of config?.bindings ?? []) add("agent.binding-guardrails", b.path, [b.value]);
  if (navigation !== undefined) add("agent.navigation-index", "/.agent-contracts-embedded/navigation-index.json", [navigation]);
  const { prepareOperations } = await import("../generated/behaviors/relations.js");
  return { instances, run: prepareOperations(instances, io) };
}
