import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { stringify } from "yaml";
import { handlers } from "../src/cli/handlers.js";
import { generateBindingsOf, loadConfig, renderTargets, type RenderTargetRun } from "../src/ssot/config.js";
import { checkDocument, resolveDsl } from "../src/ssot/index.js";
import { validateSchema } from "../src/ssot/validate.js";
import { templateRenderer } from "../src/render-runtime/index.js";
import type { Dsl } from "../src/types.js";
import { contextOf, dslOf } from "./support/dsl.js";

/**
 * A DSL that declares the runtimes (the top-level runtimes): the rules, the documents and the paragraphs that apply to
 * each runtime (applies_to), the typed references of a paragraph (segments), the names of a document in each runtime
 * (names), the runtimes of an agent (runtimes) and the runtime of a render target (renders[].runtime). The fixture
 * (test/fixtures/runtimes) is a team that extends a base: the base declares the runtimes, the documents and the rules of
 * the team, the team its agents and tasks.
 */

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const FIXTURE = resolve(import.meta.dirname, "fixtures", "runtimes");
const CONFIG = join(FIXTURE, "runtimes.config.yaml");
const TEAM = join(FIXTURE, "team", "agent-contracts.yaml");

/** The DSL of the team as the composition makes it (the base merged in). */
const composed = (): Json => structuredClone(resolveDsl(TEAM).data) as Json;

/** The files that the render targets of the configuration make of `dsl` (each by its path relative to the fixture), without writing them. */
async function rendered(dsl: Json, renders?: RenderTargetRun[]): Promise<Record<string, string>> {
  const config = (await loadConfig(CONFIG))!;
  const checked = await validateSchema(dsl);
  expect(checked.diagnostics).toEqual([]);
  const files = await renderTargets(checked.data!, renders ?? config.renders, { dryRun: true });
  return Object.fromEntries(files.map((f) => [relative(FIXTURE, f.path), f.content!]));
}

/** The documents of the helper ruleDocuments of `dsl`. */
async function ruleDocumentsOf(dsl: Json): Promise<Json[]> {
  const value: Dsl = dslOf(dsl);
  const render = await templateRenderer(value);
  return JSON.parse(render("{{{json (ruleDocuments dsl)}}}", await contextOf(value, "system", "system"))) as Json[];
}

const CLAUDE_KIT = [
  "# Claude kit",
  "- Write reports in Japanese.",
  "- Read CLAUDE.md before starting, and start a session with `claude --model opus`.",
  "- Launch a session with `claude`.",
  "  Its settings are in claude-settings.md.",
  "",
].join("\n");

const CODEX_KIT = [
  "# Codex kit",
  "- Write reports in Japanese.",
  "- Read AGENTS.md before starting, and start a session with `codex --model gpt-5`.",
  "- Launch a session with `codex`.",
  "",
].join("\n");

const EXPECTED: Record<string, string> = {
  "out/claude/CLAUDE.md": CLAUDE_KIT,
  "out/codex/AGENTS.md": CODEX_KIT,
  "out/claude/agents/worker.md": "# Worker\n\n- R-A1: Common rule of the agent\n- R-A2: Claude rule of the task\n",
  "out/claude/agents/relay.md": "# Relay\n\n",
  "out/codex/agents/worker.md": "# Worker\n\n- R-A1: Common rule of the agent\n- R-A3: Codex rule of the agent\n- R-T1: Codex rule of the task\n",
  "out/codex/agents/relay.md": "# Relay\n\n",
};

