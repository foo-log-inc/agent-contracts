import { readFileSync, existsSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { parse as parseYaml } from "yaml";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { type Dsl } from "../../src/types.js";
import { contextOf, dslOf, lintDiagnosticsOf } from "../support/dsl.js";
import { renderFromConfig, checkDriftFromConfig, expandOutputPath, hasUnresolvedPathVars } from "../../src/renderer/renderer.js";
import { generateSequenceDiagram } from "../../src/renderer/sequence-diagram.js";
import { templateRenderer } from "../../src/render-runtime/index.js";
import type { ResolvedRenderTarget } from "../../src/ssot/config.js";
import type { ConfigurationRun } from "../../src/ssot/index.js";

const fixturesDir = resolve(import.meta.dirname, "../fixtures");
const templateDir = join(fixturesDir, "templates");
const outputDir = join(tmpdir(), "agc-renderer-output");

let fullDsl: Dsl;

beforeAll(() => {
  const data = parseYaml(
    readFileSync(join(fixturesDir, "full/agent-contracts.yaml"), "utf8"),
  );
  fullDsl = dslOf(data);
});

afterAll(() => {
  if (existsSync(outputDir)) {
    rmSync(outputDir, { recursive: true, force: true });
  }
});

describe("the context of an agent (promptContext of agent.agent)", () => {
  it("builds context for agent with related tasks, artifacts, tools", async () => {
    const ctx = await contextOf(fullDsl, "agent", "main-architect");

    expect(ctx.agent.id).toBe("main-architect");
    expect(Object.keys(ctx.relatedArtifacts).length).toBeGreaterThan(0);
    expect(Object.keys(ctx.relatedTools).length).toBeGreaterThan(0);
  });

  it("includes dsl reference in context", async () => {
    const ctx = await contextOf(fullDsl, "agent", "main-architect");
    expect(ctx.dsl).toEqual(fullDsl);
  });

  it("merges behavioral specs: Agent + Task responsibilities combined", async () => {
    const ctx = await contextOf(fullDsl, "agent", "implementer");

    expect(ctx.mergedBehavior.responsibilities.length).toBeGreaterThan(0);
    expect(ctx.mergedBehavior.execution_steps.length).toBeGreaterThan(0);
    expect(ctx.mergedBehavior.completion_criteria.length).toBeGreaterThan(0);
  });

  it("preserves example field on relatedHandoffTypes entries", async () => {
    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: ["impl"] },
      agents: {
        a1: {
          role_name: "R",
          purpose: "P",
          can_return_handoffs: ["ht-with-ex", "ht-without-ex"],
        },
      },
      handoff_types: {
        "ht-with-ex": {
          version: 1,
          schema: { type: "object", properties: { x: { type: "string" } } },
          example: { x: "hello" },
        },
        "ht-without-ex": {
          version: 1,
          schema: { type: "object", properties: { y: { type: "number" } } },
        },
      },
    });
    const ctx = await contextOf(dsl, "agent", "a1");
    expect(ctx.relatedHandoffTypes["ht-with-ex"].example).toEqual({ x: "hello" });
    expect(ctx.relatedHandoffTypes["ht-without-ex"].example).toBeUndefined();
  });

  it("extractSchemaFieldNames handles allOf schemas", async () => {
    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: ["impl"] },
      agents: {
        a1: {
          role_name: "R",
          purpose: "P",
          can_invoke_agents: ["a2"],
          can_return_handoffs: ["h"],
        },
        a2: {
          role_name: "R2",
          purpose: "P2",
          can_return_handoffs: ["h"],
        },
      },
      tasks: {
        t1: {
          description: "D",
          target_agent: "a2",
          allowed_from_agents: ["a1"],
          workflow: "impl",
          input_artifacts: [],
          invocation_handoff: "h",
          result_handoff: "h",
        },
      },
      handoff_types: {
        h: {
          version: 1,
          schema: {
            allOf: [
              {
                type: "object",
                properties: {
                  from_agent: { type: "string" },
                  to_agent: { type: "string" },
                },
              },
              {
                type: "object",
                properties: {
                  payload: {
                    type: "object",
                    properties: { objective: { type: "string" } },
                  },
                },
              },
            ],
          },
        },
      },
    });
    const ctx = await contextOf(dsl, "agent", "a1");
    expect(ctx.delegatableTasks[0].invocation_payload_keys).toEqual(
      expect.arrayContaining(["from_agent", "to_agent", "payload"]),
    );
  });

  it("rules merge: task rule with same id overrides agent rule", async () => {
    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: ["impl"] },
      agents: {
        a1: {
          role_name: "R",
          purpose: "P",
          rules: [
            { id: "R1", description: "Agent version", severity: "mandatory" },
          ],
        },
      },
      tasks: {
        t1: {
          description: "d",
          target_agent: "a1",
          allowed_from_agents: ["a1"],
          workflow: "impl",
          input_artifacts: [],
          invocation_handoff: "h",
          result_handoff: "r",
          rules: [
            { id: "R1", description: "Task version", severity: "recommended" },
          ],
        },
      },
    });
    const ctx = await contextOf(dsl, "agent", "a1");
    const r1 = (ctx.mergedBehavior.rules as Record<string, unknown>[]).find((r) => r["id"] === "R1");
    expect(r1!["description"]).toBe("Task version");
    expect(r1!["severity"]).toBe("recommended");
  });
});

function agentTarget(tpl: string, out: string, opts?: Partial<ResolvedRenderTarget>): ResolvedRenderTarget {
  return { template: tpl, context: "agent", output: out, ...opts };
}

function systemTarget(tpl: string, out: string): ResolvedRenderTarget {
  return { template: tpl, context: "system", output: out };
}

function navigationIndexTarget(tpl: string, out: string): ResolvedRenderTarget {
  return { template: tpl, context: "navigation_index", output: out };
}

