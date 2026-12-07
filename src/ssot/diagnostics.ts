import type { ValidateReport } from "ssot-contracts";
import { diagnosticsDeclarationOf, isInverseRelationOf } from "./source.js";

/** A diagnostic of a document, in the form of the diagnostics of validate. */
export interface StructureDiagnostic {
  path: string;
  message: string;
  code: string;
  severity?: "error" | "warning" | "info";
}

/** The severity of a diagnostic of a lint rule. */
export type Severity = "error" | "warning" | "info";

/** A diagnostic of a lint rule: lint and check report it under the id of the rule. */
export interface LintDiagnostic {
  ruleId: string;
  severity: Severity;
  path: string;
  message: string;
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
 * How a violation shows its position in the diagnostics (`path` of an entry of `x-diagnostics.relations` and
 * `x-diagnostics.behaviors`):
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

/**
 * How one violation of a Relation or of an invariant becomes a diagnostic (an entry of `x-diagnostics.relations.<name>`
 * or `x-diagnostics.behaviors.<name>` of the Contract):
 * - `stage`: `schema` (a fault of the structure: reported with the structural faults of the document, and an error
 *   among them stops the references from being checked), `reference` (the default; reported only for a document
 *   without a structural fault, in the output of the `commands`) or `lint` (a lint rule: reported only for a document
 *   without a structural fault, as a diagnostic of the rule whose id is the code, which lint and check report);
 * - `commands`: the commands whose output holds the diagnostic (`reference` only);
 * - `code`: the code of the diagnostic when it is not the code of the Relation or the invariant (a lint rule that
 *   reports a fault another check reports as well, under the id of the rule);
 * - `path`: the notation of the position (see `shapedNotation`);
 * - `pathPrefix`: the entry applies only to the violations whose position (a JSON Pointer of the document) starts
 *   with this prefix (one invariant whose items are reported under the id of the rule of their section).
 */
interface ViolationDiagnostic {
  stage?: "schema" | "reference" | "lint";
  commands?: Command[];
  code?: string;
  path: string;
  pathPrefix?: string;
}

interface DiagnosticsDeclaration {
  relations?: Record<string, ViolationDiagnostic[]>;
  behaviors?: Record<string, ViolationDiagnostic[]>;
  identity?: "ignore";
}

function declarationOf(contract: string): DiagnosticsDeclaration {
  return diagnosticsDeclarationOf(contract) as DiagnosticsDeclaration;
}

function violationDeclarations(v: Violation): ViolationDiagnostic[] {
  const declaration = declarationOf(v.contract);
  const name = v.kind === "relation" ? v.relation : v.behavior;
  const declared = (v.kind === "relation" ? declaration.relations : declaration.behaviors)?.[name ?? ""];
  if (declared === undefined || v.code === undefined) {
    throw new Error(`The ${v.kind === "relation" ? "Relation" : "invariant"} ${v.contract} ${name} declares no x-diagnostics and no code (contracts/)`);
  }
  const applying = declared.filter((d) => d.pathPrefix === undefined || (v.path ?? "").startsWith(d.pathPrefix));
  if (applying.length === 0) {
    throw new Error(`No x-diagnostics entry of ${v.contract} ${name} has a pathPrefix of the position ${v.path ?? ""} (contracts/)`);
  }
  return applying;
}

/**
 * The diagnostics of the violations of the Contracts in `document`, in two groups. The code, the message and the
 * severity of a violation are what the Contract declares (`x-ssot-violation` of a Schema, `code` of a Relation or an
 * invariant); a violation of a Schema without a declared code is a `schema-validation`. The position and the stage
 * are the `x-diagnostics` of the Contract of the violation.
 *
 * - `diagnostics`: the faults of the structure: the violations of Schemas, and those of Relations and invariants
 *   that declare the stage `schema` (the extensions, the exclusion of the contracts of a tool), and the findings of the
 *   composition (the deprecated names of members).
 * - `references`: for each command, the faults of the references: the unresolved references and the invariants that
 *   read the values the references name.
 * - `lint`: the diagnostics of the lint rules that the Contracts state (the Relations and invariants of stage `lint`).
 *
 * A Relation or an invariant of severity info is a diagnostic of severity info (a lint rule of that severity). A
 * violation of identity of a Contract that declares `identity: ignore` is not a diagnostic of the document (a name that
 * the order of the workflows lists twice is one name for validate). Nor is the violation of an inverse Relation (a
 * referring Instance that breaks its Schema): the violation of that Schema is the fault, an error that stops the
 * references from being reported.
 */
export function diagnosticsOf(
  violations: ValidateReport["violations"],
  document: unknown,
): { diagnostics: StructureDiagnostic[]; references: Record<Command, StructureDiagnostic[]>; lint: LintDiagnostic[] } {
  const diagnostics: StructureDiagnostic[] = [];
  const references: Record<Command, StructureDiagnostic[]> = { validate: [], lint: [] };
  const lint: LintDiagnostic[] = [];
  for (const v of violations) {
    const declared = v.kind === "relation" || v.kind === "invariant";
    if (v.kind === "identity" && declarationOf(v.contract).identity === "ignore") continue;
    if (v.kind === "relation" && isInverseRelationOf(v.contract, v.relation ?? "")) continue;
    const severity = v.severity === "warning" || v.severity === "info" ? v.severity : undefined;
    if (!declared) {
      // A finding of the composition (a member read under its new name, `compose.rename`) is at the member of the
      // document: where it was written (its origin), not where the composed value holds it.
      const pointer = v.kind === "composition" ? (v.origin?.path ?? v.path) : v.path;
      diagnostics.push({
        path: diagnosticPath(pointer ?? "", document),
        message: v.reason,
        code: v.code ?? SCHEMA_VALIDATION,
        ...(severity === undefined ? {} : { severity }),
      });
      continue;
    }
    for (const declaration of violationDeclarations(v)) {
      const diagnostic: StructureDiagnostic = {
        path: shapedNotation(v.path ?? "", declaration.path, document),
        message: v.reason,
        code: declaration.code ?? v.code!,
        ...(severity === undefined ? {} : { severity }),
      };
      const stage = declaration.stage ?? "reference";
      if (stage === "schema") {
        diagnostics.push(diagnostic);
      } else if (stage === "lint") {
        lint.push({ ruleId: diagnostic.code, severity: severity ?? "error", path: diagnostic.path, message: diagnostic.message });
      } else {
        for (const command of declaration.commands ?? []) references[command].push({ ...diagnostic, severity: severity ?? "error" });
      }
    }
  }
  return { diagnostics, references, lint };
}
