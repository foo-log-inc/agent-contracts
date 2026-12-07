import { posix, relative, resolve, sep } from "node:path";
import { directorySource, parseYaml, type SpecSource } from "ssot-contracts";
import { parse } from "yaml";
import { CONTRACTS } from "../generated/embedded-assets/index.js";

/**
 * The sources of ssot-contracts that hold the embedded Contracts (contracts/) and one document: the bindings of
 * contracts/ssot.config.yaml for the kind of the document name the document as their file. This is the one place
 * that builds a source; everything that asks ssot-contracts about a document goes through src/ssot/index.ts.
 *
 * The root of a source is the root of the file system, so that a file that a document names is read wherever it is
 * (an absolute path, a path outside the working directory). A document is either a file of the disk, read and
 * composed as the `compose` of its bindings declares (fileSource: its `$ref`s, its parents, its `$clone`s, the
 * inheritance of its tools, the vars), or a value, the content of a file of the working directory (a mount of one
 * file) that is checked as it is given, with the `default` of the Schemas applied (documentSource): a document is
 * composed once, when it is read from its file. A file that the document names (the cli_contract and
 * component_contract of a tool, `format: pointer` Relations) is read relative to the directory of the document: the
 * directory of the file, or the working directory for a value.
 */

/** The documents the Contracts describe: a DSL (and the entities of its sections), the configuration, a binding. */
export type DocumentKind = "dsl" | "config" | "binding";

type Compose = Record<string, unknown>;

interface Binding {
  files?: string[];
  contract: string;
  select?: string;
  compose?: Compose;
  [member: string]: unknown;
}

interface SsotConfig {
  contracts: string[];
  instances: Binding[];
}

const CONFIG = parse(CONTRACTS["contracts/ssot.config.yaml"]) as SsotConfig;

/** The Contract of the document as a whole, by kind. */
export const DOCUMENT_CONTRACT: Readonly<Record<DocumentKind, string>> = {
  dsl: "agent.dsl",
  config: "agent.config",
  binding: "agent.binding",
};

/** The name of the file of the working directory whose content is the document (the file on the disk, if any, is not read). */
const DOCUMENT_FILE = ".agent-contracts-document.yaml";

/** Where the embedded Contracts are mounted (a directory of the root that only the mount is read from). */
const CONTRACTS_MOUNT = ".agent-contracts-embedded/contracts";

/**
 * The Contract files as documents, parsed once: the Contracts are embedded constants, and a source reads a value
 * that is not text as one document without parsing it again (the parse of the Contracts dominates the cost of a
 * check). A file that is not YAML (the source that a Behavior takes with `sourceRef`) stays text.
 */
const CONTRACT_DOCUMENTS: Readonly<Record<string, unknown>> = Object.fromEntries(
  Object.entries(CONTRACTS)
    .filter(([path]) => path !== "contracts/ssot.config.yaml")
    .map(([path, text]) => [path, path.endsWith(".yaml") ? parseYaml(text, path)[0] : text]),
);

interface DeclaredContract {
  id?: unknown;
  extends?: unknown;
  inverseRelations?: unknown;
  "x-diagnostics"?: Record<string, unknown>;
}

const DECLARED_CONTRACTS: ReadonlyMap<string, DeclaredContract> = new Map(
  Object.values(CONTRACT_DOCUMENTS).flatMap((doc) =>
    typeof doc === "object" && doc !== null && typeof (doc as DeclaredContract).id === "string"
      ? [[(doc as DeclaredContract).id as string, doc as DeclaredContract] as const]
      : [],
  ),
);

/**
 * The `x-diagnostics` of the Contract with this id (`<id>` or `<id>@<version>`): how the violations of the Contract
 * become diagnostics (src/ssot/diagnostics.ts). A Contract that extends another one has the declarations of its
 * ancestors, which it may replace by name (`relations`, `behaviors`) or as a whole (`identity`).
 */
export function diagnosticsDeclarationOf(contract: string): Record<string, unknown> {
  const declared = DECLARED_CONTRACTS.get(contract.split("@")[0]);
  if (declared === undefined) return {};
  const parentId = typeof declared.extends === "string" ? declared.extends : undefined;
  const inherited = parentId === undefined ? {} : diagnosticsDeclarationOf(parentId);
  const own = declared["x-diagnostics"] ?? {};
  const merged: Record<string, unknown> = { ...inherited, ...own };
  for (const key of ["relations", "behaviors"]) {
    if (inherited[key] !== undefined || own[key] !== undefined) {
      merged[key] = { ...(inherited[key] as object | undefined), ...(own[key] as object | undefined) };
    }
  }
  return merged;
}

