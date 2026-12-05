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
 * that is not text as one document without parsing it again (the parse of 23 Contracts dominates the cost of a check).
 */
const CONTRACT_DOCUMENTS: Readonly<Record<string, unknown>> = Object.fromEntries(
  Object.entries(CONTRACTS)
    .filter(([path]) => path !== "contracts/ssot.config.yaml")
    .map(([path, text]) => [path, parseYaml(text, path)[0]]),
);

/** The `x-diagnostics` of each Contract by its id: how the violations of the Contract become diagnostics (src/ssot/diagnostics.ts). */
const DECLARATIONS: ReadonlyMap<string, unknown> = new Map(
  Object.values(CONTRACT_DOCUMENTS).flatMap((doc) => {
    const contract = doc as { id?: unknown; "x-diagnostics"?: unknown };
    return typeof contract.id === "string" && contract["x-diagnostics"] !== undefined
      ? [[contract.id, contract["x-diagnostics"]] as const]
      : [];
  }),
);

/** The `x-diagnostics` member of the Contract with this id (`<id>` or `<id>@<version>`); undefined when it declares none. */
export function diagnosticsDeclarationOf(contract: string): unknown {
  return DECLARATIONS.get(contract.split("@")[0]);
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
