#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve, dirname } from "node:path";
import { createProgram, type CommandHandlers } from "../generated/cli-contract/program.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(resolve(__dirname, "../package.json"), "utf8"));

/**
 * The handlers of the commands (./handlers.js), imported when a command runs: a run of no command (--version, --help,
 * --introspect) loads none of them, and the bundle puts them and what they import in chunks of their own
 * (esbuild.bundle.mjs).
 */
const commands = async (): Promise<CommandHandlers> => (await import("./handlers.js")).handlers;

const handlers: CommandHandlers = {
  resolve: async (...args) => (await commands()).resolve(...args),
  validate: async (...args) => (await commands()).validate(...args),
  lint: async (...args) => (await commands()).lint(...args),
  render: async (...args) => (await commands()).render(...args),
  check: async (...args) => (await commands()).check(...args),
  score: async (...args) => (await commands()).score(...args),
  audit: async (...args) => (await commands()).audit(...args),
  generate: async (...args) => (await commands()).generate(...args),
  navigationIndex: async (...args) => (await commands()).navigationIndex(...args),
  artifactCoverage: async (...args) => (await commands()).artifactCoverage(...args),
};

/** The exit code of invalid arguments, which every command of cli-contract.yaml declares (2, as the other CLIs of the contracts family). */
const EXIT_INVALID_ARGUMENTS = 2;

const program = createProgram(handlers, pkg.version, {
  // The program invoked without a command shows its help (`commander.help`) with the exit code of the program.
  onUsageError(error) {
    process.stderr.write(error.message.endsWith("\n") ? error.message : `${error.message}\n`);
    return error.code === "commander.help" ? error.exitCode : EXIT_INVALID_ARGUMENTS;
  },
});
await program.parse();

// The single place the CLI ends the process. Handlers only set process.exitCode.
// Writes to a pipe are asynchronous on macOS, so exiting right after a large write
// truncates the output; wait until stdout and stderr have flushed, then exit
// without waiting for handles that libraries may leave open.
const flushed = (stream: NodeJS.WriteStream): Promise<void> =>
  new Promise((done) => stream.write("", () => done()));
await flushed(process.stdout);
await flushed(process.stderr);
process.exit();
