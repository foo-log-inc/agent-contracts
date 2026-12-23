import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { directorySource, resolve } from "ssot-contracts";
import { listInputs, type Baseline, type Input } from "../scripts/diagnostics-baseline.js";
import { contractTexts } from "./support/contract-texts.js";
import { loadConfig } from "../src/ssot/config.js";
import { resolveDsl } from "../src/ssot/index.js";
import { contractIds, elementOf, tokensOf, violationsOf, documentSource, type DocumentKind } from "./support/contracts.js";

const CONTRACTS = contractTexts();

/**
 * The structural Contracts of contracts/ (a Schema and a typeName each) accept and reject the same documents as the
 * zod schemas that the code before the replacement applied (the rows of the diagnostics baseline recorded from it),
 * for every input of the diagnostics baseline (test/fixtures/diagnostics/). An input is compared by the positions of the elements that carry a violation (the
 * path of a violation cut at the longest select pattern of contracts/ssot.config.yaml, or the top-level member):
 * zod and JSON Schema report one fault at different paths and in different numbers, but the element that carries
 * it does not depend on the processor. A member that is missing is reported by zod at the member and by JSON
 * Schema at its parent; the comparison takes the parent for both.
 *
 * The differences that the processors make unavoidable are declared in DECLARED_DIFFERENCES; the test requires the
 * actual differences and the declared ones to be identical.
 */
const ROOT = join(__dirname, "..");
const FIXTURE = join(ROOT, "test", "fixtures", "diagnostics");
const baseline = JSON.parse(readFileSync(join(FIXTURE, "baseline.json"), "utf8")) as Baseline;

/** The codes of validateSchema that a Schema of a Contract replaces (the others are reference and semantic checks of later units). */
const STRUCTURE_CODES = ["schema-validation", "unknown-property", "x-extension-key-prefix", "decision-missing-routing-key"];

interface DeclaredDifference {
  input: string;
  side: "contract" | "zod";
  position: string;
  reason: string;
}

/**
 * The binding of a declaration of an extension selects every member of `extensions`, and `*` of a select pattern also
 * selects the elements of an array. A document that gives a list in the place of the map has the fault at `extensions`
 * (zod and the Schema of the document say so), and each element is an Instance of its own that a binding with `members`
 * cannot take when it is not an object (src/ssot/index.ts, validateTolerant): a fault of the element as well.
 */
const DECLARED_DIFFERENCES: DeclaredDifference[] = [
  {
    input: "captured:dsl-f768f8fc0421",
    side: "contract",
    position: "extensions/0",
    reason: "The element of the list that stands for the map `extensions` is an Instance of foo.log.contracts.agent.extension that cannot take the member of its name, so it is a fault of its own.",
  },
  ...versionDifferences(),
];

/**
 * The DSLs that have both a deprecated name of a member and its new name (`x-extensions` and `extensions`,
 * `x-extensions-strict` and `extensions_strict`). The Contracts read the deprecated names as the new names
 * (`compose.rename` of contracts/ssot.config.yaml), which rejects such a document (rename-conflict) before any Schema is
 * checked; zod read the document with the new name and accepted it (no row of a Schema in the baseline).
 */
const RENAME_CONFLICTS = ["captured:dsl-2da4980033e3", "captured:dsl-502205710dc7", "captured:dsl-cc632c9e5e29"];

/**
 * The version of the DSL is a member of the Schema of foo.log.contracts.agent.dsl, not a check of the reading of the file (docs/composition.md of
 * ssot-contracts): the loader before stopped at a DSL without the version 1 before zod read it (no row of a Schema in the
 * baseline), and the composition reads it, so that the Schemas report the version and every other fault of the document.
 */
function versionDifferences(): DeclaredDifference[] {
  const reason = "The loader before stopped at the version of the DSL before zod read the document; the version is a member of the Schema of foo.log.contracts.agent.dsl.";
  const faults: [input: string, positions: string[]][] = [
    ["captured:dsl-110cf169e3c0", ["version"]],
    ["captured:dsl-98fad4d0c2d8", ["", "agents"]],
    ["captured:dsl-ff0d988cefd9", ["version"]],
    ["fixtures/invalid/bad-type", ["version"]],
    ["fixtures/invalid/missing-version", ["", "agents"]],
    ["fixtures/invalid/wrong-version", ["version"]],
  ];
  return faults.flatMap(([input, positions]) => positions.map((position) => ({ input, side: "contract" as const, position, reason })));
}

