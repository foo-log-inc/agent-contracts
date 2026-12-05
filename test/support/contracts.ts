import { parse } from "yaml";
import { memorySource, validate, type SpecSource } from "ssot-contracts";
import { CONTRACTS } from "../../src/generated/embedded-assets/index.js";

/**
 * The embedded Contracts (contracts/) as a source of ssot-contracts, and the positions of the elements they bind.
 */

interface Binding {
  files?: string[];
  contract: string;
  select?: string;
  id?: string;
  scope?: string;
}

interface Config {
  contracts: string[];
  instances: Binding[];
}

export const CONFIG = parse(CONTRACTS["contracts/ssot.config.yaml"]) as Config;

/** The ids of all Contracts of contracts/ (the `id` of every *.contract.yaml). */
export function contractIds(): string[] {
  return Object.entries(CONTRACTS)
    .filter(([path]) => path.endsWith(".contract.yaml"))
    .map(([, text]) => (parse(text) as { id: string }).id)
    .sort();
}

export type DocumentKind = "dsl" | "config" | "binding";

const DOCUMENT_CONTRACT: Partial<Record<DocumentKind, string>> = {
  config: "agent.config",
  binding: "agent.binding",
};

function belongsTo(kind: DocumentKind, binding: Binding): boolean {
  const contract = binding.contract.split("@")[0];
  const documentContracts = Object.values(DOCUMENT_CONTRACT);
  return kind === "dsl" ? !documentContracts.includes(contract) : contract === DOCUMENT_CONTRACT[kind];
}

/** A source that holds the embedded Contracts and one document, bound by the Instances of its kind. */
export function documentSource(kind: DocumentKind, document: unknown): SpecSource {
  const file = "document.yaml";
  const files: Record<string, unknown> = { ...CONTRACTS, [file]: JSON.parse(JSON.stringify(document)) };
  const instances = CONFIG.instances.filter((b) => belongsTo(kind, b)).map((b) => ({ ...b, files: [file] }));
  return memorySource({ config: { contracts: CONFIG.contracts, instances } as never, files });
}

export interface Violation {
  contract: string;
  instance: string;
  kind: string;
  path: string;
  reason: string;
}

/** The violations of the Contracts in a document, as ssot-contracts reports them. */
export async function violationsOf(kind: DocumentKind, document: unknown): Promise<Violation[]> {
  const report = await validate(documentSource(kind, document));
  return (report.violations as unknown as Violation[]).map((v) => ({
    contract: v.contract,
    instance: v.instance,
    kind: v.kind,
    path: v.path ?? "",
    reason: v.reason,
  }));
}

// ─── positions of elements ─────────────────────────────────────────────────

/** The tokens of a path in either notation of the diagnostics (`a.b[0].c`, `a.b.0.c`) or of a JSON Pointer (`/a/b/0/c`). */
export function tokensOf(path: string): string[] {
  if (path.startsWith("/")) return path.slice(1).split("/").map((t) => t.replace(/~1/g, "/").replace(/~0/g, "~"));
  if (path === "") return [];
  return path.replace(/\[(\d+)\]/g, ".$1").split(".");
}

const SELECTS: string[][] = CONFIG.instances.flatMap((b) => (b.select ? [tokensOf(b.select)] : []));

function matches(pattern: string[], tokens: string[]): boolean {
  return pattern.length <= tokens.length && pattern.every((p, i) => p === "*" || p === tokens[i]);
}

/**
 * The position of the element a violation at `tokens` belongs to: the path cut at the longest `select` pattern of
 * contracts/ssot.config.yaml that matches it; when none matches, the top-level member.
 */
export function elementOf(tokens: string[]): string[] {
  const longest = SELECTS.filter((p) => matches(p, tokens)).reduce((n, p) => Math.max(n, p.length), 0);
  return tokens.slice(0, longest > 0 ? longest : 1);
}

/** The position in the notation of the diagnostics: `agents.impl`, `workflow.w1.steps[0]`. */
export function elementPositionOf(path: string): string {
  return elementOf(tokensOf(path)).reduce((text, token) => (/^\d+$/.test(token) ? `${text}[${token}]` : text === "" ? token : `${text}.${token}`), "");
}
