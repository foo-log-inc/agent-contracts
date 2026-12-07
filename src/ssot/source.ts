import { memorySource, parseYaml, type MemorySource } from "ssot-contracts";
import { parse } from "yaml";
import { CONTRACTS } from "../generated/embedded-assets/index.js";

/**
 * The source of ssot-contracts that holds the embedded Contracts (contracts/) and one document: the bindings of
 * contracts/ssot.config.yaml for the kind of the document name the document as their file. This is the one place
 * that builds a source; everything that asks ssot-contracts about a document goes through src/ssot/index.ts.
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

const FILE = "document.yaml";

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

/** A source with the embedded Contracts and `document`, bound by the Instances of `kind`. */
export function documentSource(kind: DocumentKind, document: unknown): MemorySource {
  const files: Record<string, unknown> = { ...CONTRACT_DOCUMENTS, [FILE]: JSON.parse(JSON.stringify(document ?? null)) };
  const instances = CONFIG.instances.filter((b) => belongsTo(kind, b)).map((b) => ({ ...b, files: [FILE] }));
  return memorySource({ config: { contracts: CONFIG.contracts, instances } as never, files });
}