describe("contracts: every Contract resolves", () => {
  const source = directorySource(ROOT);

  it("every contract resolves", () => {
    expect(contractIds().length).toBeGreaterThanOrEqual(23);
    for (const id of contractIds()) {
      const resolved = resolve(source, { contract: id });
      expect(resolved.id, id).toBe(id);
      expect(resolved.typeName.length, id).toBeGreaterThan(0);
    }
  }, 30_000);

  it("the binding of contracts/ names an existing Contract for every Instance", () => {
    const ids = new Set(contractIds());
    const bound = (parse(CONTRACTS["contracts/ssot.config.yaml"]) as { instances: { contract: string }[] }).instances.map((b) =>
      b.contract.split("@")[0],
    );
    for (const id of bound) expect(ids.has(id), id).toBe(true);
    // The Contracts that only declare a type (their Schemas are those the bound Contracts check, or those that the bound
    // Contracts extend: the members of a rule), the Contract of the files that a pointer Relation names (the CLI contract
    // and the component contract of a tool) and the Contracts of the values that a template gives the helpers of
    // renderers/template.yaml have no Instance.
    // 同期 operation に直接渡す入力も、ファイルから読み込む Instance を持たない。
    const unbound = [
      "foo.log.contracts.agent.binding-check",
      "foo.log.contracts.agent.binding-path",
      "foo.log.contracts.agent.cli-contract-slots",
      "foo.log.contracts.agent.component-contract-slots",
      "foo.log.contracts.agent.coverage",
      "foo.log.contracts.agent.extension-usage",
      "foo.log.contracts.agent.handoff-message",
      "foo.log.contracts.agent.interface-projection",
      "foo.log.contracts.agent.navigation-artifact",
      "foo.log.contracts.agent.navigation-operation",
      "foo.log.contracts.agent.navigation-routes",
      "foo.log.contracts.agent.navigation-tool",
      "foo.log.contracts.agent.payload-schema",
      "foo.log.contracts.agent.rule-fields",
      "foo.log.contracts.agent.workflow-step-types",
    ];
    expect([...ids].filter((id) => !bound.includes(id))).toEqual(unbound);
  });
});

interface Compared {
  input: string;
  zod: string[];
  contract: string[];
}

/** The bindings that extend another binding: the loader validates the merged binding. */
const mergedBindings = new Set<string>();

interface Document {
  kind: DocumentKind;
  value: unknown;
}

/** The document that the code under replacement validates for an input; null when the input fails before that. */
async function documentOf(input: Input): Promise<Document | null> {
  if (input.kind === "config" || input.kind === "binding") {
    let value: Record<string, unknown> | null;
    try {
      value = parse(readFileSync(join(ROOT, input.path), "utf8")) as Record<string, unknown> | null;
    } catch {
      return null; // the loader fails on the syntax before it reaches a Schema
    }
    // A binding that extends another is validated after the merge (the merge is not a Schema concern: later unit).
    if (input.kind === "binding" && typeof value?.["extends"] === "string") {
      mergedBindings.add(input.id);
      return null;
    }
    return { kind: input.kind, value };
  }
  try {
    const configPath = input.config ? join(ROOT, input.config) : undefined;
    const config = configPath ? await loadConfig(configPath) : null;
    if (input.kind === "team") {
      const team = config?.teams?.[input.team!];
      if (!team) return null;
      return { kind: "dsl", value: resolveDsl(team.dsl, team.vars).data };
    }
    return { kind: "dsl", value: resolveDsl(join(ROOT, input.path), config?.vars).data };
  } catch {
    return null;
  }
}

function commandOf(input: Input): string {
  return input.kind === "config" ? "config" : input.kind === "binding" ? "binding" : "validate";
}

function position(tokens: string[]): string {
  return elementOf(tokens).join("/");
}

function zodPositions(input: Input): string[] {
  const entry = baseline.entries.find((e) => e.input === input.id && e.command === commandOf(input))!;
  const rows = (entry.diagnostics ?? []).filter((d) => STRUCTURE_CODES.includes(d.code ?? ""));
  const positions = rows.map((d) => {
    const tokens = tokensOf(d.path);
    return position(d.message.endsWith("received undefined") ? tokens.slice(0, -1) : tokens);
  });
  return [...new Set(positions)].sort();
}

