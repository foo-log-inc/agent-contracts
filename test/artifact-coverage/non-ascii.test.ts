import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { enumerateProjectFiles } from "../../src/artifact-coverage/enumerator.js";
import { project } from "../support/cli-project.js";

describe("enumerateProjectFiles in a git repository", () => {
  it("returns a path with non-ASCII characters as it is", async () => {
    const p = await project({ "docs/設計.md": "x\n", "docs/design.md": "x\n" });
    execFileSync("git", ["init", "-q"], { cwd: p.dir });
    execFileSync("git", ["add", "."], { cwd: p.dir });

    expect(enumerateProjectFiles(p.dir, []).sort()).toEqual(["docs/design.md", "docs/設計.md"]);
  });
});
