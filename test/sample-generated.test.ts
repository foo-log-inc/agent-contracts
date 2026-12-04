import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createProgram } from "../src/generated/cli-contract/program.js";
import { handlers } from "../src/cli/handlers.js";

/**
 * The generated files that are committed under sample/ are what `generate guardrails` writes for
 * sample/agent-contracts.config.yaml. `policy.json` is merged into an existing file (mode: patch), so the
 * generation starts without it: the committed file is the result of the first generation.
 */
const SAMPLE = resolve(import.meta.dirname, "../sample");
const GENERATED = [
  ".cursor/hooks/guardrail-hook.sh",
  ".cursor/guardrails/policy.json",
  ".observ/config/guardrail-events.yaml",
  "scripts/git-hooks/pre-commit",
  "scripts/git-hooks/pre-push",
];

describe("sample: committed generated files match the generator", () => {
  let work: string;

  beforeAll(async () => {
    work = mkdtempSync(join(tmpdir(), "agent-contracts-sample-"));
    cpSync(SAMPLE, join(work, "sample"), {
      recursive: true,
      filter: (source) => !source.endsWith(join(".cursor", "guardrails", "policy.json")),
    });
    const stdout = vi.spyOn(process.stdout, "write").mockReturnValue(true);
    try {
      await createProgram(handlers, "0.0.0").parseAsync([
        "node", "agent-contracts", "generate", "guardrails",
        "-c", join(work, "sample", "agent-contracts.config.yaml"),
      ]);
    } finally {
      stdout.mockRestore();
    }
    expect(process.exitCode ?? 0).toBe(0);
  });

  afterAll(() => {
    if (work) rmSync(work, { recursive: true, force: true });
  });

  it.each(GENERATED)("%s equals the generated output", (file) => {
    expect(readFileSync(join(SAMPLE, file), "utf8")).toBe(readFileSync(join(work, "sample", file), "utf8"));
  });
});

describe("sample: generating again does not change the generated files", () => {
  it("generate guardrails on the committed sample leaves every generated file as it is", async () => {
    const work = mkdtempSync(join(tmpdir(), "agent-contracts-sample-again-"));
    try {
      cpSync(SAMPLE, join(work, "sample"), { recursive: true });
      const stdout = vi.spyOn(process.stdout, "write").mockReturnValue(true);
      try {
        await createProgram(handlers, "0.0.0").parseAsync([
          "node", "agent-contracts", "generate", "guardrails",
          "-c", join(work, "sample", "agent-contracts.config.yaml"),
        ]);
      } finally {
        stdout.mockRestore();
      }
      for (const file of GENERATED) {
        expect(readFileSync(join(work, "sample", file), "utf8"), file).toBe(readFileSync(join(SAMPLE, file), "utf8"));
      }
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });
});