describe("renderFromConfig", () => {
  it("generates per-agent md files", async () => {
    const targets: ResolvedRenderTarget[] = [
      agentTarget(
        join(templateDir, "agent-prompt.md.hbs"),
        join(outputDir, "{agent.id}.md"),
      ),
    ];
    const files = await renderFromConfig(fullDsl, targets);
    expect(files.length).toBeGreaterThan(0);

    const implFile = files.find((f) => f.includes("implementer"));
    expect(implFile).toBeDefined();
    const content = readFileSync(implFile!, "utf8");
    expect(content).toContain("Implementer");
    expect(content).toContain("Purpose");
  });

  it("generates system overview file", async () => {
    const targets: ResolvedRenderTarget[] = [
      systemTarget(
        join(templateDir, "overview.md.hbs"),
        join(outputDir, "overview.md"),
      ),
    ];
    const files = await renderFromConfig(fullDsl, targets);
    const overviewFile = files.find((f) => f.includes("overview"));
    expect(overviewFile).toBeDefined();
    const content = readFileSync(overviewFile!, "utf8");
    expect(content).toContain("Full Fixture");
    expect(content).toContain("main-architect");
  });

  it("generates navigation-index output file", async () => {
    const outputPath = join(outputDir, "navigation-index.txt");
    const targets: ResolvedRenderTarget[] = [
      navigationIndexTarget(
        join(templateDir, "navigation-index.hbs"),
        outputPath,
      ),
    ];
    const files = await renderFromConfig(fullDsl, targets);
    expect(files).toEqual([outputPath]);
    const content = readFileSync(outputPath, "utf8");
    expect(content).toContain("System: full-system");
    expect(content).toContain("Artifact: spec-md");
    expect(content).toContain("Artifact: codebase");
  });

  it("renders x- properties when present", async () => {
    const targets: ResolvedRenderTarget[] = [
      agentTarget(
        join(templateDir, "agent-prompt.md.hbs"),
        join(outputDir, "{agent.id}.md"),
      ),
    ];
    const files = await renderFromConfig(fullDsl, targets);
    const archFile = files.find((f) => f.includes("main-architect"));
    expect(archFile).toBeDefined();
    const content = readFileSync(archFile!, "utf8");
    expect(content).toContain("Identity");
    expect(content).toContain("Architect identity text");
  });

  it("omits x- sections when absent", async () => {
    const targets: ResolvedRenderTarget[] = [
      agentTarget(
        join(templateDir, "agent-prompt.md.hbs"),
        join(outputDir, "{agent.id}.md"),
      ),
    ];
    const files = await renderFromConfig(fullDsl, targets);
    const twFile = files.find((f) => f.includes("test-writer"));
    expect(twFile).toBeDefined();
    const content = readFileSync(twFile!, "utf8");
    expect(content).not.toContain("Identity");
    expect(content).not.toContain("Role Selection Guide");
  });

  it("renders relatedArtifacts / relatedTools / relatedHandoffTypes sections via notEmpty helper", async () => {
    const targets: ResolvedRenderTarget[] = [
      agentTarget(
        join(templateDir, "agent-prompt.md.hbs"),
        join(outputDir, "{agent.id}.md"),
      ),
    ];
    const files = await renderFromConfig(fullDsl, targets);
    const archFile = files.find((f) => f.includes("main-architect"));
    expect(archFile).toBeDefined();
    const content = readFileSync(archFile!, "utf8");

    expect(content).toContain("## Related Artifacts");
    expect(content).toContain("**spec-md**");
    expect(content).toContain("## Available Tools");
    expect(content).toContain("**gh-pr-inspect**");
    expect(content).toContain("## Handoff Types");
    expect(content).toContain("### evidence-gate-verdict (v1)");
  });

  it("omits relatedArtifacts section when agent has no related artifacts", async () => {
    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: ["impl"] },
      agents: { a1: { role_name: "R", purpose: "P" } },
    });
    const targets: ResolvedRenderTarget[] = [
      agentTarget(
        join(templateDir, "agent-prompt.md.hbs"),
        join(outputDir, "{agent.id}.md"),
      ),
    ];
    const files = await renderFromConfig(dsl, targets);
    const content = readFileSync(files[0], "utf8");
    expect(content).not.toContain("## Related Artifacts");
    expect(content).not.toContain("## Available Tools");
    expect(content).not.toContain("## Handoff Types");
  });
});

describe("checkDriftFromConfig", () => {
  it("returns no drift when files are up to date", async () => {
    const targets: ResolvedRenderTarget[] = [
      agentTarget(
        join(templateDir, "agent-prompt.md.hbs"),
        join(outputDir, "{agent.id}.md"),
      ),
      systemTarget(
        join(templateDir, "overview.md.hbs"),
        join(outputDir, "overview.md"),
      ),
    ];
    await renderFromConfig(fullDsl, targets);
    const result = await checkDriftFromConfig(fullDsl, targets);
    expect(result.hasDrift).toBe(false);
    expect(result.diffs).toHaveLength(0);
  });

  it("returns no drift for navigation-index when file is up to date", async () => {
    const outputPath = join(outputDir, "nav-index-drift.txt");
    const targets: ResolvedRenderTarget[] = [
      navigationIndexTarget(
        join(templateDir, "navigation-index.hbs"),
        outputPath,
      ),
    ];
    await renderFromConfig(fullDsl, targets);
    const result = await checkDriftFromConfig(fullDsl, targets);
    expect(result.hasDrift).toBe(false);
    expect(result.diffs).toHaveLength(0);
  });

  it("returns drift for navigation-index when file is missing", async () => {
    const emptyDir = join(tmpdir(), "agc-empty-nav-output");
    const targets: ResolvedRenderTarget[] = [
      navigationIndexTarget(
        join(templateDir, "navigation-index.hbs"),
        join(emptyDir, "navigation-index.txt"),
      ),
    ];
    const result = await checkDriftFromConfig(fullDsl, targets);
    expect(result.hasDrift).toBe(true);
    expect(result.diffs).toContain(join(emptyDir, "navigation-index.txt"));
  });

  it("returns drift when files are missing", async () => {
    const emptyDir = join(tmpdir(), "agc-empty-output");
    const targets: ResolvedRenderTarget[] = [
      agentTarget(
        join(templateDir, "agent-prompt.md.hbs"),
        join(emptyDir, "{agent.id}.md"),
      ),
      systemTarget(
        join(templateDir, "overview.md.hbs"),
        join(emptyDir, "overview.md"),
      ),
    ];
    const result = await checkDriftFromConfig(fullDsl, targets);
    expect(result.hasDrift).toBe(true);
    expect(result.diffs.length).toBeGreaterThan(0);
  });
});

