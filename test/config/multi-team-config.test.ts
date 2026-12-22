import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { writeFileSync, mkdirSync, rmSync } from "node:fs";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { AgentContractsConfigSchema } from "../support/contract-schemas.js";
import { loadConfig } from "../../src/ssot/config.js";
import { contractTexts } from "../support/contract-texts.js";
import { parse } from "yaml";

const CONTRACTS = contractTexts();

// Test schema validation
describe("AgentContractsConfigSchema multi-team", () => {
  it("accepts single-team config (backward compatible)", async () => {
    const result = await AgentContractsConfigSchema.safeParse({
      dsl: "./agent-contracts.yaml",
    });
    expect(result.success).toBe(true);
  });

  it("accepts multi-team config with _defaults", async () => {
    const result = await AgentContractsConfigSchema.safeParse({
      teams: {
        _defaults: {
          bindings: ["./bindings/common.yaml"],
          vars: { language: "TypeScript" },
          active_guardrail_policy: "default-enforcement",
        },
        backend: {
          dsl: "./teams/backend/agent-contracts.yaml",
          interface_output: "./teams/backend/team-interface.yaml",
          bindings: ["./teams/backend/bindings/obs.yaml"],
          vars: { team_name: "backend" },
        },
        qa: {
          dsl: "./teams/qa/agent-contracts.yaml",
        },
      },
    });
    expect(result.success).toBe(true);
  });

  it("accepts multi-team config without _defaults", async () => {
    const result = await AgentContractsConfigSchema.safeParse({
      teams: {
        backend: { dsl: "./backend.yaml" },
        qa: { dsl: "./qa.yaml" },
      },
    });
    expect(result.success).toBe(true);
  });

  it("rejects config with both dsl and teams", async () => {
    const result = await AgentContractsConfigSchema.safeParse({
      dsl: "./agent-contracts.yaml",
      teams: { backend: { dsl: "./backend.yaml" } },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(
        result.error.issues.some((i) => i.message.includes("mutually exclusive")),
      ).toBe(true);
    }
  });

  it("rejects config with neither dsl nor teams", async () => {
    const result = await AgentContractsConfigSchema.safeParse({
      bindings: ["./something.yaml"],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(
        result.error.issues.some((i) =>
          i.message.includes("Either dsl or teams"),
        ),
      ).toBe(true);
    }
  });

  it("rejects team without dsl", async () => {
    const result = await AgentContractsConfigSchema.safeParse({
      teams: {
        backend: { bindings: ["./b.yaml"] },
      },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(
        result.error.issues.some((i) =>
          i.message.includes('Team "backend" must specify dsl'),
        ),
      ).toBe(true);
    }
  });

  it("allows _defaults without dsl", async () => {
    const result = await AgentContractsConfigSchema.safeParse({
      teams: {
        _defaults: { bindings: ["./common.yaml"] },
        backend: { dsl: "./backend.yaml" },
      },
    });
    expect(result.success).toBe(true);
  });
});

// Test loader with file fixtures
describe("loadConfig multi-team", () => {
  const fixtureDir = join(tmpdir(), "agc-multi-team-fixtures");

  beforeAll(() => {
    mkdirSync(resolve(fixtureDir, "teams/backend/bindings"), { recursive: true });
    mkdirSync(resolve(fixtureDir, "teams/qa"), { recursive: true });
    mkdirSync(resolve(fixtureDir, "bindings"), { recursive: true });

    const minimalDsl = `version: 1
system:
  id: test-team
  name: Test Team
  default_workflow_order:
    - analyze
`;
    writeFileSync(resolve(fixtureDir, "teams/backend/agent-contracts.yaml"), minimalDsl);
    writeFileSync(resolve(fixtureDir, "teams/qa/agent-contracts.yaml"), minimalDsl);

    writeFileSync(resolve(fixtureDir, "bindings/common.yaml"), "software: {}\n");
    writeFileSync(
      resolve(fixtureDir, "teams/backend/bindings/obs.yaml"),
      "software: {}\n",
    );

    const mergeTestConfig = `
teams:
  _defaults:
    bindings:
      - ./bindings/common.yaml
    vars:
      language: TypeScript
      mode: production
    paths:
      cursor_root: .cursor
      output_dir: ./out
    active_guardrail_policy: default-enforcement
  backend:
    dsl: ./teams/backend/agent-contracts.yaml
    bindings:
      - ./teams/backend/bindings/obs.yaml
    vars:
      mode: development
      team_name: backend
    paths:
      output_dir: ./backend-out
    active_guardrail_policy: strict-enforcement
`;
    writeFileSync(resolve(fixtureDir, "merge-test.config.yaml"), mergeTestConfig);

    const configContent = `
teams:
  _defaults:
    bindings:
      - ./bindings/common.yaml
    vars:
      language: TypeScript
    paths:
      cursor_root: .cursor
    active_guardrail_policy: default-enforcement
  backend:
    dsl: ./teams/backend/agent-contracts.yaml
    interface_output: ./teams/backend/team-interface.yaml
    vars:
      team_name: backend
  qa:
    dsl: ./teams/qa/agent-contracts.yaml
    vars:
      team_name: qa
`;
    writeFileSync(resolve(fixtureDir, "agent-contracts.config.yaml"), configContent);

    writeFileSync(
      resolve(fixtureDir, "single-team.config.yaml"),
      `dsl: ./teams/backend/agent-contracts.yaml\n`,
    );
  });

  afterAll(() => {
    rmSync(fixtureDir, { recursive: true, force: true });
  });

  it("loads multi-team config with resolved team configs", async () => {
    const config = await loadConfig(resolve(fixtureDir, "agent-contracts.config.yaml"));
    expect(config).not.toBeNull();
    expect(config!.teams).toBeDefined();
    expect(Object.keys(config!.teams!)).toEqual(["backend", "qa"]);

    const backend = config!.teams!.backend;
    expect(backend.dsl).toContain("teams/backend/agent-contracts.yaml");
    expect(backend.vars).toEqual({ language: "TypeScript", team_name: "backend" });
    expect(backend.bindings).toHaveLength(1);
    expect(backend.bindings[0]).toContain("bindings/common.yaml");
    expect(backend.activeGuardrailPolicy).toBe("default-enforcement");
    expect(backend.interfaceOutput).toContain("teams/backend/team-interface.yaml");
    expect(backend.paths).toEqual({ cursor_root: ".cursor" });

    const qa = config!.teams!.qa;
    expect(qa.dsl).toContain("teams/qa/agent-contracts.yaml");
    expect(qa.vars).toEqual({ language: "TypeScript", team_name: "qa" });
    expect(qa.activeGuardrailPolicy).toBe("default-enforcement");
    expect(qa.interfaceOutput).toBeUndefined();
  });

  it("loads single-team config without teams field (backward compatible)", async () => {
    const config = await loadConfig(resolve(fixtureDir, "single-team.config.yaml"));
    expect(config).not.toBeNull();
    expect(config!.teams).toBeUndefined();
    expect(config!.dsl).toContain("teams/backend/agent-contracts.yaml");
  });

  it("multi-team config has dsl as empty string", async () => {
    const config = await loadConfig(resolve(fixtureDir, "agent-contracts.config.yaml"));
    expect(config).not.toBeNull();
    expect(config!.dsl).toBe("");
  });

  it("prepends _defaults bindings before team bindings", async () => {
    const config = await loadConfig(resolve(fixtureDir, "merge-test.config.yaml"));
    const backend = config!.teams!.backend;
    expect(backend.bindings).toHaveLength(2);
    expect(backend.bindings[0]).toContain("bindings/common.yaml");
    expect(backend.bindings[1]).toContain("teams/backend/bindings/obs.yaml");
  });

  it("team vars override _defaults vars (shallow merge)", async () => {
    const config = await loadConfig(resolve(fixtureDir, "merge-test.config.yaml"));
    const backend = config!.teams!.backend;
    expect(backend.vars).toEqual({
      language: "TypeScript",
      mode: "development",
      team_name: "backend",
    });
  });

  it("team paths override _defaults paths (shallow merge)", async () => {
    const config = await loadConfig(resolve(fixtureDir, "merge-test.config.yaml"));
    const backend = config!.teams!.backend;
    expect(backend.paths).toEqual({
      cursor_root: ".cursor",
      output_dir: "./backend-out",
    });
  });

  it("team active_guardrail_policy overrides _defaults", async () => {
    const config = await loadConfig(resolve(fixtureDir, "merge-test.config.yaml"));
    const backend = config!.teams!.backend;
    expect(backend.activeGuardrailPolicy).toBe("strict-enforcement");
  });
});

// The render targets of each team (teams.<id>.renders): resolved once, by resolveTeamConfigs (src/ssot/config.ts).
describe("loadConfig multi-team: the render targets of each team", () => {
  const dir = join(tmpdir(), "agc-multi-team-renders");
  const configOf = (name: string, text: string): string => {
    writeFileSync(join(dir, name), text);
    return join(dir, name);
  };
  const outputs = (renders: { output: string }[]): string[] => renders.map((r) => r.output.slice(dir.length + 1));
  const GLOBAL = "renders:\n  - { template: ./t.hbs, context: system, output: \"./out/global-{system.id}.md\" }\n";

  beforeAll(() => {
    mkdirSync(dir, { recursive: true });
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("a team without renders, of its own or of _defaults, has the renders of the configuration as a whole", async () => {
    const config = await loadConfig(configOf("fallback.yaml", `${GLOBAL}teams:\n  _defaults:\n    vars: { language: ts }\n  a:\n    dsl: ./a.yaml\n  b:\n    dsl: ./b.yaml\n`));
    expect(outputs(config!.teams!.a.renders)).toEqual(["out/global-{system.id}.md"]);
    expect(config!.teams!.b.renders).toEqual(config!.renders);
    expect(config!.teams!.a.renders[0]!.template).toBe(join(dir, "t.hbs"));
  });

  it("the renders of _defaults come before those of the team (concat), and a team with renders has no renders of the configuration as a whole", async () => {
    const config = await loadConfig(configOf("concat.yaml", [
      GLOBAL,
      "teams:",
      "  _defaults:",
      "    renders:",
      "      - { template: ./common.hbs, context: system, output: \"./out/{system.id}/common.md\" }",
      "  a:",
      "    dsl: ./a.yaml",
      "    renders:",
      "      - { template: ./a.hbs, context: navigation_index, output: ./out/a/index.md }",
      "  b:",
      "    dsl: ./b.yaml",
      "",
    ].join("\n")));
    expect(outputs(config!.teams!.a.renders)).toEqual(["out/{system.id}/common.md", "out/a/index.md"]);
    expect(config!.teams!.a.renders.map((r) => r.context)).toEqual(["system", "navigation_index"]);
    expect(outputs(config!.teams!.b.renders)).toEqual(["out/{system.id}/common.md"]);
    expect(outputs(config!.renders)).toEqual(["out/global-{system.id}.md"]);
  });

  it("renders: [] of a team renders nothing for it when _defaults has no renders", async () => {
    const config = await loadConfig(configOf("empty.yaml", `${GLOBAL}teams:\n  a:\n    dsl: ./a.yaml\n    renders: []\n  b:\n    dsl: ./b.yaml\n`));
    expect(config!.teams!.a.renders).toEqual([]);
    expect(outputs(config!.teams!.b.renders)).toEqual(["out/global-{system.id}.md"]);
  });

  it("a render target of a team is checked as one of the configuration as a whole (include and exclude together, a context that is not one)", async () => {
    await expect(loadConfig(configOf("both.yaml", "teams:\n  a:\n    dsl: ./a.yaml\n    renders:\n      - { template: ./t.hbs, context: agent, output: ./o.md, include: [x], exclude: [y] }\n"))).rejects.toThrow(/Invalid config/);
    await expect(loadConfig(configOf("context.yaml", "teams:\n  _defaults:\n    renders:\n      - { template: ./t.hbs, context: nothing, output: ./o.md }\n  a:\n    dsl: ./a.yaml\n"))).rejects.toThrow(/Invalid config/);
  });

  it("the Schema of a render target is common.yaml#/$defs/RenderTarget, which the renders of the configuration and of a team name (no copy, and no default for a team)", () => {
    const common = parse(CONTRACTS["contracts/common.yaml"]!) as { $defs: Record<string, { properties?: Record<string, unknown> }> };
    expect(common.$defs["TeamConfig"]!.properties!["renders"]).toEqual({ type: "array", items: { $ref: "#/$defs/RenderTarget" } });
    const config = parse(CONTRACTS["contracts/config.contract.yaml"]!) as { schema: { properties: Record<string, unknown> } };
    expect(config.schema.properties["renders"]).toEqual({ type: "array", default: [], items: { $ref: "common.yaml#/$defs/RenderTarget" } });
    // The members of a render target of the configuration are declared once (the renders of a binding file, foo.log.contracts.agent.binding, are another Schema).
    const declaring = ["contracts/common.yaml", "contracts/config.contract.yaml"].filter((path) => /^\s+skip_empty: \{ type: boolean \}/m.test(CONTRACTS[path]!));
    expect(declaring).toEqual(["contracts/common.yaml"]);
  });
});
