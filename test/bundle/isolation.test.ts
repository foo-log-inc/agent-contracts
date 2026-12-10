import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execSync, execFileSync } from "node:child_process";
import { mkdtempSync, cpSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { BIN, copyCli } from "../support/bundle.js";

const ROOT = join(__dirname, "..", "..");
const BUNDLE_PATH = join(ROOT, BIN);

describe("bundle-isolation", () => {
  let tempDir: string;
  let cli: string;

  beforeAll(() => {
    if (!existsSync(BUNDLE_PATH)) {
      execSync("node esbuild.bundle.mjs", { cwd: ROOT });
    }

    tempDir = mkdtempSync(join(tmpdir(), "agent-contracts-test-"));
    cli = copyCli(tempDir);

    if (existsSync(join(ROOT, "agent-contracts.config.yaml"))) {
      cpSync(join(ROOT, "agent-contracts.config.yaml"), join(tempDir, "agent-contracts.config.yaml"));
    } else {
      writeFileSync(
        join(tempDir, "agent-contracts.config.yaml"),
        "dsl: dsl_base/agent-contracts.yaml\naudit:\n  adapter: openai\n",
      );
    }
    if (existsSync(join(ROOT, "dsl_base"))) {
      cpSync(join(ROOT, "dsl_base"), join(tempDir, "dsl_base"), { recursive: true });
    }
    if (existsSync(join(ROOT, "sample"))) {
      cpSync(join(ROOT, "sample"), join(tempDir, "sample"), { recursive: true });
    }

    writeFileSync(
      join(tempDir, "package.json"),
      JSON.stringify({ name: "bundle-test", version: "1.0.0", type: "module" }),
    );

    execSync("npm install @openai/agents --legacy-peer-deps", {
      cwd: tempDir,
      stdio: "pipe",
    });
  }, 60_000);

  afterAll(() => {
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  });

  it("starts without agent-contracts-runtime installed globally", () => {
    const output = execFileSync("node", [cli, "--version"], {
      cwd: tempDir,
      encoding: "utf8",
    });
    expect(output.trim()).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("constructs LLM prompt from isolated directory (--show-prompt)", () => {
    const result = execFileSync(
      "node",
      [cli, "audit", "--adapter", "openai", "--show-prompt"],
      {
        cwd: tempDir,
        encoding: "utf8",
        timeout: 10_000,
      },
    );
    expect(result).toBeTruthy();
    expect(result.length).toBeGreaterThan(100);
  }, 30_000);

  it("runs LLM audit with openai adapter", () => {
    if (!process.env.OPENAI_API_KEY || !process.env.CI_BUNDLE_LLM_TEST) {
      return;
    }

    const output = execFileSync(
      "node",
      [cli, "audit", "--adapter", "openai"],
      {
        cwd: tempDir,
        encoding: "utf8",
        timeout: 120_000,
        env: { ...process.env, NODE_ENV: "test" },
      },
    );
    expect(output).toBeTruthy();
  }, 130_000);
});
