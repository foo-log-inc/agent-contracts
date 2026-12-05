import type { ValidateReport } from "ssot-contracts";
import { diagnosticsDeclarationOf } from "./source.js";

/** A diagnostic of a document, in the form of the diagnostics of validate. */
export interface StructureDiagnostic {
  path: string;
  message: string;
  code: string;
  severity?: "error" | "warning";
}

/** The commands whose output holds the diagnostics of the references. */
export type Command = "validate" | "lint";

/** The code of a violation of a Schema that the Contract declares no code for (`x-ssot-violation`). */
export const SCHEMA_VALIDATION = "schema-validation";

type Violation = ValidateReport["violations"][number];

function tokensOf(pointer: string): string[] {
  return pointer === "" ? [] : pointer.slice(1).split("/").map((raw) => raw.replace(/~1/g, "/").replace(/~0/g, "~"));
}

/**
 * The path of the tokens of a JSON Pointer in the notation of the diagnostics: `workflow.w1.steps[0].task`. A token
 * is an index (`[n]`) when the value that holds it is an array, a member (`.name`) otherwise.
 */
function notation(tokens: readonly string[], document: unknown): string {
  let held: unknown = document;
  let text = "";
  for (const token of tokens) {
    if (Array.isArray(held)) {
      text += `[${token}]`;
      held = held[Number(token)];
    } else {
      text += text === "" ? token : `.${token}`;
      held = typeof held === "object" && held !== null ? (held as Record<string, unknown>)[token] : undefined;
    }
  }
  return text;
}

/** The path of a JSON Pointer in the notation of the diagnostics. */
export function diagnosticPath(pointer: string, document: unknown): string {
  return notation(tokensOf(pointer), document);
}

/**
 * How a Relation shows its position in the diagnostics (`x-diagnostics.relations.<name>[].path`):
 * - `as-is`: the position of the violation;
 * - `array`: the array that holds the reference (the position without the index of the reference);
 * - `parent:<n>`: the position without its last n tokens;
 * - `append:<member>`: the position with a member that the document does not hold (the Relation reads the key of an
 *   element, the diagnostic names the member the key stands for).
 */
function shapedNotation(pointer: string, mode: string, document: unknown): string {
  const tokens = tokensOf(pointer);
  if (mode === "as-is") return notation(tokens, document);
  if (mode === "array") {
    const holder = tokens.slice(0, -1);
    let held: unknown = document;
    for (const token of holder) held = typeof held === "object" && held !== null ? (held as Record<string, unknown>)[token] : undefined;
    if (!Array.isArray(held)) throw new Error(`The path "array" of the diagnostic at ${pointer} does not name an array`);
    return notation(holder, document);
  }
  const parent = /^parent:(\d+)$/.exec(mode);
  if (parent) return notation(tokens.slice(0, tokens.length - Number(parent[1])), document);
  const append = /^append:(.+)$/.exec(mode);
  if (append) return notation([...tokens, append[1]], document);
  throw new Error(`Unknown path "${mode}" in x-diagnostics (as-is, array, parent:<n>, append:<member>)`);
}

interface RelationDiagnostic {
  commands: Command[];
  path: string;
}

interface DiagnosticsDeclaration {
  relations?: Record<string, RelationDiagnostic[]>;
  identity?: "ignore";
}

function declarationOf(contract: string): DiagnosticsDeclaration {
  return (diagnosticsDeclarationOf(contract) ?? {}) as DiagnosticsDeclaration;
}

/**
 * The diagnostics of the violations of the Contracts in `document` other than the unresolved references (those are
 * `referencesOf`). The code, the message and the severity of a violation are what the Contract declares
 * (`x-ssot-violation`); a violation without a declared code is a `schema-validation`.
 *
 * A violation of severity info is not a diagnostic of the document: the Contract declares the summaries of a fault
 * that is reported where it is (the `allOf` and `if` of the steps of a workflow) as information. A violation of
 * identity of a Contract that declares `identity: ignore` is not one either (a name that the order of the workflows
 * lists twice is one name for validate).
 */
export function diagnosticsOf(violations: ValidateReport["violations"], document: unknown): StructureDiagnostic[] {
  return violations
    .filter((v) => v.severity !== "info" && v.kind !== "relation")
    .filter((v) => !(v.kind === "identity" && declarationOf(v.contract).identity === "ignore"))
    .map((v) => ({
      path: diagnosticPath(v.path ?? "", document),
      message: v.reason,
      code: v.code ?? SCHEMA_VALIDATION,
      ...(v.severity === "warning" ? { severity: "warning" as const } : {}),
    }));
}

function relationDeclarations(v: Violation): RelationDiagnostic[] {
  const declared = declarationOf(v.contract).relations?.[v.relation ?? ""];
  if (declared === undefined || v.code === undefined) {
    throw new Error(`The Relation ${v.contract} ${v.relation} declares no x-diagnostics and no code (contracts/)`);
  }
  return declared;
}

/**
 * The diagnostics of the unresolved references of `document`, for each command that reports them. The code, the
 * message and the severity are those of the Relation; the position and the commands are the `x-diagnostics` of the
 * Contract of the Relation.
 */
export function referencesOf(violations: ValidateReport["violations"], document: unknown): Record<Command, StructureDiagnostic[]> {
  const found: Record<Command, StructureDiagnostic[]> = { validate: [], lint: [] };
  for (const v of violations) {
    if (v.kind !== "relation" || v.severity === "info") continue;
    for (const declaration of relationDeclarations(v)) {
      for (const command of declaration.commands) {
        found[command].push({
          path: shapedNotation(v.path ?? "", declaration.path, document),
          message: v.reason,
          code: v.code!,
          severity: v.severity === "warning" ? "warning" : "error",
        });
      }
    }
  }
  return found;
}
