import { posix, relative, resolve, sep } from "node:path";
import { directorySource, parseYaml, type SpecSource } from "ssot-contracts";
import { parse } from "yaml";
import { CONTRACTS } from "../generated/embedded-assets/index.js";

/**
 * The source of ssot-contracts that holds the embedded Contracts (contracts/) and one document: the bindings of
 * contracts/ssot.config.yaml for the kind of the document name the document as their file. This is the one place
 * that builds a source; everything that asks ssot-contracts about a document goes through src/ssot/index.ts.
 *
 * The root of the source is the root of the file system, and the document is the content of a file of the working
 * directory (a mount of one file): a file that the document names (the cli_contract and component_contract of a tool,
 * `format: pointer` Relations) is read from the disk relative to the working directory, and an absolute path or a
 * path outside the working directory is read as well.
 */

/** The documents the Contracts describe: a DSL (and the entities of its sections), the configuration, a binding. */
export type DocumentKind = "dsl" | "config" | "binding";

interface Binding {
  files?: string[];
  contract: string;
  select?: string;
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

/** A source with the embedded Contracts and `document` (at the working directory), bound by the Instances of `kind`. */
export function documentSource(kind: DocumentKind, document: unknown): SpecSource {
  const root = resolve("/");
  const at = relative(root, process.cwd()).split(sep).join("/");
  const file = at === "" ? DOCUMENT_FILE : posix.join(at, DOCUMENT_FILE);
  const instances = CONFIG.instances.filter((b) => belongsTo(kind, b)).map(({ files: _files, ...b }) => ({ ...b, paths: [file] }));
  return directorySource(root, {
    config: { contracts: [CONTRACTS_MOUNT], instances } as never,
    mounts: {
      [CONTRACTS_MOUNT]: { files: CONTRACT_MOUNT_FILES },
      [file]: { file: JSON.parse(JSON.stringify(document ?? null)) as unknown },
    },
  });
}