function toolTarget(tpl: string, out: string, opts?: Partial<ResolvedRenderTarget>): ResolvedRenderTarget {
  return { template: tpl, context: "tool", output: out, ...opts };
}

describe("skip_empty", () => {
  const skipEmptyDir = join(tmpdir(), "agc-skip-empty-output");

  afterAll(() => {
    if (existsSync(skipEmptyDir)) {
      rmSync(skipEmptyDir, { recursive: true, force: true });
    }
  });

  const dslWithXScript = dslOf({
    version: 1,
    system: { id: "s", name: "S", default_workflow_order: ["w"] },
    agents: {
      dev: { role_name: "Dev", purpose: "P", can_execute_tools: ["with-script", "without-script"] },
    },
    tools: {
      "with-script": {
        kind: "cli",
        invokable_by: ["dev"],
        "x-script": "#!/usr/bin/env bash\necho hello",
      },
      "without-script": {
        kind: "cli",
        invokable_by: ["dev"],
      },
    },
  });

  it("does not generate file when template output is empty and skip_empty is true", async () => {
    const targets: ResolvedRenderTarget[] = [
      toolTarget(
        join(templateDir, "tool-script.sh.hbs"),
        join(skipEmptyDir, "{tool.id}.sh"),
        { skip_empty: true },
      ),
    ];
    const files = await renderFromConfig(dslWithXScript, targets);
    expect(files).toContain(join(skipEmptyDir, "with-script.sh"));
    expect(files).not.toContain(join(skipEmptyDir, "without-script.sh"));
    expect(existsSync(join(skipEmptyDir, "with-script.sh"))).toBe(true);
    expect(existsSync(join(skipEmptyDir, "without-script.sh"))).toBe(false);
    const content = readFileSync(join(skipEmptyDir, "with-script.sh"), "utf8");
    expect(content).toContain("echo hello");
  });

  it("deletes pre-existing file when template output becomes empty with skip_empty", async () => {
    const staleFile = join(skipEmptyDir, "without-script.sh");
    mkdirSync(skipEmptyDir, { recursive: true });
    writeFileSync(staleFile, "stale content", "utf8");
    expect(existsSync(staleFile)).toBe(true);

    const targets: ResolvedRenderTarget[] = [
      toolTarget(
        join(templateDir, "tool-script.sh.hbs"),
        join(skipEmptyDir, "{tool.id}.sh"),
        { skip_empty: true },
      ),
    ];
    await renderFromConfig(dslWithXScript, targets);
    expect(existsSync(staleFile)).toBe(false);
  });

  it("still generates empty file when skip_empty is not set", async () => {
    const noSkipDir = join(skipEmptyDir, "no-skip");
    const targets: ResolvedRenderTarget[] = [
      toolTarget(
        join(templateDir, "tool-script.sh.hbs"),
        join(noSkipDir, "{tool.id}.sh"),
      ),
    ];
    const files = await renderFromConfig(dslWithXScript, targets);
    expect(files).toContain(join(noSkipDir, "without-script.sh"));
    expect(existsSync(join(noSkipDir, "without-script.sh"))).toBe(true);
  });

  it("checkDrift reports no drift when file is absent and output is empty with skip_empty", async () => {
    const driftDir = join(skipEmptyDir, "drift-check");
    const targets: ResolvedRenderTarget[] = [
      toolTarget(
        join(templateDir, "tool-script.sh.hbs"),
        join(driftDir, "{tool.id}.sh"),
        { skip_empty: true },
      ),
    ];
    await renderFromConfig(dslWithXScript, targets);
    const result = await checkDriftFromConfig(dslWithXScript, targets);
    expect(result.hasDrift).toBe(false);
  });

  it("checkDrift reports drift when file exists but output is empty with skip_empty", async () => {
    const driftDir = join(skipEmptyDir, "drift-stale");
    const staleFile = join(driftDir, "without-script.sh");
    mkdirSync(driftDir, { recursive: true });
    writeFileSync(staleFile, "stale", "utf8");

    const targets: ResolvedRenderTarget[] = [
      toolTarget(
        join(templateDir, "tool-script.sh.hbs"),
        join(driftDir, "{tool.id}.sh"),
        { skip_empty: true },
      ),
    ];
    const result = await checkDriftFromConfig(dslWithXScript, targets);
    expect(result.diffs).toContain(staleFile);
  });
});

