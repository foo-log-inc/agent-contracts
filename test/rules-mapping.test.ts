import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

/**
 * docs/rules-mapping.md: the table of the rules of validate and lint and the declarations of the Contracts that judge
 * them. The table names every rule once, and every Relation and invariant it names is declared by its Contract under
 * the code of the rule (as its own code, or as an entry of its x-diagnostics).
 */

const ROOT = join(import.meta.dirname, "..");
const CONTRACTS_DIR = join(ROOT, "contracts");

interface Row {
  no: number;
  codes: string[];
  kind: string;
  contract: string;
  names: string[];
}

interface DiagnosticEntry {
  code?: string;
}

interface Declared {
  id: string;
  file: string;
  relations?: Record<string, { code?: string }>;
  behaviors?: Record<string, { kind: string; code?: string }>;
  "x-diagnostics"?: { relations?: Record<string, DiagnosticEntry[]>; behaviors?: Record<string, DiagnosticEntry[]> };
}

const rows: Row[] = readFileSync(join(ROOT, "docs", "rules-mapping.md"), "utf8")
  .split("\n")
  .filter((line) => /^\| \d+ \|/.test(line))
  .map((line) => {
    const cells = line.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim());
    return { no: Number(cells[0]), codes: cells[2].split("・"), kind: cells[3], contract: cells[4], names: cells[5].split("・") };
  });

const contracts = new Map<string, Declared>(
  readdirSync(CONTRACTS_DIR)
    .filter((f) => f.endsWith(".contract.yaml"))
    .map((f) => {
      const doc = parse(readFileSync(join(CONTRACTS_DIR, f), "utf8")) as Declared;
      return [doc.id, { ...doc, file: f }] as const;
    }),
);

const ruleTable = JSON.parse(readFileSync(join(ROOT, "test", "fixtures", "diagnostics", "rule-table.json"), "utf8")) as {
  validate: string[];
  lint: string[];
};

/** The text of the Contract file and of the files of contracts/ that its Schema refers to (`$ref: "<file>#..."`). */
function schemaText(contract: Declared): string {
  const own = readFileSync(join(CONTRACTS_DIR, contract.file), "utf8");
  const referred = [...own.matchAll(/\$ref: "([^"#]+\.yaml)#/g)].map((m) => m[1]);
  return [own, ...[...new Set(referred)].map((f) => readFileSync(join(CONTRACTS_DIR, f), "utf8"))].join("\n");
}

describe("rules mapping (docs/rules-mapping.md)", () => {
  it("the rule table has every rule", () => {
    expect(rows.map((r) => r.no)).toEqual(Array.from({ length: 135 }, (_, i) => i + 1));
    const codes = new Set(rows.flatMap((r) => r.codes));
    expect([...codes].sort()).toEqual([...new Set([...ruleTable.validate, ...ruleTable.lint])].sort());
  });

  it("the destinations are of the four kinds and add up to the table", () => {
    const count = (kind: string): number => rows.filter((r) => r.kind === kind).length;
    expect({ Schema: count("Schema"), Relation: count("Relation"), invariant: count("invariant"), compose: count("compose") }).toEqual({
      Schema: 4,
      Relation: 59,
      invariant: 70,
      compose: 2,
    });
  });

  it("every Relation and invariant of the table is declared by its Contract under the code of the rule", () => {
    const missing: string[] = [];
    for (const row of rows.filter((r) => r.kind === "Relation" || r.kind === "invariant")) {
      const contract = contracts.get(row.contract);
      if (contract === undefined) {
        missing.push(`${row.no}: no Contract ${row.contract}`);
        continue;
      }
      for (const name of row.names) {
        const declared = row.kind === "Relation" ? contract.relations?.[name] : contract.behaviors?.[name];
        if (declared === undefined || (row.kind === "invariant" && (declared as { kind: string }).kind !== "invariant")) {
          missing.push(`${row.no}: ${row.contract} declares no ${row.kind} ${name}`);
          continue;
        }
        const entries = (row.kind === "Relation" ? contract["x-diagnostics"]?.relations : contract["x-diagnostics"]?.behaviors)?.[name] ?? [];
        const codes = [declared.code, ...entries.map((e) => e.code)];
        if (!row.codes.some((code) => codes.includes(code))) missing.push(`${row.no}: ${row.contract} ${name} reports none of ${row.codes.join(", ")}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("every Schema row is a Contract whose Schema declares the code of the rule", () => {
    for (const row of rows.filter((r) => r.kind === "Schema")) {
      const contract = contracts.get(row.contract);
      expect(contract, `${row.no}`).toBeDefined();
      // A violation of a Schema without a declared code is a schema-validation (src/ssot/diagnostics.ts).
      for (const code of row.codes.filter((c) => c !== "schema-validation")) {
        expect(schemaText(contract!), `${row.no} ${code}`).toContain(`code: ${code}`);
      }
    }
  });

  it("every compose row is a rename of the binding of the document of its Contract, under the code of the rule", () => {
    const config = parse(readFileSync(join(CONTRACTS_DIR, "ssot.config.yaml"), "utf8")) as {
      instances: { contract: string; select?: string; compose?: { rename?: { from: string; code?: string }[] } }[];
    };
    const composeRows = rows.filter((r) => r.kind === "compose");
    expect(composeRows.length).toBeGreaterThan(0);
    for (const row of composeRows) {
      const binding = config.instances.find((b) => b.select === undefined && b.contract.split("@")[0] === row.contract);
      expect(binding, `${row.no}`).toBeDefined();
      for (const name of row.names) {
        const rule = binding!.compose?.rename?.find((r) => r.from === name);
        expect(rule, `${row.no} ${name}`).toBeDefined();
        expect(row.codes, `${row.no} ${name}`).toContain(rule!.code);
      }
    }
  });
});
