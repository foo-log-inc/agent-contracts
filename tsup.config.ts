import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    cli: "src/cli/cli.ts",
  },
  format: ["esm"],
  dts: true,
  clean: true,
  outDir: "dist",
  sourcemap: false,
  splitting: false,
  external: [
    "agent-contracts-runtime",
    "@anthropic-ai/claude-agent-sdk",
    "@anthropic-ai/sdk",
    "@openai/agents",
    "@google/adk",
  ],
  banner: {
    js: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);",
  },
});