describe("runtimes: a DSL that declares runtimes renders each document for each runtime", () => {
  it("the team takes the runtimes, the documents and the rules of the base it extends, and has no fault", async () => {
    const team = readFileSync(TEAM, "utf8");
    expect(team).not.toMatch(/^runtimes:/m);
    expect(team).not.toMatch(/^rules:/m);
    const dsl = composed();
    expect(dsl["runtimes"]).toEqual(["claude", "codex"]);
    const checked = await checkDocument("dsl", dsl);
    expect(checked.diagnostics).toEqual([]);
    expect(checked.references).toEqual({ validate: [], lint: [] });
  });

  it("the output of each runtime is the expected text: the common paragraphs, the choice of the runtime, the references in it, its name and title, and the rules of each agent", async () => {
    expect(await rendered(composed())).toEqual(EXPECTED);
  });

  it("the same input renders the same files twice", async () => {
    expect(await rendered(composed())).toEqual(await rendered(composed()));
  });

  it("ruleDocuments gives each document of each runtime its name, its title and, for each paragraph, its source and the line where it starts", async () => {
    const paragraph = (rule: string, id: string, order: number, text: string, line: number): Json => ({ rule, id, order, text, source: `/rules/${rule}/paragraphs/${id}`, line });
    expect(await ruleDocumentsOf(composed())).toEqual([
      {
        target: "kit",
        runtime: "claude",
        name: "CLAUDE.md",
        title: "# Claude kit\n",
        text: CLAUDE_KIT.slice("# Claude kit\n".length, -1),
        paragraphs: [
          paragraph("RULE-LANG", "main", 10, "- Write reports in Japanese.", 2),
          paragraph("RULE-LANG", "index", 20, "- Read CLAUDE.md before starting, and start a session with `claude --model opus`.", 3),
          paragraph("RULE-LAUNCH", "launch-claude", 30, "- Launch a session with `claude`.\n  Its settings are in claude-settings.md.", 4),
        ],
      },
      {
        target: "claude-settings",
        runtime: "claude",
        name: "claude-settings.md",
        title: "# Claude settings\n",
        text: "- Keep settings.json minimal.",
        paragraphs: [paragraph("RULE-SETTINGS", "settings", 1, "- Keep settings.json minimal.", 2)],
      },
      {
        target: "kit",
        runtime: "codex",
        name: "AGENTS.md",
        title: "# Codex kit\n",
        text: CODEX_KIT.slice("# Codex kit\n".length, -1),
        paragraphs: [
          paragraph("RULE-LANG", "main", 10, "- Write reports in Japanese.", 2),
          paragraph("RULE-LANG", "index", 20, "- Read AGENTS.md before starting, and start a session with `codex --model gpt-5`.", 3),
          paragraph("RULE-LAUNCH", "launch-codex", 30, "- Launch a session with `codex`.", 4),
        ],
      },
    ]);
  });

  it("a common paragraph is written once in the input, and a change of it appears once in the output of each runtime", async () => {
    const before = "- Write reports in Japanese.";
    const after = "- Write reports and commit messages in Japanese.";
    const inputs = [readFileSync(join(FIXTURE, "base", "agent-contracts.yaml"), "utf8"), readFileSync(TEAM, "utf8")].join("\n");
    expect(inputs.split(before).length - 1).toBe(1);

    const dsl = composed();
    dsl["rules"]["RULE-LANG"]["paragraphs"]["main"]["text"] = after;
    const files = await rendered(dsl);
    for (const path of ["out/claude/CLAUDE.md", "out/codex/AGENTS.md"]) {
      expect(files[path]!.split(after).length - 1, path).toBe(1);
      expect(files[path], path).toBe(EXPECTED[path]!.replace(before, after));
    }
    expect(files["out/claude/agents/worker.md"]).toBe(EXPECTED["out/claude/agents/worker.md"]);
  });

  it("the paragraphs of the launch examples exchanged between the runtimes pass the checks, fail the comparison with the expected text, and each differing line is a line of the exchanged paragraph", async () => {
    const dsl = composed();
    const launch = dsl["rules"]["RULE-LAUNCH"]["paragraphs"];
    [launch["launch-claude"]["text"], launch["launch-codex"]["text"]] = [launch["launch-codex"]["text"], launch["launch-claude"]["text"]];
    const checked = await checkDocument("dsl", dsl);
    expect(checked.diagnostics).toEqual([]);
    expect(checked.references).toEqual({ validate: [], lint: [] });

    const files = await rendered(dsl);
    const actualDocuments = await ruleDocumentsOf(dsl);
    const expectedDocuments = await ruleDocumentsOf(composed());
    for (const [path, runtime] of [["out/claude/CLAUDE.md", "claude"], ["out/codex/AGENTS.md", "codex"]] as const) {
      expect(files[path]).not.toBe(EXPECTED[path]);
      // The lines of the document (its title and its text: the file without the line break that the template adds).
      const actual = files[path]!.slice(0, -1).split("\n");
      const expected = EXPECTED[path]!.slice(0, -1).split("\n");
      const differing = Array.from({ length: Math.max(actual.length, expected.length) }, (_, i) => i + 1).filter((line) => actual[line - 1] !== expected[line - 1]);
      expect(differing.length).toBeGreaterThan(0);
      // The paragraphs at a line, in the output (ruleDocuments of the DSL) and in the expected text (ruleDocuments of the fixture).
      const at = (documents: Json[], line: number): string[] =>
        (documents.find((d) => d.target === "kit" && d.runtime === runtime)!.paragraphs as Json[])
          .filter((p) => p.line <= line && line < p.line + p.text.split("\n").length)
          .map((p) => p.source as string);
      const sources = differing.map((line) => [...new Set([...at(actualDocuments, line), ...at(expectedDocuments, line)])]);
      expect(sources).toEqual(differing.map(() => [`/rules/RULE-LAUNCH/paragraphs/launch-${runtime}`]));
    }
  });

  it("an agent of runtimes none renders no rule for any runtime, and a DSL without runtimes has no runtimeRules", async () => {
    const files = await rendered(composed());
    expect(files["out/claude/agents/relay.md"]).toBe("# Relay\n\n");
    expect(files["out/codex/agents/relay.md"]).toBe("# Relay\n\n");
    const relay = await contextOf(dslOf(composed()), "agent", "relay");
    expect(relay.runtimeRules).toEqual([]);
    expect(relay.mergedBehavior.rules.map((r: Json) => r.id)).toEqual(["R-R1"]);

    const single = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: [] },
      agents: { a: { role_name: "A", purpose: "p", rules: [{ id: "r", description: "d", severity: "mandatory" }] } },
    });
    expect(await contextOf(single, "agent", "a")).not.toHaveProperty("runtimeRules");
  });
});