describe("generateSequenceDiagram", () => {
  it("generates valid mermaid structure from fixture DSL", async () => {
    const ctx = await contextOf(fullDsl, "workflow", "implement");
    const output = generateSequenceDiagram(ctx.workflow, ctx.relatedTasks, fullDsl);

    expect(output).toContain("sequenceDiagram");
    expect(output).toContain("participant");
    expect(output).toContain("rect ");
    expect(output).toContain("Note over ");
  });

  it("emits [R] for reads_artifact and [W] for produces_artifact", async () => {
    const ctx = await contextOf(fullDsl, "workflow", "implement");
    const output = generateSequenceDiagram(ctx.workflow, ctx.relatedTasks, fullDsl);

    expect(output).toContain("[R] Read spec-md");
    expect(output).toContain("[W] Change codebase");
  });

  it("emits tool invocation arrows from uses_tool", async () => {
    const ctx = await contextOf(fullDsl, "workflow", "implement");
    const output = generateSequenceDiagram(ctx.workflow, ctx.relatedTasks, fullDsl);

    expect(output).toContain("eslint_runner");
    expect(output).toContain("Change codebase");
  });

  it("emits delegation and result_handoff arrows", async () => {
    const ctx = await contextOf(fullDsl, "workflow", "implement");
    const output = generateSequenceDiagram(ctx.workflow, ctx.relatedTasks, fullDsl);

    expect(output).toContain("delegate implement-feature");
    expect(output).toContain("dependency-evidence");
  });

  it("emits validation step with executor and target_artifact", async () => {
    const ctx = await contextOf(fullDsl, "workflow", "implement");
    const output = generateSequenceDiagram(ctx.workflow, ctx.relatedTasks, fullDsl);

    expect(output).toContain("code-lint");
    expect(output).toContain("[R] codebase");
  });

  it("emits alt/else for decision step", async () => {
    const ctx = await contextOf(fullDsl, "workflow", "implement");
    const output = generateSequenceDiagram(ctx.workflow, ctx.relatedTasks, fullDsl);

    expect(output).toContain("alt PASS");
    expect(output).toContain("else BLOCK");
    expect(output).toMatch(/end/);
  });

  it("groups participants into Agents, Toolchain, Artifacts boxes", async () => {
    const ctx = await contextOf(fullDsl, "workflow", "implement");
    const output = generateSequenceDiagram(ctx.workflow, ctx.relatedTasks, fullDsl);

    expect(output).toContain("box rgb(200,220,255) Agents");
    expect(output).toContain("box rgb(220,255,220) Toolchain");
    expect(output).toContain("box rgb(255,230,210) Artifacts");
  });

  it("includes description in workflow Note when present", async () => {
    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: ["build"] },
      agents: {
        dev: { role_name: "Developer", purpose: "P", can_write_artifacts: ["code"], can_return_handoffs: ["result"] },
      },
      tasks: {
        "write-code": {
          description: "Write code",
          target_agent: "dev",
          allowed_from_agents: ["dev"],
          workflow: "build",
          input_artifacts: [],
          invocation_handoff: "start",
          result_handoff: "result",
          execution_steps: [
            { id: "w", action: "Write files", produces_artifact: "code" },
          ],
        },
      },
      artifacts: {
        code: { type: "code", owner: "dev", producers: ["dev"], editors: ["dev"], consumers: [], states: ["done"] },
      },
      workflow: {
        build: {
          steps: [
            { type: "handoff", handoff_kind: "delegation", task: "write-code", from_agent: "dev" },
          ],
          description: "Build phase summary",
        },
      },
    });
    const ctx = await contextOf(dsl, "workflow", "build");
    const output = generateSequenceDiagram(ctx.workflow, ctx.relatedTasks, dsl);
    expect(output).toContain("build — Build phase summary");
  });

  it("handles handoff step without task (task-less handoff)", async () => {
    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: ["flow"] },
      agents: {
        mgr: { role_name: "Manager", purpose: "P" },
      },
      workflow: {
        flow: {
          steps: [
            { type: "handoff", handoff_kind: "notify", from_agent: "mgr" },
          ],
        },
      },
    });
    const ctx = await contextOf(dsl, "workflow", "flow");
    const output = generateSequenceDiagram(ctx.workflow, ctx.relatedTasks, dsl);
    expect(output).toContain("sequenceDiagram");
    expect(output).toContain("notify");
  });

  it("emits external_participants as actor/participant in External box", async () => {
    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: ["flow"] },
      agents: {
        dev: { role_name: "Developer", purpose: "P", can_return_handoffs: ["result"] },
      },
      tasks: {
        "do-work": {
          description: "Work",
          target_agent: "dev",
          allowed_from_agents: ["dev"],
          workflow: "flow",
          input_artifacts: [],
          invocation_handoff: "start",
          result_handoff: "result",
        },
      },
      workflow: {
        flow: {
          trigger: "User requests work",
          external_participants: [
            { id: "user", kind: "actor", label: "User", description: "Requester" },
            { id: "ta", kind: "participant", label: "Tech Advisory" },
          ],
          steps: [
            { type: "handoff", handoff_kind: "delegation", task: "do-work", from_agent: "dev" },
          ],
        },
      },
    });
    const ctx = await contextOf(dsl, "workflow", "flow");
    const output = generateSequenceDiagram(ctx.workflow, ctx.relatedTasks, dsl);
    expect(output).toContain("box rgb(255,245,230) External");
    expect(output).toContain("actor user as User");
    expect(output).toContain("participant ta as Tech Advisory");
    expect(output).toContain("user->>"); // trigger arrow
  });

  it("emits opt block for retry on handoff step", async () => {
    const ctx = await contextOf(fullDsl, "workflow", "implement");
    const output = generateSequenceDiagram(ctx.workflow, ctx.relatedTasks, fullDsl);
    expect(output).toContain("opt Lint failures found");
    expect(output).toContain("fix implement-feature");
  });

  it("emits par block for grouped steps", async () => {
    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: ["audit"] },
      agents: {
        arch: { role_name: "Architect", purpose: "P", can_invoke_agents: ["pol1", "pol2"] },
        pol1: { role_name: "Police A", purpose: "P", mode: "read-only", can_return_handoffs: ["result"] },
        pol2: { role_name: "Police B", purpose: "P", mode: "read-only", can_return_handoffs: ["result"] },
      },
      tasks: {
        "audit-a": {
          description: "A",
          target_agent: "pol1",
          allowed_from_agents: ["arch"],
          workflow: "audit",
          input_artifacts: [],
          invocation_handoff: "delegation",
          result_handoff: "result",
        },
        "audit-b": {
          description: "B",
          target_agent: "pol2",
          allowed_from_agents: ["arch"],
          workflow: "audit",
          input_artifacts: [],
          invocation_handoff: "delegation",
          result_handoff: "result",
        },
      },
      workflow: {
        audit: {
          steps: [
            { type: "handoff", handoff_kind: "delegation", task: "audit-a", from_agent: "arch", group: "police-audit" },
            { type: "handoff", handoff_kind: "delegation", task: "audit-b", from_agent: "arch", group: "police-audit" },
          ],
        },
      },
    });
    const ctx = await contextOf(dsl, "workflow", "audit");
    const output = generateSequenceDiagram(ctx.workflow, ctx.relatedTasks, dsl);
    expect(output).toContain("par police-audit");
    expect(output).toContain("and");
    expect(output).toContain("box rgb(255,220,220) Audit");
  });

  it("emits delegate step with task and result arrows", async () => {
    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: ["build"] },
      agents: {
        arch: { role_name: "Architect", purpose: "P", can_invoke_agents: ["dev"] },
        dev: { role_name: "Developer", purpose: "P", can_write_artifacts: ["code"], can_return_handoffs: ["result"] },
      },
      tasks: {
        "write-code": {
          description: "Write code",
          target_agent: "dev",
          allowed_from_agents: ["arch"],
          workflow: "build",
          input_artifacts: [],
          invocation_handoff: "start",
          result_handoff: "result",
          execution_steps: [
            { id: "w", action: "Write files", produces_artifact: "code" },
          ],
        },
      },
      artifacts: {
        code: { type: "code", owner: "dev", producers: ["dev"], editors: ["dev"], consumers: [], states: ["done"] },
      },
      workflow: {
        build: {
          steps: [
            { type: "delegate", task: "write-code", from_agent: "arch" },
          ],
        },
      },
    });
    const ctx = await contextOf(dsl, "workflow", "build");
    const output = generateSequenceDiagram(ctx.workflow, ctx.relatedTasks, dsl);
    expect(output).toContain("delegate write-code");
    expect(output).toContain("result");
    expect(output).toContain("[W] Write files");
  });

  it("emits gate step as self-note on last from_agent", async () => {
    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: ["review"] },
      agents: {
        arch: { role_name: "Architect", purpose: "P", can_invoke_agents: ["dev"] },
        dev: { role_name: "Developer", purpose: "P", can_return_handoffs: ["result"] },
      },
      tasks: {
        "do-work": {
          description: "Work",
          target_agent: "dev",
          allowed_from_agents: ["arch"],
          workflow: "review",
          input_artifacts: [],
          invocation_handoff: "start",
          result_handoff: "result",
        },
      },
      handoff_types: {
        "evidence-gate": {
          version: 1,
          schema: { type: "object", properties: { verdict: { type: "string" } } },
        },
      },
      workflow: {
        review: {
          steps: [
            { type: "delegate", task: "do-work", from_agent: "arch" },
            { type: "gate", gate_kind: "evidence-gate" },
          ],
        },
      },
    });
    const ctx = await contextOf(dsl, "workflow", "review");
    const output = generateSequenceDiagram(ctx.workflow, ctx.relatedTasks, dsl);
    expect(output).toContain("delegate do-work");
    expect(output).toContain("evidence-gate");
  });

  it("emits retry block for delegate step", async () => {
    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: ["build"] },
      agents: {
        arch: { role_name: "Architect", purpose: "P", can_invoke_agents: ["dev"] },
        dev: { role_name: "Developer", purpose: "P", can_return_handoffs: ["result"] },
      },
      tasks: {
        "write-code": {
          description: "Write code",
          target_agent: "dev",
          allowed_from_agents: ["arch"],
          workflow: "build",
          input_artifacts: [],
          invocation_handoff: "start",
          result_handoff: "result",
        },
      },
      workflow: {
        build: {
          steps: [
            {
              type: "delegate",
              task: "write-code",
              from_agent: "arch",
              retry: { condition: "Lint failures", fix_task: "write-code" },
            },
          ],
        },
      },
    });
    const ctx = await contextOf(dsl, "workflow", "build");
    const output = generateSequenceDiagram(ctx.workflow, ctx.relatedTasks, dsl);
    expect(output).toContain("opt Lint failures");
    expect(output).toContain("fix write-code");
  });

  it("emits par block for grouped delegate steps", async () => {
    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: ["audit"] },
      agents: {
        arch: { role_name: "Architect", purpose: "P", can_invoke_agents: ["pol1", "pol2"] },
        pol1: { role_name: "Police A", purpose: "P", mode: "read-only", can_return_handoffs: ["result"] },
        pol2: { role_name: "Police B", purpose: "P", mode: "read-only", can_return_handoffs: ["result"] },
      },
      tasks: {
        "audit-a": {
          description: "A",
          target_agent: "pol1",
          allowed_from_agents: ["arch"],
          workflow: "audit",
          input_artifacts: [],
          invocation_handoff: "delegation",
          result_handoff: "result",
        },
        "audit-b": {
          description: "B",
          target_agent: "pol2",
          allowed_from_agents: ["arch"],
          workflow: "audit",
          input_artifacts: [],
          invocation_handoff: "delegation",
          result_handoff: "result",
        },
      },
      workflow: {
        audit: {
          steps: [
            { type: "delegate", task: "audit-a", from_agent: "arch", group: "police-audit" },
            { type: "delegate", task: "audit-b", from_agent: "arch", group: "police-audit" },
          ],
        },
      },
    });
    const ctx = await contextOf(dsl, "workflow", "audit");
    const output = generateSequenceDiagram(ctx.workflow, ctx.relatedTasks, dsl);
    expect(output).toContain("par police-audit");
    expect(output).toContain("and");
    expect(output).toContain("box rgb(255,220,220) Audit");
  });

  it("generates sequence diagram with delegate and gate from fixture", async () => {
    const ctx = await contextOf(fullDsl, "workflow", "specify");
    const output = generateSequenceDiagram(ctx.workflow, ctx.relatedTasks, fullDsl);
    expect(output).toContain("sequenceDiagram");
    expect(output).toContain("delegate run-spec-lint");
    expect(output).toContain("evidence-gate-verdict");
  });

  it("separates read-only agents into Audit box", async () => {
    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: ["check"] },
      agents: {
        mgr: { role_name: "Manager", purpose: "P", can_invoke_agents: ["auditor"] },
        auditor: { role_name: "Auditor", purpose: "P", mode: "read-only", can_return_handoffs: ["result"] },
      },
      tasks: {
        "run-audit": {
          description: "Audit",
          target_agent: "auditor",
          allowed_from_agents: ["mgr"],
          workflow: "check",
          input_artifacts: [],
          invocation_handoff: "delegation",
          result_handoff: "result",
        },
      },
      workflow: {
        check: {
          steps: [
            { type: "handoff", handoff_kind: "delegation", task: "run-audit", from_agent: "mgr" },
          ],
        },
      },
    });
    const ctx = await contextOf(dsl, "workflow", "check");
    const output = generateSequenceDiagram(ctx.workflow, ctx.relatedTasks, dsl);
    expect(output).toContain("box rgb(200,220,255) Agents");
    expect(output).toContain("box rgb(255,220,220) Audit");
  });
});