/** Whether `name` is an inverse Relation of the Contract with this id (`<id>` or `<id>@<version>`) or of an ancestor. */
export function isInverseRelationOf(contract: string, name: string): boolean {
  const declared = DECLARED_CONTRACTS.get(contract.split("@")[0]);
  if (declared === undefined) return false;
  const inverse = declared.inverseRelations;
  if (typeof inverse === "object" && inverse !== null && Object.hasOwn(inverse, name)) return true;
  return typeof declared.extends === "string" && isInverseRelationOf(declared.extends, name);
}

function contractOf(binding: Binding): string {
  return binding.contract.split("@")[0];
}

function belongsTo(kind: DocumentKind, binding: Binding): boolean {
  const contract = contractOf(binding);
  return kind === "dsl"
    ? contract !== DOCUMENT_CONTRACT.config && contract !== DOCUMENT_CONTRACT.binding
    : contract === DOCUMENT_CONTRACT[kind];
}

/** The select patterns of the bindings of a kind (JSON Pointer patterns of the elements that are Instances of their own). */
export function selectsOf(kind: DocumentKind): string[] {
  return CONFIG.instances.filter((b) => belongsTo(kind, b) && b.select !== undefined).map((b) => b.select!);
}

/** The embedded Contract files below their directory (contracts/), as the mount holds them. */
const CONTRACT_MOUNT_FILES: Readonly<Record<string, unknown>> = Object.fromEntries(
  Object.entries(CONTRACT_DOCUMENTS).map(([path, value]) => [path.slice("contracts/".length), value]),
);

/** The root of every source: the root of the file system. */
const ROOT = resolve("/");

/** The path of `path` (absolute, or relative to the working directory) relative to the root of a source. */
function fromRoot(path: string): string {
  return relative(ROOT, resolve(path)).split(sep).join("/");
}

/** The absolute path of `file`, a path relative to the root of a source. */
export function absolutePath(file: string): string {
  return resolve(ROOT, file);
}

/**
 * A source with the embedded Contracts and the file `file` (relative to the root), bound by the bindings `bound`
 * with the `compose` that `composeOf` makes of the declared one. With `document`, the file is a mount of its value.
 */
function sourceOf(bound: (b: Binding) => boolean, file: string, composeOf: (declared: Compose) => Compose, document?: { value: unknown }): SpecSource {
  const instances = CONFIG.instances
    .filter(bound)
    .map(({ files: _files, compose, ...b }) => ({ ...b, paths: [file], compose: composeOf(compose ?? {}) }));
  return directorySource(ROOT, {
    config: { contracts: [CONTRACTS_MOUNT], instances } as never,
    mounts: {
      [CONTRACTS_MOUNT]: { files: CONTRACT_MOUNT_FILES },
      ...(document === undefined ? {} : { [file]: { file: JSON.parse(JSON.stringify(document.value ?? null)) as unknown } }),
    },
  });
}

/**
 * A source with the embedded Contracts and `document` (at the working directory), bound by the Instances of `kind`.
 * The document is checked as it is given (the composition that the bindings declare is that of a file, fileSource),
 * with the `default` of the Schemas applied.
 */
export function documentSource(kind: DocumentKind, document: unknown): SpecSource {
  const at = fromRoot(process.cwd());
  const file = at === "" ? DOCUMENT_FILE : posix.join(at, DOCUMENT_FILE);
  return sourceOf((b) => belongsTo(kind, b), file, () => ({ defaults: true }), { value: document });
}

/**
 * A source with the embedded Contracts and the file `path` (absolute, or relative to the working directory) of the
 * disk, bound as the document of `kind` as a whole (the binding that composes the file; the elements are bound when
 * the composed value is checked, documentSource) and composed as its `compose` declares, with `vars` (for the
 * `${vars.NAME}` of its strings) when they are given. The `default` of the Schemas is not applied: the value is the
 * document as it is composed. `file` is the path of the file relative to the root of the source.
 */
export function fileSource(kind: DocumentKind, path: string, vars?: Readonly<Record<string, string>>): { source: SpecSource; file: string } {
  const file = fromRoot(path);
  const composeOf = (declared: Compose): Compose => ({ ...declared, ...(vars === undefined ? {} : { vars }) });
  return { source: sourceOf((b) => contractOf(b) === DOCUMENT_CONTRACT[kind], file, composeOf), file };
}
