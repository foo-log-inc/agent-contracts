#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve, dirname } from "node:path";
import { createProgram } from "../generated/cli-contract/program.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(resolve(__dirname, "../package.json"), "utf8"));

async function main(): Promise<void> {
  // コマンド実行時だけハンドラとその依存を読み込む。
  const program = createProgram(async () => (await import("./handlers.js")).handlers, pkg.version, {
    // コマンドを指定しない実行 (commander.help) は、help を出して program の終了コードのまま終える。
    onUsageError(error) {
      process.stderr.write(error.message.endsWith("\n") ? error.message : `${error.message}\n`);
      // 引数の誤りの終了コードは 2 (cli-contract.yaml の各 command の exits)。
      return error.code === "commander.help" ? error.exitCode : 2;
    },
  });
  await program.parse();

  // macOS のパイプへの書き込みが終わってから、ハンドラが設定した終了値で終了する。
  const flushed = (stream: NodeJS.WriteStream): Promise<void> =>
    new Promise((done) => stream.write("", () => done()));
  await flushed(process.stdout);
  await flushed(process.stderr);
  process.exit();
}

export const completion = main();
