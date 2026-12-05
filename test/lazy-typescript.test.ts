import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

/**
 * Checking a document against the Contracts does not load `typescript`: the Contracts of agent-contracts have no
 * Behavior, and ssot-contracts loads `typescript` and behavior-contracts only for a Contract that has one. The
 * process runs with a hook (`module.registerHooks`) that makes the resolution of `typescript` fail.
 */
const ROOT = join(__dirname, "..");

function run(preload: string[]): { status: number | null; stdout: string; stderr: string } {
  const args = [...preload.flatMap((p) => ["--import", p]), "--import", "tsx", "test/support/check-sample-document.ts", "sample/agent-contracts.yaml"];
  return spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8" });
}

describe("checking a document does not load typescript", () => {
  it("validates the sample with the resolution of typescript forbidden", () => {
    const result = run(["./test/support/forbid-typescript.mjs"]);
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(result.stdout).toBe("0 valid\n");
  });

  it("the hook does fail a process that resolves typescript (negative control)", () => {
    const result = spawnSync(
      process.execPath,
      ["--import", "./test/support/forbid-typescript.mjs", "--input-type=module", "--eval", 'await import("typescript")'],
      { cwd: ROOT, encoding: "utf8" },
    );
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("typescript was loaded");
  });
});
