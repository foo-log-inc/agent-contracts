import { execSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { matchesArtifact } from "artifact-contracts/core";

/**
 * Lists the project's files, leaving out those that match one of
 * `excludePatterns` (the same glob semantics as an artifact's
 * `path_patterns`).
 */
export function enumerateProjectFiles(
  cwd: string,
  excludePatterns: string[],
): string[] {
  return listFiles(cwd).filter(
    (f) => !matchesArtifact(f, { path_patterns: excludePatterns }),
  );
}

function listFiles(cwd: string): string[] {
  try {
    // -z: paths as they are (without it git quotes a path with non-ASCII characters).
    const output = execSync("git ls-files -z", {
      encoding: "utf-8",
      cwd,
    });
    return output.split("\0").filter(Boolean);
  } catch {
    return walkDir(cwd, cwd);
  }
}

const IGNORE_DIRS = new Set(["node_modules", ".git", "dist", ".next", "coverage"]);

function walkDir(root: string, dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (IGNORE_DIRS.has(entry.name)) continue;
      results.push(...walkDir(root, join(dir, entry.name)));
    } else {
      const rel = join(dir, entry.name).slice(root.length + 1).replace(/\\/g, "/");
      results.push(rel);
    }
  }
  return results;
}
