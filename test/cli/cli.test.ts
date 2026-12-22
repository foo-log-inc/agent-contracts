import { resolve, join, relative } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { rmSync, existsSync, writeFileSync, mkdirSync, cpSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { parse } from "yaml";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

const exec = promisify(execFile);
const fixturesDir = resolve(import.meta.dirname, "../fixtures");
const cliPath = resolve(import.meta.dirname, "../../dist/cli.js");
const outputDir = join(tmpdir(), "agc-cli-output");
const bindingsOutputDir = join(tmpdir(), "agc-cli-output-bindings");

const minimalYaml = join(fixturesDir, "minimal/agent-contracts.yaml");
const renderConfig = join(tmpdir(), "agc-cli-render.config.yaml");
const bindingsRenderConfig = join(tmpdir(), "agc-cli-bindings-render.config.yaml");

async function run(
  args: string[],
  options?: { cwd?: string },
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  try {
    const { stdout, stderr } = await exec("node", [cliPath, ...args], {
      timeout: 10000,
      cwd: options?.cwd,
    });
    return { stdout, stderr, exitCode: 0 };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; code?: number };
    return {
      stdout: e.stdout ?? "",
      stderr: e.stderr ?? "",
      exitCode: e.code ?? 1,
    };
  }
}

beforeAll(() => {
  writeFileSync(renderConfig, [
    `dsl: ${join(fixturesDir, "minimal/agent-contracts.yaml")}`,
    "renders:",
    `  - template: ${join(fixturesDir, "templates/agent-prompt.md.hbs")}`,
    "    context: agent",
    `    output: ${join(outputDir, "{agent.id}.md")}`,
    `  - template: ${join(fixturesDir, "templates/overview.md.hbs")}`,
    "    context: system",
    `    output: ${join(outputDir, "overview.md")}`,
  ].join("\n"));
  writeFileSync(bindingsRenderConfig, [
    `dsl: ${join(fixturesDir, "with-bindings/agent-contracts.yaml")}`,
    "bindings:",
    `  - ${join(fixturesDir, "with-bindings/binding.yaml")}`,
    "renders:",
    `  - template: ${join(fixturesDir, "with-bindings/overview-with-bindings.md.hbs")}`,
    "    context: system",
    `    output: ${join(bindingsOutputDir, "overview.md")}`,
  ].join("\n"));
});

afterAll(() => {
  if (existsSync(outputDir)) rmSync(outputDir, { recursive: true, force: true });
  if (existsSync(bindingsOutputDir)) rmSync(bindingsOutputDir, { recursive: true, force: true });
  rmSync(renderConfig, { force: true });
  rmSync(bindingsRenderConfig, { force: true });
});

describe("agent-contracts resolve", () => {
  it("outputs resolved YAML to stdout", async () => {
    const { stdout, exitCode } = await run(["resolve", minimalYaml]);
    expect(exitCode).toBe(0);
    expect(stdout).toContain("minimal-system");
  });

  it("outputs JSON with --format json", async () => {
    const { stdout, exitCode } = await run([
      "resolve", minimalYaml, "--format", "json",
    ]);
    expect(exitCode).toBe(0);
    const data = JSON.parse(stdout);
    expect(data.system.id).toBe("minimal-system");
  });

  it("exits 2 (invalid arguments) on non-existent file", async () => {
    const { exitCode, stderr } = await run(["resolve", "/tmp/nonexistent.yaml"]);
    expect(exitCode).toBe(2);
    expect(stderr).toBe("error: argument 'dir' is invalid. It must name a file that exists.\n");
  });

  it("--expand-defaults fills Zod default values", async () => {
    const { stdout, exitCode } = await run([
      "resolve", minimalYaml, "--expand-defaults", "--format", "json",
    ]);
    expect(exitCode).toBe(0);
    const data = JSON.parse(stdout);
    expect(data.policies).toEqual({});
    expect(data.guardrails).toEqual({});
    expect(data.guardrail_policies).toEqual({});
    const agent = data.agents?.implementer;
    expect(agent).toBeDefined();
    expect(agent.can_perform_validations).toEqual([]);
  });
});

