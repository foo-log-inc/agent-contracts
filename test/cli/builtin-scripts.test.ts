/** The scripts of builtin:git-hook and builtin:recorder pass each event name of event_mapping as the string it is. */
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { binding, GUARDRAIL_CONFIG, GUARDRAIL_DSL, project } from "../support/cli-project.js";

const NAMES = ["git:pre-commit", `push $HOME "quoted" 'single' $& \`x\``, "commit\nsecond line"];

describe("builtin scripts", () => {
  it("builtin:git-hook emits each event name as it is", async () => {
    const eventMapping = Object.fromEntries(NAMES.map((name) => [name, { spans: [{ axis: "trace", name: "s", lifecycle: "point" }] }]));
    const p = await project({
      "dsl.yaml": GUARDRAIL_DSL,
      "agent-contracts.config.yaml": GUARDRAIL_CONFIG,
      "a.yaml": binding("app", "g1", { hook: { target: "out/hook.sh", template: "builtin:git-hook" } }, {
        event_mapping: eventMapping,
        reporting: { commands: { emit: `printf '%s\\0' "$event_name"` } },
      }),
    });

    expect((await p.run("generate", "guardrails")).exitCode).toBe(0);

    expect(execFileSync("sh", [join(p.dir, "out/hook.sh")], { cwd: p.dir }).toString().split("\0")).toEqual([...NAMES, ""]);
  });

  it("builtin:recorder lists each event name in one comment line", async () => {
    const p = await project({
      "dsl.yaml": GUARDRAIL_DSL,
      "agent-contracts.config.yaml": GUARDRAIL_CONFIG,
      "a.yaml": binding("app", "g1", { recorder: { target: "out/recorder.sh", template: "builtin:recorder" } }, {
        event_mapping: { "commit\nsecond line": { spans: [] } },
      }),
    });

    expect((await p.run("generate", "guardrails")).exitCode).toBe(0);

    expect(await p.read("out/recorder.sh")).toContain("#   commit second line\n");
  });
});
