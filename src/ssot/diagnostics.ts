import type { ValidateReport } from "ssot-contracts";

/** A diagnostic of the structure of a document, in the form of the diagnostics of validate. */
export interface StructureDiagnostic {
  path: string;
  message: string;
  code: string;
  severity?: "error" | "warning";
}

/** The code of a violation of a Schema that the Contract declares no code for (`x-ssot-violation`). */
export const SCHEMA_VALIDATION = "schema-validation";

/**
 * The path of a JSON Pointer in the notation of the diagnostics: `workflow.w1.steps[0].task`. A token is an index
 * (`[n]`) when the value that holds it is an array, a member (`.name`) otherwise.
 */
export function diagnosticPath(pointer: string, document: unknown): string {
  if (pointer === "") return "";
  let held: unknown = document;
  let text = "";
  for (const raw of pointer.slice(1).split("/")) {
    const token = raw.replace(/~1/g, "/").replace(/~0/g, "~");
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

/**
 * The diagnostics of the violations of the Contracts in `document`. The code, the message and the severity of a
 * violation are what the Contract declares (`x-ssot-violation`); a violation without a declared code is a
 * `schema-validation`.
 *
 * Two kinds of violation are not diagnostics of the document:
 * - identity: the ID of an Instance comes from the `id` templates of contracts/ssot.config.yaml (or, for a
 *   document as a whole, from a member the document need not have). It is not authored, so it is no fault of the document.
 * - severity info: the Contract declares the summaries of a fault that is reported where it is (the `allOf` and
 *   `if` of the steps of a workflow) as information.
 */
export function diagnosticsOf(violations: ValidateReport["violations"], document: unknown): StructureDiagnostic[] {
  return violations
    .filter((v) => v.kind !== "identity" && v.severity !== "info")
    .map((v) => ({
      path: diagnosticPath(v.path ?? "", document),
      message: v.reason,
      code: v.code ?? SCHEMA_VALIDATION,
      ...(v.severity === "warning" ? { severity: "warning" as const } : {}),
    }));
}
