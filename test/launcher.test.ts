import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { copyCli } from "./support/bundle.js";

/**
 * The command of the package (src/launcher.ts, the bin) turns on the compile cache of Node.js and runs the CLI: where the
 * cache can be written, it is written (below the temporary directory, without NODE_COMPILE_CACHE); where it cannot, the
 * CLI runs without it and its output is the same.
 */
const ROOT = join(__dirname, "..");
const VERSION = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string }).version;

describe("the command turns on the compile cache of Node.js", () => {
  let dir: string;
  let cli: string;

  beforeAll(() => {
    execSync("node esbuild.bundle.mjs", { cwd: ROOT, stdio: "pipe" });
    dir = mkdtempSync(join(tmpdir(), "agent-contracts-launcher-"));
    cli = copyCli(join(dir, "package"));
    // A regular file: no directory can be created below it, whoever runs the test.
    writeFileSync(join(dir, "file"), "");
  }, 60_000);

  afterAll(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  /** Runs `--version` of the command with only PATH and `env` in its environment. */
  const version = (env: Record<string, string>) =>
    spawnSync(process.execPath, [cli, "--version"], { cwd: dir, env: { PATH: process.env.PATH ?? "", ...env }, encoding: "utf8" });

  it("writes the cache below the temporary directory when it can", () => {
    const tmp = join(dir, "tmp");
    mkdirSync(tmp);
    const result = version({ TMPDIR: tmp });
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(`${VERSION}\n`);
    const cache = join(tmp, "node-compile-cache");
    expect(existsSync(cache)).toBe(true);
    expect(readdirSync(cache, { recursive: true }).length).toBeGreaterThan(0);
  });

  it("runs with the same output when the temporary directory cannot hold the cache", () => {
    const result = version({ TMPDIR: join(dir, "file", "tmp") });
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(`${VERSION}\n`);
  });

  it("runs with the same output when neither NODE_COMPILE_CACHE nor the temporary directory can hold the cache", () => {
    const result = version({ TMPDIR: join(dir, "file", "tmp"), NODE_COMPILE_CACHE: join(dir, "file", "cache") });
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(`${VERSION}\n`);
  });
});