/** The diagnostics of the references (validate and lint report the same) of `dsl`, as `<code> <path>`. */
async function faultsOf(dsl: Json): Promise<string[]> {
  const checked = await checkDocument("dsl", dsl);
  expect(checked.diagnostics).toEqual([]);
  const rows = (command: "validate" | "lint"): string[] => checked.references[command].map((d) => `${d.code} ${d.path}`);
  expect(rows("lint")).toEqual(rows("validate"));
  return rows("validate");
}

/** One fault injected into the DSL of the fixture (`mutate`), and the faults that validate, lint and check report. */
const INJECTED: { name: string; mutate: (dsl: Json) => void; faults: string[] }[] = [
  {
    name: "a member that names a runtime in a DSL without runtimes",
    mutate: (dsl) => {
      for (const key of Object.keys(dsl)) if (!["version", "system"].includes(key)) delete dsl[key];
      dsl["rule_documents"] = { kit: { title: "# Kit\n" } };
      dsl["rules"] = { R: { name: "R", description: "d", severity: "mandatory", applies_to: "claude", paragraphs: { p: { target: "kit", order: 1, text: "t" } } } };
    },
    faults: ["runtime-undeclared rules.R.applies_to"],
  },
  {
    name: "an agent without runtimes",
    mutate: (dsl) => delete dsl["agents"]["worker"]["runtimes"],
    faults: ["runtime-missing agents.worker"],
  },
  {
    name: "a paragraph without applies_to",
    mutate: (dsl) => delete dsl["rules"]["RULE-LANG"]["paragraphs"]["main"]["applies_to"],
    faults: ["runtime-missing rules.RULE-LANG.paragraphs.main"],
  },
  {
    name: "a rule of a task without applies_to",
    mutate: (dsl) => delete dsl["tasks"]["build"]["rules"][1]["applies_to"],
    faults: ["runtime-missing tasks.build.rules[1]"],
  },
  {
    name: "a runtime that the DSL does not declare",
    mutate: (dsl) => (dsl["agents"]["worker"]["runtimes"] = ["claude", "codex", "gemini"]),
    faults: ["runtime-unknown agents.worker.runtimes[2]"],
  },
  {
    name: "a common paragraph in a rule and a document of one runtime",
    mutate: (dsl) => (dsl["rules"]["RULE-SETTINGS"]["paragraphs"]["settings"]["applies_to"] = "common"),
    faults: ["runtime-scope-widened rules.RULE-SETTINGS.paragraphs.settings.applies_to"],
  },
  {
    name: "a rule of an agent of a runtime the agent does not run in",
    mutate: (dsl) => (dsl["agents"]["relay"]["rules"][0]["applies_to"] = "codex"),
    faults: ["runtime-scope-widened agents.relay.rules[0].applies_to"],
  },
  {
    name: "a rule of a task of a runtime its target agent does not run in",
    mutate: (dsl) => {
      dsl["agents"]["worker"]["runtimes"] = ["claude"];
      dsl["agents"]["worker"]["rules"].splice(2, 1);
    },
    faults: ["runtime-scope-widened tasks.build.rules[1].applies_to"],
  },
  {
    name: "a choice without the paragraph of a runtime",
    mutate: (dsl) => delete dsl["rules"]["RULE-LAUNCH"]["paragraphs"]["launch-codex"],
    faults: ["runtime-choice-missing rules.RULE-LAUNCH.paragraphs.launch-claude"],
  },
  {
    name: "a choice with two paragraphs of a runtime",
    mutate: (dsl) => (dsl["rules"]["RULE-LAUNCH"]["paragraphs"]["launch-claude-again"] = { target: "kit", order: 30, applies_to: "claude", text: "- Again." }),
    faults: ["runtime-choice-duplicate rules.RULE-LAUNCH.paragraphs.launch-claude-again.applies_to"],
  },
  {
    name: "a choice with a common paragraph",
    mutate: (dsl) => (dsl["rules"]["RULE-LAUNCH"]["paragraphs"]["launch-common"] = { target: "kit", order: 30, applies_to: "common", text: "- Common." }),
    faults: ["runtime-choice-mixed rules.RULE-LAUNCH.paragraphs.launch-common.applies_to"],
  },
  {
    name: "a reference to a document that a runtime of the paragraph does not have",
    mutate: (dsl) => (dsl["rules"]["RULE-LANG"]["paragraphs"]["index"]["segments"][1] = { document: "claude-settings" }),
    faults: ["runtime-reference-out-of-scope rules.RULE-LANG.paragraphs.index.segments[1].document"],
  },
  {
    name: "a choice without the value of a runtime of the paragraph",
    mutate: (dsl) => (dsl["rules"]["RULE-LANG"]["paragraphs"]["index"]["segments"][3] = { choice: { claude: "claude" } }),
    faults: ["runtime-reference-out-of-scope rules.RULE-LANG.paragraphs.index.segments[3].choice"],
  },
];

