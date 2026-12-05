import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { CONTRACTS } from "../src/generated/embedded-assets/index.js";
import { checkDocument } from "../src/ssot/index.js";
import { documentFor, referenceCases, relationKey, validDocument } from "./support/reference-cases.js";

/**
 * The reference checks of the code before the replacement (the 50 checks that a reference names an existing entity,
 * numbered 13 to 62 in test/fixtures/diagnostics/reference-table.json) are the Relations of the Contracts in
 * contracts/. A check that holds in two cases (the team of a team_task step with and without imports; the workflow of
 * a team interface written or taken from the key) is two Relations, so that the table has 52 rows.
 *
 * The table names, for each Relation, the code and the position the old check reported, and one edit of a valid
 * document that breaks exactly that reference. The positions and the codes are those of the old code (the same
 * documents were run through it when the table was made).
 */
const table = referenceCases;
const ruleTable = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", "diagnostics", "rule-table.json"), "utf8")) as { validate: string[] };

interface ContractFile {
  id: string;
  relations?: Record<string, { code?: string; message?: string; target?: string; severity?: string }>;
  "x-diagnostics"?: { relations?: Record<string, { commands: string[]; path: string }[]> };
}

const contracts = new Map(
  Object.entries(CONTRACTS)
    .filter(([path]) => path.endsWith(".contract.yaml"))
    .map(([, text]) => {
      const contract = parse(text) as ContractFile;
      return [contract.id, contract] as const;
    }),
);

describe("reference checks: every reference check has its Relation", () => {
  it("the table has the 50 checks, numbered 13 to 62, and a Relation for each case of a check (52)", () => {
    expect([...new Set(table.map((r) => r.no))]).toEqual(Array.from({ length: 50 }, (_, i) => i + 13));
    expect(table).toHaveLength(52);
    expect(new Set(table.map((r) => relationKey(r.contract, r.relation))).size).toBe(52);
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
    const declared = [...contracts.values()].flatMap((c) => Object.keys(c.relations ?? {}).map((name) => relationKey(c.id, name)));
    expect(declared.sort()).toEqual(table.map((r) => relationKey(r.contract, r.relation)).sort());
  });

  it("every Relation says in x-diagnostics which commands report it and where", () => {
    for (const row of table) {
      const entries = contracts.get(row.contract)?.["x-diagnostics"]?.relations?.[row.relation];
      expect(entries, relationKey(row.contract, row.relation)).toBeDefined();
      expect(entries!.length, relationKey(row.contract, row.relation)).toBeGreaterThan(0);
      for (const entry of entries!) {
        expect(entry.commands.sort(), relationKey(row.contract, row.relation)).toEqual(["lint", "validate"]);
        expect(entry.path, relationKey(row.contract, row.relation)).toMatch(/^(as-is|array|parent:\d+|append:.+)$/);
      }
    }
    const named = [...contracts.values()].flatMap((c) => Object.keys(c["x-diagnostics"]?.relations ?? {}).map((name) => relationKey(c.id, name)));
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
      expect(checked.references[command].map((d) => ({ code: d.code, path: d.path })), command).toEqual(expected);
      expect(checked.references[command][0].severity).toBe("error");
    }
  });
});
