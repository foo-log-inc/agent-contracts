import { parse } from "yaml";
import { validateTolerant } from "../../src/ssot/index.js";
import { contractTexts } from "../../scripts/generate-embedded-assets.js";
import { documentSource, selectsOf, type DocumentKind } from "../../src/ssot/source.js";

const CONTRACTS = contractTexts();

/**
 * The embedded Contracts (contracts/) as a source of ssot-contracts (src/ssot/source.ts), and the positions of the
 * elements they bind.
 */

/** The ids of all Contracts of contracts/ (the `id` of every *.contract.yaml). */
export function contractIds(): string[] {
  return Object.entries(CONTRACTS)
    .filter(([path]) => path.endsWith(".contract.yaml"))
    .map(([, text]) => (parse(text) as { id: string }).id)
    .sort();
}

export { documentSource, type DocumentKind };

export interface Violation {
  contract: string;
  instance: string;
  kind: string;
  severity: string;
  code?: string;
  keyword?: string;
  path: string;
  reason: string;
}

/** The violations of the Contracts in a document, as ssot-contracts reports them (an element that a binding cannot take, validateTolerant, is a violation of kind schema). */
export async function violationsOf(kind: DocumentKind, document: unknown): Promise<Violation[]> {
  const { report, faults } = await validateTolerant(kind, document);
  const reported = (report.violations as unknown as Violation[]).map((v) => ({
    contract: v.contract,
    instance: v.instance,
    kind: v.kind,
    severity: v.severity,
    ...(v.code === undefined ? {} : { code: v.code }),
    ...(v.keyword === undefined ? {} : { keyword: v.keyword }),
    path: v.path ?? "",
    reason: v.reason,
  }));
  const replaced = faults.map((f) => ({ contract: "", instance: "", kind: "schema", severity: "error", path: f.pointer, reason: f.message }));
  return [...reported, ...replaced];
}

// ─── positions of elements ─────────────────────────────────────────────────

/** The tokens of a path in either notation of the diagnostics (`a.b[0].c`, `a.b.0.c`) or of a JSON Pointer (`/a/b/0/c`). */
export function tokensOf(path: string): string[] {
  if (path.startsWith("/")) return path.slice(1).split("/").map((t) => t.replace(/~1/g, "/").replace(/~0/g, "~"));
  if (path === "") return [];
  return path.replace(/\[(\d+)\]/g, ".$1").split(".");
}

const SELECTS: string[][] = selectsOf("dsl").map(tokensOf);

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

/** The violations of a document that make it invalid: the errors of its Schemas (the summaries declared as information and the IDs, which are not authored, are left out). */
export async function schemaErrorsOf(kind: DocumentKind, document: unknown): Promise<Violation[]> {
  return (await violationsOf(kind, document)).filter((v) => v.kind === "schema" && v.severity === "error");
}