describe("agent-contracts validate", () => {
  it("exits 0 on valid minimal fixture", async () => {
    const { exitCode, stdout } = await run(["validate", minimalYaml]);
    expect(exitCode).toBe(0);
    expect(stdout).toContain("passed");
  });

  it("exits 1 on invalid fixture (bad version)", async () => {
    const { exitCode, stderr } = await run([
      "validate",
      join(fixturesDir, "invalid/wrong-version.yaml"),
    ]);
    expect(exitCode).toBe(1);
    expect(stderr.length).toBeGreaterThan(0);
  });

  it("--quiet suppresses success output", async () => {
    const { exitCode, stdout } = await run([
      "validate", minimalYaml, "--quiet",
    ]);
    expect(exitCode).toBe(0);
    expect(stdout).toBe("");
  });

  it("--format json outputs JSON diagnostics on error", async () => {
    const { exitCode, stderr } = await run([
      "validate",
      join(fixturesDir, "invalid/missing-required.yaml"),
      "--format", "json",
    ]);
    expect(exitCode).toBe(1);
    const cleaned = stderr.split("\n")
      .filter(l => !l.startsWith("(node:") && !l.startsWith("(Use "))
      .join("\n");
    const diags = JSON.parse(cleaned.trim());
    expect(Array.isArray(diags)).toBe(true);
    expect(diags.length).toBeGreaterThan(0);
  });
});

describe("agent-contracts lint", () => {
  it("exits 0 on minimal fixture", async () => {
    const { exitCode } = await run(["lint", minimalYaml]);
    expect(exitCode).toBe(0);
  });
});

describe("agent-contracts render", () => {
  it("generates rendered files", async () => {
    const { exitCode, stdout } = await run([
      "render", "--config", renderConfig,
    ]);
    expect(exitCode).toBe(0);
    expect(stdout).toContain("Rendered");
    expect(existsSync(outputDir)).toBe(true);
  });

  it("--check exits 0 when files are up to date", async () => {
    await run(["render", "--config", renderConfig]);
    const { exitCode, stdout } = await run([
      "render", "--config", renderConfig, "--check",
    ]);
    expect(exitCode).toBe(0);
    expect(stdout).toContain("No drift");
  });

  it("--check exits 1 when files are missing", async () => {
    const emptyConfigPath = join(tmpdir(), "agc-empty-config.yaml");
    writeFileSync(emptyConfigPath, `dsl: ${minimalYaml}\nrenders:\n  - template: ${join(fixturesDir, "templates/agent-prompt.md.hbs")}\n    context: agent\n    output: ${join(tmpdir(), "agc-nonexistent/{agent.id}.md")}\n`);
    try {
      const { exitCode, stderr } = await run([
        "render", "--config", emptyConfigPath, "--check",
      ]);
      expect(exitCode).toBe(1);
      expect(stderr).toContain("Drift");
    } finally {
      rmSync(emptyConfigPath, { force: true });
    }
  });

  it("exits 1 without config", async () => {
    const { tmpdir } = await import("node:os");
    const { exitCode, stderr } = await run(["render"], { cwd: tmpdir() });
    expect(exitCode).toBe(1);
    expect(stderr).toContain("not found");
  });
});

describe("agent-contracts check", () => {
  it("runs full pipeline and exits 0 on valid fixture", async () => {
    await run(["render", "--config", renderConfig]);
    const { exitCode, stdout } = await run(["check", "--config", renderConfig]);
    expect(exitCode).toBe(0);
    expect(stdout).toContain("passed");
  });

  it("passes with bindings (no false drift)", async () => {
    await run(["render", "--config", bindingsRenderConfig]);
    const { exitCode, stdout } = await run(["check", "--config", bindingsRenderConfig]);
    expect(exitCode).toBe(0);
    expect(stdout).toContain("passed");
  });
});