describe("runtimes: the checks report each fault at its place", () => {
  for (const { name, mutate, faults } of INJECTED) {
    it(`${name}: ${faults.join(", ")}`, async () => {
      const dsl = composed();
      mutate(dsl);
      expect(await faultsOf(dsl)).toEqual(faults);
    });
  }

  it("a DSL without runtimes and without the members that name one has none of the faults", async () => {
    const dsl: Json = { version: 1, system: { id: "s", name: "S", default_workflow_order: [] }, rule_documents: { kit: { title: "# Kit\n" } }, rules: { R: { name: "R", description: "d", severity: "mandatory", paragraphs: { p: { target: "kit", order: 1, text: "t" } } } } };
    expect(await faultsOf(dsl)).toEqual([]);
  });

  it("a paragraph has text or segments, not both, and a segment has one of text, document and choice", async () => {
    const both = composed();
    both["rules"]["RULE-LANG"]["paragraphs"]["index"]["text"] = "t";
    expect((await checkDocument("dsl", both)).diagnostics.map((d) => `${d.code} ${d.path}`)).toEqual(["schema-validation rules.RULE-LANG.paragraphs.index"]);
    const twoKinds = composed();
    twoKinds["rules"]["RULE-LANG"]["paragraphs"]["index"]["segments"][0]["document"] = "kit";
    expect((await checkDocument("dsl", twoKinds)).diagnostics.map((d) => `${d.code} ${d.path}`)).toEqual(["schema-validation rules.RULE-LANG.paragraphs.index.segments[0]"]);
  });
});

