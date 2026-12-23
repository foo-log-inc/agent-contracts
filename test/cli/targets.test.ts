/** The targets a command runs over: what check diagnoses, what a named file, team, binding or include selects, and what --check writes. */
import { describe, expect, it } from "vitest";
import { binding, GUARDRAIL_CONFIG, GUARDRAIL_DSL, project } from "../support/cli-project.js";

const output = { o: { target: "out/x.json", mode: "patch", inline_template: `{"a": 1}` } };

describe("check: the diagnostics of generate guardrails", () => {
  const files = { "dsl.yaml": GUARDRAIL_DSL, "a.yaml": binding("app", "g1", output) };

  it("fails on an active_guardrail_policy that the DSL does not have", async () => {
    const p = await project({ ...files, "agent-contracts.config.yaml": "dsl: ./dsl.yaml\nbindings: [./a.yaml]\nactive_guardrail_policy: typo\n" });

    const result = await p.run("check");

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(`"typo" not found`);
  });

  it("fails on a patch target that generate cannot read, and writes nothing", async () => {
    const p = await project({ ...files, "agent-contracts.config.yaml": GUARDRAIL_CONFIG, "out/x.json": "{ // note\n}\n" });

    const result = await p.run("check");

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("x.json");
    expect(await p.read("out/x.json")).toBe("{ // note\n}\n");
  });

  it("diagnoses no guardrail generation for bindings without an active_guardrail_policy", async () => {
    const p = await project({ ...files, "agent-contracts.config.yaml": "dsl: ./dsl.yaml\nbindings: [./a.yaml]\n" });

    const result = await p.run("check");

    expect(result.exitCode).toBe(0);
    expect(result.stderr).not.toContain("active_guardrail_policy");
    expect(p.exists("out/x.json")).toBe(false);
  });
});

const TEAMS = {
  "agent-contracts.config.yaml": `teams:
  one:
    dsl: ./one.yaml
    bindings: [./a.yaml]
    vars: { name: One }
    active_guardrail_policy: default
  two:
    dsl: ./two.yaml
`,
  "one.yaml": GUARDRAIL_DSL.replace("name: Sys", "name: ${vars.name}"),
  "two.yaml": GUARDRAIL_DSL.replace("  dev:\n", "  ops:\n"),
  "a.yaml": binding("app", "g1", output),
  "broken.yaml": "version: 1\n",
};

describe("a DSL file argument with a configuration of several teams", () => {
  it("validates the file the argument names", async () => {
    const p = await project(TEAMS);

    const result = await p.run("validate", "broken.yaml");

    expect(result.exitCode).toBe(1);
    expect(result.stdout).not.toContain("Team:");
  });

  it("runs the team whose DSL the argument names with the values of the team", async () => {
    const p = await project(TEAMS);

    const result = await p.run("resolve", "one.yaml");

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("name: One");
    expect(result.stdout).not.toContain("ops:");
  });

  it("is an error when --team names a team of another DSL file", async () => {
    const p = await project(TEAMS);

    const result = await p.run("validate", "one.yaml", "--team", "two");

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("two");
  });
});

describe("a name that selects nothing", () => {
  const single = { "dsl.yaml": GUARDRAIL_DSL, "a.yaml": binding("app", "g1", output), "t.hbs": "{{agent.id}}\n" };
  const renders = (include: string) => `${GUARDRAIL_CONFIG}renders:\n  - { context: agent, template: ./t.hbs, output: "./out/{agent.id}.md", include: [${include}] }\n`;

  it.each([["generate"], ["check"]])("is an error in include (%s)", async (command) => {
    const p = await project({ ...single, "agent-contracts.config.yaml": renders("typo") });

    const result = await p.run(command);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("typo");
  });

  it("accepts an include name that only another team has", async () => {
    const p = await project({
      ...TEAMS,
      "agent-contracts.config.yaml": `${TEAMS["agent-contracts.config.yaml"]}renders:\n  - { context: agent, template: ./t.hbs, output: "./out/{agent.id}.md", include: [dev, ops] }\n`,
      "t.hbs": "{{agent.id}}\n",
    });

    expect((await p.run("generate", "templates")).exitCode).toBe(0);
    expect((await p.run("generate", "templates", "--team", "two")).exitCode).toBe(0);
  });

  it("is an error in --binding, before anything is written", async () => {
    const p = await project({ ...single, "agent-contracts.config.yaml": renders("dev") });

    const result = await p.run("generate", "--binding", "nope");

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("nope");
    expect(p.exists("out/dev.md")).toBe(false);
  });

  it("is an error in --team with a configuration without teams", async () => {
    const p = await project({ ...single, "agent-contracts.config.yaml": GUARDRAIL_CONFIG });

    const result = await p.run("validate", "--team", "nosuch");

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("nosuch");
  });
});

const INTERFACE_DSL = `${GUARDRAIL_DSL}team_interface:
  version: 1
  description: interface
`;

describe("generate --check and the interface file", () => {
  it("writes no file", async () => {
    const p = await project({ "dsl.yaml": INTERFACE_DSL, "a.yaml": binding("app", "g1", output), "agent-contracts.config.yaml": GUARDRAIL_CONFIG });

    const result = await p.run("generate", "--check");

    expect(result.exitCode).toBe(0);
    expect(p.exists("team-interface.yaml")).toBe(false);
    expect(p.exists("out/x.json")).toBe(false);
  });

  it("writes the interface where check reads it", async () => {
    const p = await project({ "sub/dsl.yaml": INTERFACE_DSL, "sub/c.yaml": "dsl: ./dsl.yaml\n" });

    expect((await p.run("generate", "interface", "-c", "sub/c.yaml")).exitCode).toBe(0);

    expect(p.exists("sub/team-interface.yaml")).toBe(true);
    expect(p.exists("team-interface.yaml")).toBe(false);
  });
});