describe("agent-contracts navigation-index", () => {
  it("outputs JSON navigation index", async () => {
    const { stdout, exitCode } = await run([
      "navigation-index", minimalYaml, "--format", "json",
    ]);
    expect(exitCode).toBe(0);
    const data = JSON.parse(stdout);
    expect(data.version).toBe("1.0.0");
    expect(data.system.id).toBe("minimal-system");
    expect(data.artifacts.codebase).toBeDefined();
    expect(data.artifacts.codebase.id).toBe("codebase");
  });

  it("filters by --artifact", async () => {
    const { stdout, exitCode } = await run([
      "navigation-index", minimalYaml, "--format", "json", "--artifact", "codebase",
    ]);
    expect(exitCode).toBe(0);
    const data = JSON.parse(stdout);
    expect(Object.keys(data.artifacts)).toEqual(["codebase"]);
  });
});

describe("agent-contracts audit", () => {
  // The mock adapter of agent-contracts-runtime (the default adapter) answers without an LLM; the tests read the
  // format of the report, not its findings.
  const auditConfig = join(tmpdir(), "agc-cli-audit.config.yaml");

  beforeAll(() => {
    writeFileSync(auditConfig, `dsl: ${minimalYaml}\n`);
  });

  afterAll(() => {
    rmSync(auditConfig, { force: true });
  });

  it("has no --scope option", async () => {
    const { stderr, exitCode } = await run(["audit", "dsl", "--scope", "agents:architect", "--config", auditConfig]);
    expect(exitCode).not.toBe(0);
    expect(stderr).toContain("unknown option");
  });

  it("--format json writes the report as JSON (--format is the alias of --report-format)", async () => {
    const { stdout } = await run(["audit", "dsl", "--format", "json", "--config", auditConfig]);
    expect(JSON.parse(stdout)).toMatchObject({ audit_type: "dsl" });
  });

  it("--report-format takes precedence over --format", async () => {
    const { stdout } = await run(["audit", "dsl", "--format", "json", "--report-format", "text", "--config", auditConfig]);
    expect(stdout).toContain("=== Audit: dsl");
  });

  it("writes the report as text when neither option is given", async () => {
    const { stdout } = await run(["audit", "dsl", "--config", auditConfig]);
    expect(stdout).toContain("=== Audit: dsl");
  });
});

