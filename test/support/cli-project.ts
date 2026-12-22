/** A temporary project of files that the built CLI (dist/cli.js) runs in. */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { afterEach } from "vitest";

const exec = promisify(execFile);
const cliPath = resolve(import.meta.dirname, "../../dist/cli.js");
const created: string[] = [];

afterEach(async () => {
  await Promise.all(created.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

export async function project(files: Record<string, string>) {
  const dir = await mkdtemp(join(tmpdir(), "agc-project-"));
  created.push(dir);
  const write = async (path: string, text: string): Promise<void> => {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), text, "utf8");
  };
  for (const [path, text] of Object.entries(files)) await write(path, text);
  return {
    dir,
    write,
    read: (path: string) => readFile(join(dir, path), "utf8"),
    exists: (path: string) => existsSync(join(dir, path)),
    async run(...args: string[]): Promise<{ stdout: string; stderr: string; exitCode: number }> {
      try {
        const { stdout, stderr } = await exec("node", [cliPath, ...args], { cwd: dir, timeout: 30000 });
        return { stdout, stderr, exitCode: 0 };
      } catch (err) {
        const e = err as { stdout?: string; stderr?: string; code?: number };
        return { stdout: e.stdout ?? "", stderr: e.stderr ?? "", exitCode: e.code ?? 1 };
      }
    },
  };
}

/** A DSL with two guardrails that the policy `default` enforces, and one agent. */
export const GUARDRAIL_DSL = `version: 1
system:
  id: sys
  name: Sys
  default_workflow_order: []
agents:
  dev:
    role_name: Dev
    purpose: develops
guardrails:
  g1: { description: g1, scope: {} }
  g2: { description: g2, scope: {} }
guardrail_policies:
  default:
    description: default
    rules:
      - { guardrail: g1, severity: mandatory, action: block }
      - { guardrail: g2, severity: mandatory, action: block }
`;

export const GUARDRAIL_CONFIG = `dsl: ./dsl.yaml
bindings: [./a.yaml]
active_guardrail_policy: default
`;

/** A binding file of `software` that implements `guardrail` with the given outputs (and renders). */
export function binding(software: string, guardrail: string, outputs: Record<string, unknown>, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    software,
    version: 1,
    guardrail_impl: { [guardrail]: { checks: [{ message: guardrail }] } },
    outputs,
    ...extra,
  });
}
