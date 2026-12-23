import { describe, it, expect, vi } from "vitest";
import { enumerateProjectFiles } from "../../src/artifact-coverage/enumerator.js";

vi.mock("node:child_process", () => ({
  execSync: vi.fn(),
}));

import { execSync } from "node:child_process";
const mockExecSync = vi.mocked(execSync);

describe("enumerateProjectFiles", () => {
  it("parses git ls-files output", () => {
    mockExecSync.mockReturnValue("src/a.ts\0src/b.ts\0README.md\0");

    const files = enumerateProjectFiles("/project", []);
    expect(files).toEqual(["src/a.ts", "src/b.ts", "README.md"]);
  });

  it("filters out files matching exclude patterns", () => {
    mockExecSync.mockReturnValue("src/a.ts\0package-lock.json\0foo.snap\0");

    const files = enumerateProjectFiles("/project", ["**/*-lock.json", "**/*.snap"]);
    expect(files).toEqual(["src/a.ts"]);
  });

  it("handles empty git output", () => {
    mockExecSync.mockReturnValue("");

    const files = enumerateProjectFiles("/project", []);
    expect(files).toEqual([]);
  });

  it("applies multiple exclude patterns", () => {
    mockExecSync.mockReturnValue(
      "src/a.ts\0.cursor/rules/foo.mdc\0test/__snapshots__/x.snap\0index.ts\0",
    );

    const files = enumerateProjectFiles("/project", [
      ".cursor/**",
      "**/__snapshots__/**",
    ]);
    expect(files).toEqual(["src/a.ts", "index.ts"]);
  });

  it("excludes every file below a directory pattern ending in /", () => {
    mockExecSync.mockReturnValue("src/a.ts\0vendor/lib/x.js\0vendor.ts\0");

    const files = enumerateProjectFiles("/project", ["vendor/"]);
    expect(files).toEqual(["src/a.ts", "vendor.ts"]);
  });
});