describe("check, navigation-index and artifact-coverage check a single DSL and the teams of a multi-team configuration alike", () => {
  const dir = join(tmpdir(), "agc-cli-teams");
  /** A configuration of `shape` whose one DSL (the team `team` of a multi-team configuration) is `dsl`. */
  const configOf = (shape: "single" | "multi", team: string, dsl: string, interfaceOutput?: string): string =>
    shape === "single"
      ? `dsl: ${dsl}\n`
      : `teams:\n  ${team}:\n    dsl: ${dsl}\n${interfaceOutput ? `    interface_output: ${interfaceOutput}\n` : ""}`;

  beforeAll(() => {
    mkdirSync(dir, { recursive: true });
    // provider: a team interface whose file (team-interface.yaml of the configuration's directory) is stale.
    writeFileSync(join(dir, "provider.yaml"), `extends: ${minimalYaml}\nteam_interface:\n  version: 1\n  exposes:\n    artifacts:\n      - codebase\n`);
    writeFileSync(join(dir, "team-interface.yaml"), "version: 1\nstale: true\n");
    // consumer: an import whose interface file does not exist.
    writeFileSync(join(dir, "consumer.yaml"), `extends: ${minimalYaml}\nimports:\n  provider:\n    interface: ./provider-interface.yaml\n    version: ">=1"\n`);
    for (const shape of ["single", "multi"] as const) {
      writeFileSync(join(dir, `provider-${shape}.config.yaml`), configOf(shape, "provider", "./provider.yaml", "./team-interface.yaml"));
      writeFileSync(join(dir, `consumer-${shape}.config.yaml`), configOf(shape, "consumer", "./consumer.yaml"));
      writeFileSync(join(dir, `invalid-${shape}.config.yaml`), configOf(shape, "invalid", join(fixturesDir, "invalid/wrong-version.yaml")));
    }
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  for (const shape of ["single", "multi"] as const) {
    it(`check reports the drift of the team interface file (${shape})`, async () => {
      const { exitCode, stderr } = await run(["check", "--config", join(dir, `provider-${shape}.config.yaml`)]);
      expect(stderr).toMatch(/Drift detected.* in team-interface\.yaml/);
      expect(exitCode).toBe(1);
    });

    it(`check reports an import whose interface file does not exist (${shape})`, async () => {
      const { exitCode, stderr } = await run(["check", "--config", join(dir, `consumer-${shape}.config.yaml`)]);
      expect(stderr).toContain(`imports "provider" but interface file not found: ${join(dir, "provider-interface.yaml")}`);
      expect(exitCode).toBe(1);
    });

    it(`navigation-index writes the issues of a DSL that fails the checks, and no other error (${shape})`, async () => {
      const { exitCode, stderr } = await run(["navigation-index", "--config", join(dir, `invalid-${shape}.config.yaml`)]);
      expect(stderr).toContain("Schema validation failed:\n  version:");
      expect(stderr).not.toContain("Error:");
      expect(exitCode).toBe(1);
    });

    it(`artifact-coverage writes the issues of a DSL that fails the checks, and no other error (${shape})`, async () => {
      const { exitCode, stderr } = await run(["artifact-coverage", "--config", join(dir, `invalid-${shape}.config.yaml`)]);
      expect(stderr).toContain("Schema validation failed:\n  version:");
      expect(stderr).not.toContain("Error:");
      expect(exitCode).toBe(1);
    });
  }
});

describe("artifact-coverage takes a percentage for --min-coverage, for a single DSL and the teams of a multi-team configuration alike", () => {
  const dir = join(tmpdir(), "agc-cli-min-coverage");

  beforeAll(() => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "single.config.yaml"), `dsl: ${minimalYaml}\n`);
    writeFileSync(join(dir, "multi.config.yaml"), `teams:\n  minimal:\n    dsl: ${minimalYaml}\n`);
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  for (const shape of ["single", "multi"] as const) {
    const coverage = ["artifact-coverage", "--config", join(dir, `${shape}.config.yaml`)];

    for (const [value, expected] of [
      ["abc", "Expected a number."],
      ["12abc", "Expected a number."],
      ["-1", "Expected at least 0."],
      ["150", "Expected at most 100."],
    ]) {
      it(`rejects --min-coverage ${value} as an invalid argument before measuring (${shape})`, async () => {
        const { exitCode, stdout, stderr } = await run([...coverage, "--min-coverage", value]);
        expect(stderr).toContain(`error: option '--min-coverage <number>' argument is invalid. ${expected}`);
        expect(stdout).toBe("");
        expect(exitCode).toBe(2);
      });
    }

    for (const value of ["0", "50.5", "100"]) {
      it(`fails when the coverage is below --min-coverage ${value}, and passes otherwise (${shape})`, async () => {
        const report = JSON.parse((await run([...coverage, "--format", "json"])).stdout);
        const percents: number[] = (shape === "single" ? [report] : Object.values(report)).map(
          (r) => (r as { summary: { coverage_percent: number } }).summary.coverage_percent,
        );
        const below = percents.some((p) => p < Number(value));
        const { exitCode, stdout, stderr } = await run([...coverage, "--min-coverage", value]);
        expect(stdout).toContain("=== Artifact Coverage ===");
        if (below) {
          expect(stderr).toContain(
            shape === "single" ? `Coverage ${percents[0]}% is below threshold (${value}%)` : `Coverage below threshold (${value}%)`,
          );
        } else {
          expect(stderr).not.toContain("below threshold");
        }
        expect(exitCode).toBe(below ? 1 : 0);
      });
    }
  }
});

describe("the rules of the team: generate templates, generate interface and check of sample/multi-team/rules-config.yaml", () => {
  const sample = resolve(import.meta.dirname, "../../sample/multi-team");
  const copies: string[] = [];
  /** A copy of sample/multi-team (the configuration rules-config.yaml, the common base and the teams ops and sec). */
  const copy = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "agc-cli-rules-"));
    cpSync(sample, dir, { recursive: true });
    copies.push(dir);
    return dir;
  };
  const OPS_ONLY = ["- Change production only through the deployment pipeline.", "  - ops: write the runbooks in Japanese as well."];
  const SEC_ONLY = ["- Report a security hole to the security lead before fixing it."];
  const BASE = ["- Write reports, messages between sessions and documents in Japanese.", "- Do not write tokens, passwords or keys to the work tree, logs or commits."];

  afterAll(() => {
    for (const dir of copies) rmSync(dir, { recursive: true, force: true });
  });

  for (const [team, own, other] of [["ops", OPS_ONLY, SEC_ONLY], ["sec", SEC_ONLY, OPS_ONLY]] as const) {
    it(`--team ${team} writes the document of ${team} only: the title, the paragraphs of the common base and of ${team}, and no text of the other team`, async () => {
      const dir = copy();
      const { exitCode } = await run(["generate", "templates", "-c", join(dir, "rules-config.yaml"), "--team", team]);
      expect(exitCode).toBe(0);
      const written = readFileSync(join(dir, "out", `${team}-team`, "CLAUDE.md"), "utf8");
      expect(written.startsWith("---\ndescription: The rules of the team\n---\n# Rules of the team\n\n")).toBe(true);
      for (const line of [...BASE, ...own]) expect(written).toContain(`${line}\n`);
      for (const line of other) expect(written).not.toContain(line);
      expect(existsSync(join(dir, "out", `${team === "ops" ? "sec" : "ops"}-team`))).toBe(false);
    });
  }

  it("check reports the drift of the interface file when the name of an exposed rule or the list of the exposed rules changes, and not when only generated_at differs", async () => {
    const dir = copy();
    const config = join(dir, "rules-config.yaml");
    expect((await run(["generate", "templates", "-c", config])).exitCode).toBe(0);
    expect((await run(["generate", "interface", "-c", config, "--team", "ops"])).exitCode).toBe(0);
    const interfaceFile = join(dir, "ops-team-interface.yaml");
    expect(readFileSync(interfaceFile, "utf8")).toContain("pointer: /rules/RULE-OPS-01\n");
    expect((await run(["check", "-c", config])).exitCode).toBe(0);

    // Only the time of the generation differs: no drift.
    writeFileSync(interfaceFile, readFileSync(interfaceFile, "utf8").replace(/^generated_at: .*$/m, "generated_at: 2000-01-01T00:00:00.000Z"));
    const sameRules = await run(["check", "-c", config]);
    expect(sameRules.stderr).not.toContain("Drift detected");
    expect(sameRules.exitCode).toBe(0);

    const dsl = join(dir, "ops-team.yaml");
    const original = readFileSync(dsl, "utf8");
    for (const [what, edited] of [
      ["the name of an exposed rule", original.replace("name: Change production through the pipeline", "name: Change production by the pipeline")],
      ["the list of the exposed rules", original.replace("      - RULE-BASE-01\n", "")],
    ] as const) {
      expect(edited, what).not.toBe(original);
      writeFileSync(dsl, edited);
      const { exitCode, stderr } = await run(["check", "-c", config]);
      expect(stderr, what).toContain("Drift detected for team ops in ops-team-interface.yaml");
      expect(exitCode, what).toBe(1);
      writeFileSync(dsl, original);
    }
  }, 60_000);
});