describe("the tables of the phases (overviewFlowchart of agent.dsl, in the context of the system)", () => {
  it("generates Agent/Artifact/Tool × Phase matrix tables", async () => {
    const output = (await contextOf(fullDsl, "system", "system")).overviewFlowchart as string;
    expect(output).toContain("#### Agent × Phase");
    expect(output).toContain("#### Artifact × Phase");
    expect(output).toContain("#### Tool × Phase");
    expect(output).toContain("implement");
  });

  it("shows operation types (delegate, execute, R, W, V) in cells", async () => {
    const output = (await contextOf(fullDsl, "system", "system")).overviewFlowchart as string;
    expect(output).toContain("delegate");
    expect(output).toContain("execute");
    expect(output).toMatch(/\bR\b/);
    expect(output).toMatch(/\bW\b/);
  });

  it("is what the helper overviewFlowchart renders in a template of the system, at the top and in a block", async () => {
    const context = await contextOf(fullDsl, "system", "system");
    const template = "{{{overviewFlowchart dsl}}}|{{#each system.default_workflow_order}}{{#if @first}}{{{overviewFlowchart ../dsl}}}{{/if}}{{/each}}";
    expect((await templateRenderer(fullDsl))(template, context)).toBe(`${context.overviewFlowchart}|${context.overviewFlowchart}`);
  });
});

