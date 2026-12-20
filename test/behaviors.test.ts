import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { compileBehaviors, directorySource } from "ssot-contracts";
import { contractTexts } from "../scripts/generate-embedded-assets.js";
import { SCOPE_NODE_TYPES } from "../src/context-types.js";

const CONTRACTS = contractTexts();

/**
 * The Behaviors of the Contracts (the invariants and the operations in contracts/) run from the modules that
 * `npm run behaviors:compile` generates (src/generated/behaviors/), so that a run needs neither `typescript` nor the
 * generator of behavior-contracts. The generated modules are those of the Contracts, every invariant says how its
 * violations become diagnostics, and the node types of the extensions are those of the scope of a declaration.
 */
const ROOT = join(__dirname, "..");

interface Behavior {
  kind: string;
  code?: string;
  modifiers?: string[];
  source?: string;
  sourceRef?: string;
}
interface Entry {
  commands?: string[];
  stage?: string;
  path: string;
}
interface ContractFile {
  id: string;
  extends?: string;
  schema?: { properties?: { scope?: { items?: { enum?: string[] } } } };
  behaviors?: Record<string, Behavior>;
  "x-diagnostics"?: { behaviors?: Record<string, Entry[]> };
}

const contracts = new Map(
  Object.entries(CONTRACTS)
    .filter(([path]) => path.endsWith(".contract.yaml"))
    .map(([, text]) => {
      const contract = parse(text) as ContractFile;
      return [contract.id, contract] as const;
    }),
);

/** The behaviors of a Contract and of its ancestors (a child's definition replaces the parent's). */
function behaviorsOf(contract: ContractFile): Record<string, Behavior> {
  const parent = contract.extends === undefined ? undefined : contracts.get(contract.extends.split("@")[0]);
  return { ...(parent === undefined ? {} : behaviorsOf(parent)), ...(contract.behaviors ?? {}) };
}

describe("behaviors: the generated modules are those of the Contracts", () => {
  it("src/generated/behaviors/ is what compile-behaviors generates from contracts/ (npm run behaviors:check)", async () => {
    // The bindings of contracts/ssot.config.yaml, as scripts/compile-behaviors.ts: the members they add are members of the types of the Behaviors.
    const source = directorySource(ROOT, { config: parse(CONTRACTS["contracts/ssot.config.yaml"]) as never });
    const { files } = await compileBehaviors(source, { out: "src/generated/behaviors", check: true });
    expect(files.filter((f) => f.status !== "unchanged")).toEqual([]);
    // One module for each Contract that has an invariant or an operation to run, and the index.
    const generated = readdirSync(join(ROOT, "src", "generated", "behaviors")).filter((f) => f.endsWith(".js") && f !== "index.js");
    expect(generated.length).toBeGreaterThanOrEqual(36);
    expect(readFileSync(join(ROOT, "src", "generated", "behaviors", "index.js"), "utf8")).toContain("compiledBehaviors");
  }, 120_000);
});

describe("behaviors: every invariant says what it reports", () => {
  const invariants = [...contracts.values()].flatMap((c) =>
    Object.entries(c.behaviors ?? {})
      .filter(([, b]) => b.kind === "invariant")
      .map(([name, b]) => ({ contract: c, name, behavior: b })),
  );

  it("has invariants", () => {
    expect(invariants.length).toBeGreaterThanOrEqual(30);
  });

  it.each(invariants.map((i) => [`${i.contract.id}.${i.name}`, i] as const))("%s has a code and an x-diagnostics entry with its stage and position", (_name, i) => {
    expect(i.behavior.code, "code").toMatch(/^[a-z][a-z0-9-]+$/);
    const entries = i.contract["x-diagnostics"]?.behaviors?.[i.name];
    expect(entries, "x-diagnostics.behaviors").toBeDefined();
    expect(entries!.length).toBeGreaterThan(0);
    for (const entry of entries!) {
      expect(["schema", "reference", "lint"]).toContain(entry.stage ?? "reference");
      expect(entry.path).toMatch(/^(as-is|array|parent:\d+|append:.+)$/);
      if ((entry.stage ?? "reference") === "reference") expect(entry.commands!.length, "commands").toBeGreaterThan(0);
      else expect(entry.commands, "commands").toBeUndefined();
    }
  });

  it("x-diagnostics.behaviors names only invariants of its Contract", () => {
    for (const contract of contracts.values()) {
      const defined = behaviorsOf(contract);
      for (const name of Object.keys(contract["x-diagnostics"]?.behaviors ?? {})) {
        expect(defined[name]?.kind, `${contract.id} ${name}`).toBe("invariant");
      }
    }
  });
});

describe("behaviors: the node types of the extensions are the node types of the scope of a declaration", () => {
  const nodeTypeOf = (contract: ContractFile): string | undefined => {
    const source = behaviorsOf(contract)["nodeType"]?.source;
    return source === undefined ? undefined : /return "([a-z_]+)"/.exec(source)?.[1];
  };

  it("each node type has one Contract that hosts it (the element) and one that carries its members", () => {
    const hosts = [...contracts.values()].filter((c) => c.behaviors?.["requiredExtensionsPresent"] !== undefined);
    const usages = [...contracts.values()].filter((c) => c.extends?.startsWith("agent.extension-usage@"));
    expect(hosts.map(nodeTypeOf).sort()).toEqual([...SCOPE_NODE_TYPES].sort());
    expect(usages.map(nodeTypeOf).sort()).toEqual([...SCOPE_NODE_TYPES].sort());
  });

  it("the scope of a declaration (agent.extension) names these node types, and each node type of the scope is the `nodeType` of the Contracts", () => {
    const scope = contracts.get("agent.extension")?.schema?.properties?.scope?.items?.enum;
    expect([...(scope ?? [])].sort()).toEqual([...SCOPE_NODE_TYPES].sort());
  });

  it("every Contract of a node type that the usage Contracts name is bound in contracts/ssot.config.yaml to the `x-*` members of its elements", () => {
    const config = parse(CONTRACTS["contracts/ssot.config.yaml"]) as { instances: { contract: string; select?: string }[] };
    const selects = config.instances.filter((b) => b.contract.startsWith("agent.extension-usage-"));
    // One binding of each node type, and a second one of the node type rule: the rules of an agent and the rules of the team (the rules section).
    expect(new Set(selects.map((b) => b.contract)).size).toBe(SCOPE_NODE_TYPES.length);
    expect(selects).toHaveLength(SCOPE_NODE_TYPES.length + 1);
    expect(selects.filter((b) => b.contract === "agent.extension-usage-rule@1.0.0").map((b) => b.select)).toEqual(["/agents/*/rules/*/x-*", "/rules/*/x-*"]);
    for (const binding of selects) expect(binding.select, binding.contract).toMatch(/\/x-\*$/);
  });
});