describe("the render targets of each team: sample/multi-team/team-renders-config.yaml (teams.<id>.renders, after those of _defaults)", () => {
  const sample = resolve(import.meta.dirname, "../../sample/multi-team");
  const copies: string[] = [];
  const copy = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "agc-cli-team-renders-"));
    cpSync(sample, dir, { recursive: true });
    copies.push(dir);
    return dir;
  };
  /** The files that a run wrote below out/team-renders of the copy `dir`, relative to it, sorted. */
  const written = (dir: string): string[] => {
    const root = join(dir, "out", "team-renders");
    if (!existsSync(root)) return [];
    const found: string[] = [];
    const walk = (at: string): void => {
      for (const entry of readdirSync(at, { withFileTypes: true })) {
        if (entry.isDirectory()) walk(join(at, entry.name));
        else found.push(relative(root, join(at, entry.name)));
      }
    };
    walk(root);
    return found.sort();
  };

  afterAll(() => {
    for (const dir of copies) rmSync(dir, { recursive: true, force: true });
  });

  it("generate templates renders, for each team, the renders of _defaults and its own, and no render of the other team", async () => {
    const dir = copy();
    expect((await run(["generate", "templates", "-c", join(dir, "team-renders-config.yaml")])).exitCode).toBe(0);
    expect(written(dir)).toEqual(["ops-team/navigation-index.md", "ops-team/rules.md", "sec-team/rule-index.md", "sec-team/rules.md"]);
  });

  for (const [team, own, other] of [
    ["ops", ["ops-team/navigation-index.md", "ops-team/rules.md"], "sec-team"],
    ["sec", ["sec-team/rule-index.md", "sec-team/rules.md"], "ops-team"],
  ] as const) {
    it(`generate templates --team ${team} renders the renders of _defaults and of ${team} only`, async () => {
      const dir = copy();
      expect((await run(["generate", "templates", "-c", join(dir, "team-renders-config.yaml"), "--team", team])).exitCode).toBe(0);
      expect(written(dir)).toEqual(own);
      for (const file of own) expect(readFileSync(join(dir, "out", "team-renders", file), "utf8")).not.toContain(other);
    });
  }

  it("the render of the navigation index of ops (context navigation_index) holds the index of the DSL of ops only", async () => {
    const dir = copy();
    await run(["generate", "templates", "-c", join(dir, "team-renders-config.yaml")]);
    expect(readFileSync(join(dir, "out", "team-renders", "ops-team", "navigation-index.md"), "utf8")).toBe("# Navigation index of Ops Team (ops-team)\n");
  });

  it("check passes (exit 0, no drift) after the generation, for every team and for --team, and reports the drift of a file of a render target of the team", async () => {
    const dir = copy();
    const config = join(dir, "team-renders-config.yaml");
    await run(["generate", "templates", "-c", config]);
    await run(["generate", "interface", "-c", config, "--team", "ops"]);
    const all = await run(["check", "-c", config]);
    expect(all.stderr).not.toContain("Drift detected");
    expect(all.exitCode).toBe(0);
    expect((await run(["check", "-c", config, "--team", "sec"])).exitCode).toBe(0);
    // A file of a render target of ops that differs from the render is drift for ops (check compares the render targets of the team), not for sec.
    writeFileSync(join(dir, "out", "team-renders", "ops-team", "navigation-index.md"), "stale\n");
    const drifted = await run(["check", "-c", config]);
    expect(drifted.stderr).toContain("Drift detected for team ops in:");
    expect(drifted.stderr).not.toContain("Drift detected for team sec");
    expect(drifted.exitCode).toBe(1);
    expect((await run(["check", "-c", config, "--team", "sec"])).exitCode).toBe(0);
  }, 60_000);

  it("audit --team reads the renders of the team: the x-* references of the templates of that team only", async () => {
    const dir = copy();
    writeFileSync(join(dir, "templates", "ops-extra.hbs"), "{{system.x-ops-owner}}\n");
    writeFileSync(join(dir, "templates", "sec-extra.hbs"), "{{system.x-sec-owner}}\n");
    const config = readFileSync(join(dir, "team-renders-config.yaml"), "utf8")
      .replace("        output: ./out/team-renders/ops-team/navigation-index.md\n", "        output: ./out/team-renders/ops-team/navigation-index.md\n      - { template: ./templates/ops-extra.hbs, context: system, output: ./out/extra-ops.md }\n")
      .replace("        output: ./out/team-renders/sec-team/rule-index.md\n", "        output: ./out/team-renders/sec-team/rule-index.md\n      - { template: ./templates/sec-extra.hbs, context: system, output: ./out/extra-sec.md }\n");
    writeFileSync(join(dir, "audit.config.yaml"), config);
    for (const [team, own, other] of [["ops", "x-ops-owner", "x-sec-owner"], ["sec", "x-sec-owner", "x-ops-owner"]] as const) {
      const { stdout } = await run(["audit", "extensions", "--show-prompt", "-c", join(dir, "audit.config.yaml"), "--team", team]);
      const references = stdout.slice(stdout.indexOf("## Template x-* References"), stdout.indexOf("## Runtime Codegen Fixed Fields"));
      expect(references, team).toContain(`- ${own}`);
      expect(references, team).not.toContain(other);
    }
  }, 60_000);

  it("generate interface --team ops is the interface of the DSL of ops, whatever the renders of the teams", async () => {
    const dir = copy();
    const withTeamRenders = (await run(["generate", "interface", "-c", join(dir, "team-renders-config.yaml"), "--team", "ops", "--dry-run", "--quiet"])).stdout;
    const withoutTeamRenders = (await run(["generate", "interface", "-c", join(dir, "rules-config.yaml"), "--team", "ops", "--dry-run", "--quiet"])).stdout;
    const withoutTime = (text: string): string => text.replace(/^generated_at: .*$/m, "");
    expect(withTeamRenders).toContain("pointer: /rules/RULE-OPS-01");
    expect(withoutTime(withTeamRenders)).toBe(withoutTime(withoutTeamRenders));
    expect(written(dir)).toEqual([]);
  });
});

