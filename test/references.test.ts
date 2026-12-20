import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { contractTexts } from "../scripts/generate-embedded-assets.js";
import { checkDocument } from "../src/ssot/index.js";
import { documentFor, referenceCases, relationKey, validDocument } from "./support/reference-cases.js";

const CONTRACTS = contractTexts();

/**
 * The reference checks of the code before the replacement (the 50 checks that a reference names an existing entity,
 * numbered 13 to 62 in test/fixtures/diagnostics/reference-table.json) are the Relations of the Contracts in
 * contracts/. A check that holds in two cases (the team of a team_task step with and without imports; the workflow of
 * a team interface written or taken from the key) is two Relations, so that these checks are 52 rows. The checks added
 * after the replacement (numbered 136 and 137 in docs/rules-mapping.md: the target of a paragraph of a rule of the team,
 * and a rule that the team interface exposes) are one Relation each, so that the table has 54 rows.
 *
 * The table names, for each Relation, the code and the position the old check reported (the position the Relation
 * reports, for a check added after the replacement), and one edit of a valid document that breaks exactly that
 * reference. The positions and the codes of the 50 checks are those of the old code (the same documents were run
 * through it when the table was made).
 */
const table = referenceCases;
const ruleTable = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", "diagnostics", "rule-table.json"), "utf8")) as { validate: string[] };

interface ContractFile {
  id: string;
  relations?: Record<string, { code?: string; message?: string; target?: string; severity?: string }>;
  "x-diagnostics"?: { relations?: Record<string, { commands?: string[]; stage?: string; path: string }[]> };
}

/** Whether the first `x-diagnostics` entry of a Relation reports it as a fault of the references (the default stage). */
function isReferenceStage(stage: string | undefined): boolean {
  return (stage ?? "reference") === "reference";
}

/** The Relations of a Contract that report an unresolved reference as a fault of the references: the others read (severity none), report a fault of the structure (the extensions, stage schema) or are lint rules (stage lint). */
function reported(relations: NonNullable<ContractFile["relations"]>, contract: ContractFile): NonNullable<ContractFile["relations"]> {
  return Object.fromEntries(
    Object.entries(relations).filter(([name, r]) => r.severity !== "none" && isReferenceStage(contract["x-diagnostics"]?.relations?.[name]?.[0]?.stage)),
  );
}

/** The entries of `x-diagnostics.relations` of the Relations that report a fault of the references. */
function reportedDiagnostics(contract: ContractFile): NonNullable<NonNullable<ContractFile["x-diagnostics"]>["relations"]> {
  return Object.fromEntries(Object.entries(contract["x-diagnostics"]?.relations ?? {}).filter(([, entries]) => isReferenceStage(entries[0]?.stage)));
}

/** The codes of the checks of the values that references name (the invariants of the Contracts), which a document that breaks a reference may break as well. */
const VALUE_CHECK_CODES = [
  "artifact-owner-no-read",
  "validation-executor-unreachable",
  "result-handoff-not-returnable",
  "input-artifact-not-readable",
  "readonly-agent-has-writes",
  "prerequisite-not-readable",
  "schema-required-not-in-properties",
  "schema-empty-enum",
  "invalid-handoff-schema",
];

const contracts = new Map(
  Object.entries(CONTRACTS)
    .filter(([path]) => path.endsWith(".contract.yaml"))
    .map(([, text]) => {
      const contract = parse(text) as ContractFile;
      return [contract.id, contract] as const;
    }),
);

describe("reference checks: every reference check has its Relation", () => {
  it("the table has the 50 checks, numbered 13 to 62, the 2 checks added after them, numbered 136 and 137, and a Relation for each case of a check (54)", () => {
    expect([...new Set(table.map((r) => r.no))]).toEqual([...Array.from({ length: 50 }, (_, i) => i + 13), 136, 137]);
    expect(table).toHaveLength(54);
    expect(new Set(table.map((r) => relationKey(r.contract, r.relation))).size).toBe(54);
  });

  it("every reference check has its Relation: the Contract declares it with the code of the check and the message of an unresolved reference", () => {
    for (const row of table) {
      const relation = contracts.get(row.contract)?.relations?.[row.relation];
      expect(relation, relationKey(row.contract, row.relation)).toBeDefined();
      expect(relation!.code, relationKey(row.contract, row.relation)).toBe(row.code);
      expect(relation!.message, relationKey(row.contract, row.relation)).toMatch(/not found in|is not defined/);
      expect(relation!.target, relationKey(row.contract, row.relation)).toBeDefined();
      expect(relation!.severity ?? "error", relationKey(row.contract, row.relation)).toBe("error");
    }
  });

  it("the Contracts declare no Relation that the table does not name", () => {
    const declared = [...contracts.values()].flatMap((c) => Object.keys(reported(c.relations ?? {}, c)).map((name) => relationKey(c.id, name)));
    expect(declared.sort()).toEqual(table.map((r) => relationKey(r.contract, r.relation)).sort());
  });

  it("every Relation says in x-diagnostics which commands report it and where", () => {
    for (const row of table) {
      const entries = contracts.get(row.contract)?.["x-diagnostics"]?.relations?.[row.relation];
      expect(entries, relationKey(row.contract, row.relation)).toBeDefined();
      expect(entries!.length, relationKey(row.contract, row.relation)).toBeGreaterThan(0);
      for (const entry of entries!) {
        // A further entry of stage lint reports the same reference under the id of a lint rule as well.
        if (entry.stage === "lint") expect(entry.commands, relationKey(row.contract, row.relation)).toBeUndefined();
        else expect(entry.commands!.sort(), relationKey(row.contract, row.relation)).toEqual(["lint", "validate"]);
        expect(entry.path, relationKey(row.contract, row.relation)).toMatch(/^(as-is|array|parent:\d+|append:.+)$/);
      }
    }
    const named = [...contracts.values()].flatMap((c) => Object.keys(reportedDiagnostics(c)).map((name) => relationKey(c.id, name)));
    expect(named.sort()).toEqual(table.map((r) => relationKey(r.contract, r.relation)).sort());
  });

  it("the codes of the table are codes of validate of the rule table", () => {
    for (const row of table) expect(ruleTable.validate, row.code).toContain(row.code);
  });
});

describe("reference checks: each Relation reports its reference at the position of the old check", () => {
  it("the valid document passes the structure and has no unresolved reference", async () => {
    const checked = await checkDocument("dsl", validDocument());
    expect(checked.diagnostics).toEqual([]);
    expect(checked.references).toEqual({ validate: [], lint: [] });
  });

  it.each(table.map((r) => [relationKey(r.contract, r.relation), r] as const))("%s", async (_name, row) => {
    const checked = await checkDocument("dsl", documentFor(row));
    expect(checked.diagnostics).toEqual([]);
    const expected = [{ code: row.code, path: row.path }];
    for (const command of ["validate", "lint"] as const) {
      const unresolved = checked.references[command].filter((d) => !VALUE_CHECK_CODES.includes(d.code));
      expect(unresolved.map((d) => ({ code: d.code, path: d.path })), command).toEqual(expected);
      expect(unresolved[0].severity).toBe("error");
    }
  });
});
