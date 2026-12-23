#!/usr/bin/env node
/**
 * Single-file bundle builder for agent-contracts CLI.
 *
 * Produces dist/agent-contracts.bundle.mjs — a self-contained CLI that only
 * requires Node.js 22.5+ and agent-contracts-runtime (which handles LLM SDK
 * adapter loading internally via its own dynamic imports).
 *
 * Usage:
 *   node esbuild.bundle.mjs            # normal bundle
 *   node esbuild.bundle.mjs --minify   # minified bundle
 */

import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
import { buildCli } from "cli-contracts/bundle";
import ts from "typescript";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const minify = process.argv.includes("--minify");

// LLM SDK packages and runtime — kept external so the bundle user installs only what they need.
const externalSdks = [
  "@anthropic-ai/claude-agent-sdk",
  "@anthropic-ai/sdk",
  "@openai/agents",
  "@google/adk",
  "@google/genai",
];

/**
 * Plugin: inline package version at build time.
 *
 * cli.ts reads package.json at runtime via readFileSync + __dirname.
 * Replace that with a compile-time constant.
 */
const inlinePackageVersion = {
  name: "inline-package-version",
  setup(build) {
    build.onLoad({ filter: /cli[\\/]cli\.ts$/ }, async (args) => {
      let contents = readFileSync(args.path, "utf8");

      // Strip the source shebang (banner provides it)
      contents = contents.replace(/^#!.*\n/, "");

      // Replace the runtime package.json read block with a constant
      contents = contents.replace(
        /const __dirname = .*\n.*const pkg = .*\n/,
        `const pkg = { version: ${JSON.stringify(pkg.version)} };\n`,
      );

      return { contents, loader: "ts" };
    });
  },
};

await buildCli({
  build, ts, bin: pkg.bin["agent-contracts"],
  entryPoints: ["src/cli/cli.ts"],
  target: "node22",
  outfile: "dist/agent-contracts.bundle.mjs",
  minify,
  sourcemap: false,

  // Keep LLM SDK packages external — user installs only what they use
  external: externalSdks,

  // agent-contracts-runtime が使う DSL の処理だけを解決し、公開 API 経由の汎用処理を含めない。
  alias: { "agent-contracts": "./src/ssot/index.ts" },

  // Prefer ESM entry points to avoid CJS relative-require issues in the bundle
  mainFields: ["module", "main"],
  conditions: ["import", "node"],

  plugins: [inlinePackageVersion],

  // Deduplicate logs
  logLevel: "info",
});

// Report sizes
const { statSync } = await import("node:fs");
const stat = statSync("dist/agent-contracts.bundle.mjs");
const sizeKB = (stat.size / 1024).toFixed(1);
const sizeMB = (stat.size / 1024 / 1024).toFixed(2);
console.log(`\n✓ dist/agent-contracts.bundle.mjs  ${sizeKB} KB (${sizeMB} MB)`);

// CLI とライブラリに組み込む依存のライセンス。@cfworker/json-schema は
// npm 配布物に原文がないため、cfworker/cfworker の LICENSE.md を使う。
const notices = [
  "agent-contracts-runtime", "artifact-contracts", "behavior-contracts",
  "handlebars", "source-map", "yaml", "zod",
].map(name => name + "\n" + readFileSync(`node_modules/${name}/LICENSE`, "utf8"));
notices.push("@cfworker/json-schema\n" + readFileSync("scripts/cfworker-LICENSE.md", "utf8"));
notices.push("ssot-contracts\n" + readFileSync("LICENSE", "utf8"));
writeFileSync("dist/THIRD-PARTY-NOTICES", notices.join("\n\n"));