describe("linter: artifact-ownership", () => {
  it("warns when agent produces artifact but is not in producers/editors", async () => {
    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: ["w"] },
      agents: {
        dev: { role_name: "Dev", purpose: "P", can_write_artifacts: ["doc"], can_return_handoffs: ["r"] },
      },
      tasks: {
        "write-doc": {
          description: "Write doc",
          target_agent: "dev",
          allowed_from_agents: ["dev"],
          workflow: "w",
          input_artifacts: [],
          invocation_handoff: "start",
          result_handoff: "r",
          execution_steps: [
            { id: "s1", action: "Write", produces_artifact: "doc" },
          ],
        },
      },
      artifacts: {
        doc: { type: "document", owner: "other", producers: ["other"], editors: [], consumers: [], states: ["draft"] },
      },
      workflow: { w: { steps: [] } },
    });
    const diagnostics = await lintDiagnosticsOf(dsl, "artifact-ownership");
    expect(diagnostics.length).toBeGreaterThan(0);
    expect(diagnostics[0].ruleId).toBe("artifact-ownership");
    expect(diagnostics[0].message).toContain("produces artifact");
  });
});

describe("linter: tool-commands", () => {
  it("errors when command reads non-existent artifact", async () => {
    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: ["w"] },
      agents: {
        dev: { role_name: "Dev", purpose: "P", can_execute_tools: ["t1"] },
      },
      tools: {
        t1: {
          kind: "cli",
          invokable_by: ["dev"],
          commands: [
            { command: "run", category: "verification", reads: ["nonexistent"], writes: [] },
          ],
        },
      },
      workflow: { w: { steps: [] } },
    });
    const diagnostics = await lintDiagnosticsOf(dsl, "tool-commands");
    expect(diagnostics.length).toBeGreaterThan(0);
    expect(diagnostics[0].ruleId).toBe("tool-commands");
    expect(diagnostics[0].message).toContain("nonexistent");
  });

  it("warns when command writes artifact not in output_artifacts", async () => {
    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: ["w"] },
      agents: {
        dev: { role_name: "Dev", purpose: "P", can_execute_tools: ["t1"] },
      },
      artifacts: {
        report: { type: "report", owner: "dev", producers: ["dev"], editors: [], consumers: [], states: ["done"] },
      },
      tools: {
        t1: {
          kind: "cli",
          invokable_by: ["dev"],
          output_artifacts: [],
          commands: [
            { command: "gen", category: "generation", reads: [], writes: ["report"] },
          ],
        },
      },
      workflow: { w: { steps: [] } },
    });
    const diagnostics = await lintDiagnosticsOf(dsl, "tool-commands");
    const writeWarning = diagnostics.find((d: { message: string }) => d.message.includes("output_artifacts"));
    expect(writeWarning).toBeDefined();
  });
});

/**
 * The configuration of a render with bindings in `outputDir`: a configuration file `<name>.config.yaml` that names the
 * DSL `<name>.yaml`, the binding files of `bindings` (by their names) and the active guardrail policy `policy`.
 */
function configurationOf(name: string, bindings: Record<string, unknown>, policy: string): ConfigurationRun {
  mkdirSync(outputDir, { recursive: true });
  const config = join(outputDir, `${name}.config.yaml`);
  writeFileSync(config, `dsl: ./${name}.yaml\nbindings: [${Object.keys(bindings).map((b) => `./${b}`).join(", ")}]\nactive_guardrail_policy: ${policy}\n`, "utf8");
  return { config, dsl: join(outputDir, `${name}.yaml`), bindings: Object.entries(bindings).map(([file, binding]) => ({ filePath: join(outputDir, file), binding })) };
}

describe("renderFromConfig with bindings", () => {
  it("passes bindings to system context template", async () => {
    const templatePath = join(outputDir, "binding-test.md.hbs");
    const outputPath = join(outputDir, "binding-test.md");
    mkdirSync(outputDir, { recursive: true });
    writeFileSync(templatePath, "{{#if guardrailEnforcement}}HAS_ENFORCEMENT{{else}}NO_ENFORCEMENT{{/if}}", "utf8");

    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: ["implement"] },
      guardrails: {
        "no-force-push": { description: "No force push", scope: { tools: ["t1"] }, tags: [] },
      },
      guardrail_policies: {
        main: { rules: [{ guardrail: "no-force-push", severity: "critical", action: "block" }] },
      },
    });

    const targets: ResolvedRenderTarget[] = [
      { template: templatePath, context: "system", output: outputPath },
    ];

    const configuration = configurationOf("binding-test", {
      "test.yaml": {
        software: "cursor",
        version: 1 as const,
        guardrail_impl: {
          "no-force-push": {
            checks: [{ matcher: { type: "command_regex" as const, pattern: "force" } }],
          },
        },
      },
    }, "main");

    const files = await renderFromConfig(dsl, targets, { configuration });

    expect(files).toHaveLength(1);
    const content = readFileSync(outputPath, "utf8");
    expect(content).toBe("HAS_ENFORCEMENT");
  });

  it("renders without enforcement when no bindings", async () => {
    const templatePath = join(outputDir, "no-binding-test.md.hbs");
    const outputPath = join(outputDir, "no-binding-test.md");
    mkdirSync(outputDir, { recursive: true });
    writeFileSync(templatePath, "{{#if guardrailEnforcement}}HAS{{else}}NONE{{/if}}", "utf8");

    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: ["implement"] },
    });

    const targets: ResolvedRenderTarget[] = [
      { template: templatePath, context: "system", output: outputPath },
    ];

    const files = await renderFromConfig(dsl, targets);
    expect(files).toHaveLength(1);
    const content = readFileSync(outputPath, "utf8");
    expect(content).toBe("NONE");
  });
});

