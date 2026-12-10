#!/usr/bin/env node
/**
 * Bundle builder for the agent-contracts CLI.
 *
 * Produces
 *   dist/agent-contracts.bundle.mjs  the command (the bin of package.json, src/launcher.ts): turns on the compile cache of
 *                                    Node.js and loads dist/bundle/main.mjs
 *   dist/bundle/                     main.mjs (the CLI) and the chunks that it loads when a command runs (the modules of
 *                                    the commands are imported when the command runs, src/cli/cli.ts, so a run of no
 *                                    command — --version, --help, --introspect — loads none of them)
 * The CLI needs only Node.js 22.5+ and, for `audit`, agent-contracts-runtime (which loads the LLM SDK adapters with its
 * own dynamic imports).
 *
 * Usage:
 *   node esbuild.bundle.mjs            # normal bundle
 *   node esbuild.bundle.mjs --minify   # minified bundle
 */

import { build } from "esbuild";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const minify = process.argv.includes("--minify");
const OUT = "dist/bundle";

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

      // Strip the source shebang (the command, src/launcher.ts, is the bin)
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

const result = await build({
  entryPoints: { main: "src/cli/cli.ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node20",
  outdir: OUT,
  outExtension: { ".js": ".mjs" },
  // The modules that a command imports when it runs are chunks of their own.
  splitting: true,
  chunkNames: "chunk-[hash]",
  minify,
  sourcemap: true,
  metafile: true,

  // Keep LLM SDK packages external — user installs only what they use
  external: externalSdks,

  // agent-contracts-runtime imports agent-contracts: resolve it to this
  // package's own source, so the CLI carries a single agent-contracts.
  alias: { "agent-contracts": "./src/index.ts" },

  // Prefer ESM entry points to avoid CJS relative-require issues in the bundle
  mainFields: ["module", "main"],
  conditions: ["import", "node"],

  banner: {
    js: [
      "import { createRequire as __banner_createRequire } from 'module';",
      "const require = __banner_createRequire(import.meta.url);",
    ].join("\n"),
  },

  plugins: [inlinePackageVersion],

  // Deduplicate logs
  logLevel: "info",
});

// The command: src/launcher.ts loads the CLI from the file next to it (./bundle/main.mjs), which it does not bundle.
const launcher = await build({
  entryPoints: ["src/launcher.ts"],
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node22",
  outfile: "dist/agent-contracts.bundle.mjs",
  minify,
  banner: { js: "#!/usr/bin/env node" },
  logLevel: "info",
});

if (result.errors.length > 0 || launcher.errors.length > 0) {
  process.exit(1);
}

// Report sizes (the files of this build: a chunk of an earlier build may remain in the directory)
const outputs = Object.entries(result.metafile.outputs).filter(([path]) => path.endsWith(".mjs"));
const bytes = outputs.reduce((sum, [, output]) => sum + output.bytes, 0);
console.log(`\n✓ ${OUT}/main.mjs and ${outputs.length - 1} chunks  ${(bytes / 1024).toFixed(1)} KB (${(bytes / 1024 / 1024).toFixed(2)} MB)`);
