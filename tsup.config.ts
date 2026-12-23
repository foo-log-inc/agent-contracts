import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { defineConfig } from "tsup";

// tsup が node_modules 配下の再エクスポートを外部参照として残すため、
// 公開型の入力だけを一時ディレクトリに置き、到達する宣言を dts にまとめる。
const types = mkdtempSync(join(tmpdir(), "agent-contracts-types-"));
process.once("exit", () => rmSync(types, { recursive: true, force: true }));
for (const source of ["ssot-contracts/dist", "zod/v4"]) {
  cpSync(join("node_modules", source), join(types, source), {
    recursive: true,
    filter: path => !extname(path) || path.endsWith(".d.ts"),
  });
}

export default defineConfig({
  entry: {
    index: "src/index.ts",
    cli: "src/cli/cli.ts",
  },
  format: ["esm"],
  dts: {
    compilerOptions: {
      paths: {
        "ssot-contracts": [join(types, "ssot-contracts/dist/index.d.ts")],
        "ssot-contracts/operations": [join(types, "ssot-contracts/dist/operations.d.ts")],
        zod: [join(types, "zod/v4/classic/index.d.ts")],
      },
    },
  },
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