describe("guardrailCoverageMatrix helper", () => {
  it("generates markdown table from enforcement data", async () => {
    const templatePath = join(outputDir, "matrix-test.md.hbs");
    const outputPath = join(outputDir, "matrix-test.md");
    mkdirSync(outputDir, { recursive: true });
    writeFileSync(templatePath, "{{{guardrailCoverageMatrix}}}", "utf8");

    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: ["implement"] },
      guardrails: {
        "no-force-push": { description: "No force push", scope: { tools: ["editor"] }, tags: [] },
      },
      guardrail_policies: {
        main: { rules: [{ guardrail: "no-force-push", severity: "critical", action: "block" }] },
      },
    });

    const targets: ResolvedRenderTarget[] = [
      { template: templatePath, context: "system", output: outputPath },
    ];

    const files = await renderFromConfig(dsl, targets, {
      configuration: configurationOf("matrix-test", { "b.yaml": { software: "cursor", version: 1 as const } }, "main"),
    });

    expect(files).toHaveLength(1);
    const content = readFileSync(outputPath, "utf8");
    expect(content).toContain("no-force-push");
    expect(content).toContain("critical");
    expect(content).toContain("block");
    expect(content).toContain("editor");
  });

  it("shows a conditional action (an object) as its JSON text in both tables", async () => {
    const templatePath = join(outputDir, "conditional-matrix.md.hbs");
    const outputPath = join(outputDir, "conditional-matrix.md");
    mkdirSync(outputDir, { recursive: true });
    writeFileSync(templatePath, "{{{guardrailCoverageMatrix}}}\n{{{taskGuardrailMatrix}}}", "utf8");

    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: ["implement"], states: ["release"] },
      agents: { dev: { role_name: "Developer", purpose: "Implements" } },
      tasks: { build: { description: "Build", target_agent: "dev", allowed_from_agents: ["dev"], workflow: "implement", input_artifacts: [], invocation_handoff: "h", result_handoff: "h" } },
      handoff_types: { h: { version: 1, schema: { type: "object" } } },
      workflow: { implement: { steps: [{ type: "delegate", task: "build", from_agent: "dev" }] } },
      guardrails: {
        "no-force-push": { description: "No force push", scope: { tasks: ["build"] }, tags: [] },
      },
      guardrail_policies: {
        main: { rules: [{ guardrail: "no-force-push", severity: "critical", action: { default: "warn", when: { release: "block" } } }] },
      },
    });

    const targets: ResolvedRenderTarget[] = [
      { template: templatePath, context: "system", output: outputPath },
    ];
    await renderFromConfig(dsl, targets, {
      configuration: configurationOf("conditional-matrix", { "b.yaml": { software: "cursor", version: 1 as const } }, "main"),
    });

    const content = readFileSync(outputPath, "utf8");
    const action = '{"default":"warn","when":{"release":"block"}}';
    expect(content).toContain(`| no-force-push | critical | ${action} |`);
    expect(content).toContain(`| build | ${action} |`);
    expect(content).not.toContain("[object Object]");
  });

  it("returns empty string when no enforcement data", async () => {
    const templatePath = join(outputDir, "empty-matrix.md.hbs");
    const outputPath = join(outputDir, "empty-matrix.md");
    mkdirSync(outputDir, { recursive: true });
    writeFileSync(templatePath, "START{{{guardrailCoverageMatrix}}}END", "utf8");

    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: ["implement"] },
    });

    const targets: ResolvedRenderTarget[] = [
      { template: templatePath, context: "system", output: outputPath },
    ];

    const files = await renderFromConfig(dsl, targets);
    expect(files).toHaveLength(1);
    const content = readFileSync(outputPath, "utf8");
    expect(content).toBe("STARTEND");
  });
});

describe("expandOutputPath", () => {
  it("expands {context.id} without entity", async () => {
    const result = expandOutputPath("out/{agent.id}/file.md", "agent", "my-agent");
    expect(result).toBe("out/my-agent/file.md");
  });

  it("expands {context.id} with entity", async () => {
    const entity = { role_name: "architect", "x-claude-path": "backend" };
    const result = expandOutputPath("out/{agent.id}/file.md", "agent", "my-agent", entity);
    expect(result).toBe("out/my-agent/file.md");
  });

  it("expands standard fields from entity", async () => {
    const entity = { role_name: "architect", "x-claude-path": "backend" };
    const result = expandOutputPath("{agent.role_name}/file.md", "agent", "my-agent", entity);
    expect(result).toBe("architect/file.md");
  });

  it("expands x-* extension fields from entity", async () => {
    const entity = { role_name: "architect", "x-claude-path": "packages/backend" };
    const result = expandOutputPath("../{agent.x-claude-path}/CLAUDE.md", "agent", "my-agent", entity);
    expect(result).toBe("../packages/backend/CLAUDE.md");
  });

  it("leaves pattern unresolved when field is undefined", async () => {
    const entity = { role_name: "architect" };
    const result = expandOutputPath("../{agent.x-claude-path}/CLAUDE.md", "agent", "my-agent", entity);
    expect(result).toBe("../{agent.x-claude-path}/CLAUDE.md");
  });

  it("leaves pattern unresolved when entity is undefined", async () => {
    const result = expandOutputPath("../{agent.x-claude-path}/CLAUDE.md", "agent", "my-agent");
    expect(result).toBe("../{agent.x-claude-path}/CLAUDE.md");
  });

  it("leaves pattern unresolved when field value is not a string", async () => {
    const entity = { "x-path": 123 };
    const result = expandOutputPath("../{agent.x-path}/CLAUDE.md", "agent", "my-agent", entity);
    expect(result).toBe("../{agent.x-path}/CLAUDE.md");
  });

  it("expands multiple different fields in one pattern", async () => {
    const entity = { "x-claude-path": "frontend", role_name: "dev" };
    const result = expandOutputPath("{agent.x-claude-path}/{agent.role_name}/{agent.id}.md", "agent", "ui-agent", entity);
    expect(result).toBe("frontend/dev/ui-agent.md");
  });

  it("works with guardrail context", async () => {
    const entity = { severity: "critical" };
    const result = expandOutputPath("guardrails/{guardrail.id}/{guardrail.severity}.md", "guardrail", "no-force-push", entity);
    expect(result).toBe("guardrails/no-force-push/critical.md");
  });

  it("rejects an entity id containing a '..' segment", async () => {
    expect(() => expandOutputPath("out/agents/{agent.id}.md", "agent", "../escaped/dummy")).toThrow(
      /\{agent\.id\} of agent "\.\.\/escaped\/dummy" must not contain/,
    );
  });

  it("rejects a field value containing a '..' segment", async () => {
    const entity = { "x-claude-path": "packages/../../outside" };
    expect(() => expandOutputPath("../{agent.x-claude-path}/CLAUDE.md", "agent", "my-agent", entity)).toThrow(
      /\{agent\.x-claude-path\}/,
    );
  });

  it("rejects a backslash-separated '..' segment", async () => {
    expect(() => expandOutputPath("out/{agent.id}.md", "agent", "..\\escaped")).toThrow(/\{agent\.id\}/);
  });

  it("rejects an absolute value", async () => {
    const entity = { "x-path": "/etc/cron.d/job" };
    expect(() => expandOutputPath("{agent.x-path}.md", "agent", "my-agent", entity)).toThrow(/\{agent\.x-path\}/);
  });

  it("accepts dots that are not a '..' segment", async () => {
    expect(expandOutputPath("out/{agent.id}.md", "agent", "implementer.api..v2")).toBe("out/implementer.api..v2.md");
  });
});