describe("contracts: the Contract accepts what zod accepts", () => {
  const results: Compared[] = [];
  const failedBefore: string[] = [];
  const renameConflicts: string[] = [];

  it("compares every input of the baseline", async () => {
    for (const input of listInputs()) {
      const document = await documentOf(input);
      if (!document) {
        failedBefore.push(input.id);
        continue;
      }
      if (RENAME_CONFLICTS.includes(input.id)) {
        expect(zodPositions(input), input.id).toEqual([]);
        await expect(violationsOf(document.kind, document.value), input.id).rejects.toMatchObject({
          errors: [expect.objectContaining({ code: "rename-conflict" })],
        });
        renameConflicts.push(input.id);
        continue;
      }
      const violations = (await violationsOf(document.kind, document.value)).filter((v) => v.kind === "schema");
      const contract = [...new Set(violations.map((v) => position(tokensOf(v.path))))].sort();
      results.push({ input: input.id, zod: zodPositions(input), contract });
    }
    expect(results.length).toBeGreaterThan(300);
    expect(renameConflicts.sort()).toEqual([...RENAME_CONFLICTS].sort());
  }, 600_000);

  it("an input that fails before the validation of the Schema has no row of a Schema in the baseline", () => {
    const inputs = new Map(listInputs().map((i) => [i.id, i]));
    for (const id of failedBefore) {
      if (mergedBindings.has(id)) continue;
      expect(zodPositions(inputs.get(id)!), id).toEqual([]);
    }
  });

  it("a document that zod accepts has no violation of a Schema", () => {
    const wrong = results
      .filter((r) => r.zod.length === 0 && r.contract.length > 0)
      .filter((r) => !DECLARED_DIFFERENCES.some((d) => d.input === r.input))
      .map((r) => `${r.input}: ${r.contract.join(", ")}`);
    expect(wrong).toEqual([]);
  });

  it("the elements that carry a violation are those that zod names, except the declared differences", () => {
    const actual = results
      .flatMap((r) => [
        ...r.contract.filter((p) => !r.zod.includes(p)).map((p) => `${r.input}|contract|${p}`),
        ...r.zod.filter((p) => !r.contract.includes(p)).map((p) => `${r.input}|zod|${p}`),
      ])
      .sort();
    expect(actual).toEqual(DECLARED_DIFFERENCES.map((d) => `${d.input}|${d.side}|${d.position}`).sort());
  });

  it("the comparison covers documents of every kind and the rejected ones", () => {
    const rejected = results.filter((r) => r.zod.length > 0);
    expect(rejected.length).toBeGreaterThan(10);
    expect(rejected.filter((r) => r.input.startsWith("captured:binding")).length).toBeGreaterThan(0);
    expect(results.filter((r) => r.input.startsWith("config:") || r.input.startsWith("captured:config")).length).toBeGreaterThan(0);
    expect(results.filter((r) => r.zod.length === 0 && r.input.startsWith("sample/")).length).toBeGreaterThan(0);
  });

  it("a document that breaks a Schema is rejected (negative control)", async () => {
    const valid = { version: 1, system: { id: "s", name: "S", default_workflow_order: [] }, agents: { a: { role_name: "A", purpose: "p" } } };
    expect((await violationsOf("dsl", valid)).filter((v) => v.kind === "schema")).toEqual([]);
    const broken = { ...valid, agents: { a: { role_name: "A" } } };
    const found = (await violationsOf("dsl", broken)).filter((v) => v.kind === "schema");
    expect(found.map((v) => position(tokensOf(v.path)))).toEqual(["agents/a"]);
    const unknown = { ...valid, agents: { a: { role_name: "A", purpose: "p", surprise: 1 } } };
    expect((await violationsOf("dsl", unknown)).filter((v) => v.kind === "schema").length).toBe(1);
    const extension = { ...valid, agents: { a: { role_name: "A", purpose: "p", "x-note": 1 } } };
    expect((await violationsOf("dsl", extension)).filter((v) => v.kind === "schema")).toEqual([]);
  });

  it("documentSource binds the Instances of the kind of the document only", () => {
    const bound = documentSource("config", {}).instances.map((b) => b.contract.id);
    expect(bound).toEqual(["foo.log.contracts.agent.config"]);
  });
});
