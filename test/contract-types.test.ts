import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

/**
 * src/generated/contract-types.ts is what `ssot-contracts types` generates from the Contracts of contracts/ (the
 * script `npm run types:generate`). `--check` writes nothing and fails with `drift` when the file differs from the
 * generated text, so a Contract changed without regenerating the types fails here.
 */
const ROOT = join(__dirname, "..");
const BIN = join(ROOT, "node_modules", "ssot-contracts", "dist", "bin.js");

function types(args: string[]): { status: number | null; stdout: string } {
  const result = spawnSync(process.execPath, [BIN, "types", "--out", "src/generated/contract-types.ts", "--defaults-required", ...args], {
    cwd: ROOT,
    encoding: "utf8",
  });
  return { status: result.status, stdout: result.stdout };
}

describe("the generated types match the Contracts", () => {
  it("the generated file is up to date (`types:check`)", () => {
    const result = types(["--check"]);
    expect(result.stdout).toContain('"status": "unchanged"');
    expect(result.status).toBe(0);
  });

  it("a generation without --defaults-required differs from the file (negative control)", () => {
    const result = spawnSync(
      process.execPath,
      [BIN, "types", "--out", "src/generated/contract-types.ts", "--check"],
      { cwd: ROOT, encoding: "utf8" },
    );
    expect(result.status).not.toBe(0);
    expect(result.stdout).toContain("drift");
  });
});