describe("error handling", () => {
  it("shows help on unknown command", async () => {
    const { stdout } = await run(["help"]);
    expect(stdout).toContain("agent-contracts");
  });
});

describe("invalid arguments end with exit code 2, which every command declares (foo-log-inc/agent-contracts#222)", () => {
  it("every command of cli-contract.yaml declares exit code 2 for invalid arguments", () => {
    const contract = parse(readFileSync(resolve(import.meta.dirname, "../../cli-contract.yaml"), "utf8")) as {
      command_sets: Record<string, { commands: Record<string, { exits: Record<string, { description: string }> }> }>;
    };
    const commands = Object.values(contract.command_sets).flatMap((set) => Object.entries(set.commands));
    expect(commands.length).toBeGreaterThanOrEqual(10);
    for (const [name, command] of commands) {
      expect(command.exits["2"]?.description, name).toMatch(/^Invalid arguments/);
    }
  });

  for (const [what, args, message] of [
    ["an unknown option", ["validate", "--bogus"], "error: unknown option"],
    ["an unknown command", ["frobnicate"], "error: unknown command"],
    ["an argument outside its choices", ["generate", "bogus"], "error: argument 'type' is invalid. Allowed choices are templates, guardrails, interface."],
    ["an option value outside its choices", ["validate", "--format", "xml"], "error: option '--format <format>' argument is invalid. Allowed choices are text, json."],
    ["an option without its value", ["validate", "--config"], "error: option '-c, --config <path>' argument missing"],
    ["an argument file that does not exist", ["resolve", "/nonexistent/agent-contracts.yaml"], "error: argument 'dir' is invalid. It must name a file that exists."],
    ["an option value outside its range", ["artifact-coverage", "--min-coverage", "150"], "error: option '--min-coverage <number>' argument is invalid. Expected at most 100."],
  ] as const) {
    it(`${what}: ${args.join(" ")}`, async () => {
      const { exitCode, stdout, stderr } = await run([...args]);
      expect(stderr).toBe(`${message}\n`);
      expect(stdout).toBe("");
      expect(exitCode).toBe(2);
    });
  }

  it("the program without a command shows its help on stderr with exit code 1, as before", async () => {
    const { exitCode, stdout, stderr } = await run([]);
    expect(stdout).toBe("");
    expect(stderr).toMatch(/^Usage: agent-contracts \[options\] \[command\]\n/);
    expect(exitCode).toBe(1);
  });
});