describe("renderFromConfig output path containment", () => {
  const containDir = join(tmpdir(), "agc-contain-output");

  afterAll(() => {
    rmSync(containDir, { recursive: true, force: true });
  });

  it("fails without writing outside the output pattern prefix", async () => {
    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: [] },
      agents: { "../escaped/dummy": { role_name: "D", purpose: "P" } },
    });
    const targets = [agentTarget(join(templateDir, "agent-prompt.md.hbs"), join(containDir, "agents", "{agent.id}.md"))];
    await expect(renderFromConfig(dsl, targets)).rejects.toThrow(/must not contain/);
    expect(existsSync(join(containDir, "escaped", "dummy.md"))).toBe(false);
  });
});

describe("renderFromConfig dryRun", () => {
  const dryDir = join(tmpdir(), "agc-dry-run-output");

  afterAll(() => {
    rmSync(dryDir, { recursive: true, force: true });
  });

  it("returns the output paths without writing files", async () => {
    const targets = [
      agentTarget(join(templateDir, "agent-prompt.md.hbs"), join(dryDir, "{agent.id}.md")),
      systemTarget(join(templateDir, "overview.md.hbs"), join(dryDir, "overview.md")),
    ];
    const files = await renderFromConfig(fullDsl, targets, { dryRun: true });
    expect(files).toContain(join(dryDir, "main-architect.md"));
    expect(files).toContain(join(dryDir, "overview.md"));
    expect(existsSync(dryDir)).toBe(false);
  });

  it("does not delete an existing file for skip_empty", async () => {
    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: [] },
      agents: { dev: { role_name: "Dev", purpose: "P", can_execute_tools: ["without-script"] } },
      tools: { "without-script": { kind: "cli", invokable_by: ["dev"] } },
    });
    const stale = join(dryDir, "without-script.sh");
    mkdirSync(dryDir, { recursive: true });
    writeFileSync(stale, "stale", "utf8");
    const targets = [toolTarget(join(templateDir, "tool-script.sh.hbs"), join(dryDir, "{tool.id}.sh"), { skip_empty: true })];
    await renderFromConfig(dsl, targets, { dryRun: true });
    expect(readFileSync(stale, "utf8")).toBe("stale");
  });
});

describe("hasUnresolvedPathVars", () => {
  it("returns false for fully resolved path", async () => {
    expect(hasUnresolvedPathVars("out/my-agent/file.md")).toBe(false);
  });

  it("returns true for path with unresolved variable", async () => {
    expect(hasUnresolvedPathVars("../{agent.x-claude-path}/CLAUDE.md")).toBe(true);
  });

  it("returns true for path with multiple unresolved variables", async () => {
    expect(hasUnresolvedPathVars("{agent.x-path}/{agent.name}/file.md")).toBe(true);
  });

  it("returns false for path with no braces", async () => {
    expect(hasUnresolvedPathVars("simple/path/file.md")).toBe(false);
  });
});

describe("renderFromConfig - unresolved path skipping", () => {
  it("skips rendering when output path has unresolved variables", async () => {
    const templatePath = join(outputDir, "skip-unresolved.hbs");
    mkdirSync(outputDir, { recursive: true });
    writeFileSync(templatePath, "content for {{agent.id}}", "utf8");

    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: ["implement"] },
      agents: {
        "agent-with-path": { role_name: "Dev", purpose: "dev", "x-claude-path": "packages/app" },
        "agent-without-path": { role_name: "Reviewer", purpose: "review" },
      },
    });

    const targets: ResolvedRenderTarget[] = [
      {
        template: templatePath,
        context: "agent",
        output: join(outputDir, "{agent.x-claude-path}/CLAUDE.md"),
      },
    ];

    const files = await renderFromConfig(dsl, targets);
    expect(files).toHaveLength(1);
    expect(files[0]).toContain("packages/app/CLAUDE.md");
  });

  it("renders all agents when all paths resolve", async () => {
    const templatePath = join(outputDir, "all-resolve.hbs");
    mkdirSync(outputDir, { recursive: true });
    writeFileSync(templatePath, "hi {{agent.id}}", "utf8");

    const dsl = dslOf({
      version: 1,
      system: { id: "s", name: "S", default_workflow_order: ["implement"] },
      agents: {
        "a1": { role_name: "Dev", purpose: "dev", "x-claude-path": "pkg/a" },
        "a2": { role_name: "QA", purpose: "qa", "x-claude-path": "pkg/b" },
      },
    });

    const targets: ResolvedRenderTarget[] = [
      {
        template: templatePath,
        context: "agent",
        output: join(outputDir, "{agent.x-claude-path}/out.md"),
      },
    ];

    const files = await renderFromConfig(dsl, targets);
    expect(files).toHaveLength(2);
  });
});
