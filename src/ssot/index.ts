import { loadInstances, resolve, validate, type SpecSource } from "ssot-contracts";
import { orderByContract } from "./order.js";
import { diagnosticsOf, referencesOf, SCHEMA_VALIDATION, type Command, type StructureDiagnostic } from "./diagnostics.js";
import { DOCUMENT_CONTRACT, documentSource, type DocumentKind } from "./source.js";

/**
 * The route to ssot-contracts: the files of src/ssot/ are the only ones that import it (the render runtime has its
 * own entry, `ssot-contracts/render`). A document is checked against the Contracts of contracts/ and read back with
 * the defaults of their Schemas applied.
 */

export { selectsOf, type DocumentKind } from "./source.js";
export { diagnosticPath, type Command, type StructureDiagnostic } from "./diagnostics.js";

/** The resolved Schema of each Contract. The Contracts are embedded constants, so a Schema is resolved once per process. */
const SCHEMAS = new Map<string, Record<string, unknown>>();

function schemaOf(contract: string, source: SpecSource): Record<string, unknown> {
  let schema = SCHEMAS.get(contract);
  if (schema === undefined) {
    schema = resolve(source, { contract }).schema;
    SCHEMAS.set(contract, schema);
  }
  return schema;
}

/**
 * The value of the Instance of the document as a whole: the document with the `default` of the Schema of its
 * Contract applied, its members in the order of the Schemas (src/ssot/order.ts).
 */
function documentValue(kind: DocumentKind, source: SpecSource): unknown {
  const wanted = DOCUMENT_CONTRACT[kind];
  const instances = loadInstances(source);
  const whole = instances.find((i) => i.contract.id === wanted);
  if (whole === undefined) throw new Error(`The Contracts of agent-contracts bind no Instance of ${wanted}`);
  const schemas = new Map<string, Record<string, unknown>>();
  for (const instance of instances) schemas.set(instance.pointer, schemaOf(instance.contract.id, source));
  return orderByContract(whole.value, schemas);
}

/** The document with the `default` of the Schema of its Contract applied. The document is not checked. */
export function applyDefaults(kind: DocumentKind, document: unknown): unknown {
  return documentValue(kind, documentSource(kind, document));
}

export interface DocumentCheck {
  /** The structural faults of the document (and its warnings), in no particular order. */
  diagnostics: StructureDiagnostic[];
  /**
   * The unresolved references of the document, for each command that reports them. A document with a structural
   * fault (an error of `diagnostics`) is reported by `diagnostics` alone: its references are not read.
   */
  references: Record<Command, StructureDiagnostic[]>;
  /**
   * The document with the defaults applied; `undefined` when the document breaks a Schema (a diagnostic of code
   * `schema-validation`, the code of a violation the Contract declares no code for). A fault that a Contract gives a
   * code (an unknown member, a decision without a routing key) leaves the value defined: the structure is
   * readable, and the diagnostic alone blocks.
   */
  value: unknown;
}

/** Checks `document` against the Contracts of its kind. */
export async function checkDocument(kind: DocumentKind, document: unknown): Promise<DocumentCheck> {
  const source = documentSource(kind, document);
  const report = await validate(source);
  const diagnostics = diagnosticsOf(report.violations, document);
  const sound = diagnostics.every((d) => d.severity === "warning");
  const references = sound ? referencesOf(report.violations, document) : { validate: [], lint: [] };
  const failed = diagnostics.some((d) => d.code === SCHEMA_VALIDATION && d.severity !== "warning");
  return { diagnostics, references, value: failed ? undefined : documentValue(kind, source) };
}

/**
 * The DSL with the `default` of the Schemas of the Contracts filled in, as a plain object (`resolve --expand-defaults`).
 * A DSL that breaks a Schema is returned unchanged, so that `resolve` stays non-destructive.
 */
export async function expandDefaults(data: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { value } = await checkDocument("dsl", data);
  return value === undefined ? data : (value as Record<string, unknown>);
}