describe("runtimes: validate, lint, check and generate end with exit 1 and name the place of the fault", () => {
  let dir: string;
  let stderr = "";
  let savedExitCode: typeof process.exitCode;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "agc-runtimes-"));
    stderr = "";
    savedExitCode = process.exitCode;
    process.exitCode = undefined;
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      stderr += String(chunk);
      return true;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = savedExitCode;
    rmSync(dir, { recursive: true, force: true });
  });

  /** Runs a command and returns its exit code and its stderr. */
  async function run(command: () => Promise<void>): Promise<{ exitCode: number | undefined; stderr: string }> {
    stderr = "";
    process.exitCode = undefined;
    await command();
    return { exitCode: process.exitCode as number | undefined, stderr };
  }

  for (const { name, mutate, faults } of INJECTED) {
    it(`${name}: validate, lint and check`, async () => {
      const dsl = composed();
      mutate(dsl);
      const dslPath = join(dir, "agent-contracts.yaml");
      writeFileSync(dslPath, stringify(dsl));
      const configPath = join(dir, "agent-contracts.config.yaml");
      writeFileSync(configPath, `dsl: ${dslPath}\nrenders: []\n`);
      const [code, path] = faults[0]!.split(" ");
      for (const [command, result] of [
        ["validate", await run(() => handlers.validate(dslPath, {}, {}))],
        ["lint", await run(() => handlers.lint(dslPath, {}, {}))],
        ["check", await run(() => handlers.check({ config: configPath }, {}))],
      ] as const) {
        expect(result.exitCode, command).toBe(1);
        expect(result.stderr, command).toContain(`${path}: error [${code}]`);
      }
    });
  }

  /** A configuration of the DSL of the fixture whose render target `runtime` is that given (none written for undefined), in a team when `team`. */
  function configWith(runtime: string | undefined, team?: string): string {
    const target = [
      `  - template: ${join(FIXTURE, "templates", "kit.md.hbs")}`,
      "    context: system",
      `    output: ${join(dir, "out", "kit.md")}`,
      ...(runtime === undefined ? [] : [`    runtime: ${runtime}`]),
    ];
    const text = team === undefined
      ? [`dsl: ${TEAM}`, "renders:", ...target]
      : ["renders: []", "teams:", `  ${team}:`, `    dsl: ${TEAM}`, "    renders:", ...target.map((l) => `  ${l}`)];
    const path = join(dir, "agent-contracts.config.yaml");
    writeFileSync(path, text.join("\n") + "\n");
    return path;
  }

  for (const [label, runtime, place] of [
    ["without a runtime", undefined, "renders[0].runtime"],
    ["with a runtime that the DSL does not declare", "gemini", "renders[0].runtime"],
  ] as const) {
    it(`a render target ${label}: check and generate`, async () => {
      const configPath = configWith(runtime);
      for (const [command, result] of [
        ["check", await run(() => handlers.check({ config: configPath }, {}))],
        ["generate", await run(() => handlers.generate("templates", { config: configPath, dryRun: true }, {}))],
      ] as const) {
        expect(result.exitCode, command).toBe(1);
        expect(result.stderr, command).toContain(`  ${place}: `);
      }
    });
  }

  it("a render target of a team names the team in its place", async () => {
    const configPath = configWith(undefined, "kit");
    const result = await run(() => handlers.check({ config: configPath }, {}));
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("  teams.kit.renders[0].runtime: The render target has no runtime");
  });

  it("a render target with a runtime of the DSL renders the document of the runtime", async () => {
    const configPath = configWith("codex");
    const result = await run(() => handlers.generate("templates", { config: configPath }, {}));
    expect(result.exitCode).toBeUndefined();
    expect(readFileSync(join(dir, "out", "kit.md"), "utf8")).toBe(CODEX_KIT);
  });
});

describe("runtimes: the runtime of a render target (generateBindingsOf)", () => {
  const target = (runtime?: string): RenderTargetRun => ({ inline_template: "x", context: "system", output: join(tmpdir(), "x.md"), ...(runtime === undefined ? {} : { runtime }) });

  it("is passed to the template as `runtime`, with the values of the target", () => {
    const { bindings } = generateBindingsOf([{ ...target("claude"), values: { a: 1 } }], undefined, ["claude", "codex"]);
    expect(bindings[0]!.input.values).toEqual({ a: 1, runtime: "claude" });
  });

  it("is not needed by a DSL without runtimes, which renders as before; none is valid in any DSL", () => {
    expect(generateBindingsOf([target()])["bindings"][0]!.input.values).toBeUndefined();
    expect(() => generateBindingsOf([target("none")])).not.toThrow();
    expect(() => generateBindingsOf([target("none")], undefined, ["claude"])).not.toThrow();
  });

  it("is needed by a DSL with runtimes, and is one of them or none; the fault names each target", () => {
    expect(() => generateBindingsOf([target(), { ...target("codex"), at: "teams.a.renders[1]" }], undefined, ["claude"])).toThrow(
      "Invalid runtime of the render targets:\n" +
        "  renders[0].runtime: The render target has no runtime; the DSL declares the runtimes claude (one of them, or none)\n" +
        '  teams.a.renders[1].runtime: Runtime "codex" is not one of the runtimes of the DSL (claude), nor none',
    );
    expect(() => generateBindingsOf([target("claude")])).toThrow('renders[0].runtime: Runtime "claude" is not one of the runtimes of the DSL (it declares none), nor none');
  });
});
