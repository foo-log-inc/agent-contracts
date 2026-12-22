// Standalone program runtime. Copied by cli-contracts generate.
// This file imports the generated behaviors (./bc/cli-program.js) and Node.js's own modules, and nothing else.
//
// The runtime of a generated TypeScript program. How an invocation comes out is
// the CliProgram.parseInvocation behavior (src/behaviors/cli-program.ts), which
// follows the rules of commander 14 and is generated into ./bc/ for every
// language; the program writes its command tree to it as an input value.
// This file is the program's side of it: it gives the behavior the invocation
// and carries out what it returns (writes the text, finds whether the files the
// invocation names exist, runs the handler, exits).

import { existsSync } from "node:fs";
import { bind } from "./bc/cli-program.js";
import type { Entry, ExtractSpec, Invocation, NodeSpec } from "./bc/cli-program.js";

/** An invocation the program rejects. `code` is commander's code for the error. */
export interface UsageError {
  code: string;
  exitCode: number;
  message: string;
}

/** The command an invocation was rejected at. */
export interface UsageCommand {
  name(): string;
  /** The exit codes the contract declares for the command (none for a group or the program). */
  readonly exitCodes: readonly number[];
}

/** An argument as a handler receives it: a string, undefined for an optional one not given, a list for a variadic one. */
export type ProcessedArgument = string | string[] | undefined;

declare const __cliCommand: (() => void) | undefined;

export interface ProgramHooks {
  /** The exit codes each contract command declares, by command id. */
  exitCodes: Readonly<Record<string, readonly number[]>>;
  /** Runs a contract command's handler; with `--show-prompt` its string result is the prompt. */
  command(
    commandId: string,
    args: ProcessedArgument[],
    opts: Record<string, unknown>,
    globals: Record<string, unknown>,
  ): Promise<unknown>;
  /** Writes the policy a command derives, for `--introspect`. */
  introspect?(commandId: string, globals: Record<string, unknown>): void;
  /** Runs the built-in extract command. */
  extract?(args: ProcessedArgument[], opts: Entry[]): Promise<void>;
  /** Ends an invocation the program rejects and returns the exit code; without it the message is written to stderr and the exit code is 1. */
  onUsageError?(error: UsageError, command: UsageCommand): number;
}

export interface Program {
  /** Parses an invocation (`argv` as process.argv: the first two elements are not arguments) and runs what it names. */
  parse(argv?: readonly string[]): Promise<void>;
}

// ─── behaviors ────────────────────────────────────────────────────────

// The decisions that depend on a contract alone, and not on a language, are the
// CliProgram behaviors (src/behaviors/cli-program.ts), generated for TypeScript
// into ./bc/. This file gives them their inputs and carries out what they return.
const behaviors = bind({});

function behavior<T>(name: string, input: Record<string, unknown>): T {
  return behaviors[name]!(input as never) as T;
}

/** The option values the behavior returns, as the record a handler receives. */
function record(entries: Entry[]): Record<string, unknown> {
  return Object.fromEntries(entries.map((e) => [e.key, e.kind === "bool" ? e.bool : e.kind === "string" ? e.text : e.strings]));
}

// ─── extract ────────────────────────────────────────────────────────

/** Stands where the time of the invocation goes in the extract output; the program writes the time in its place. */
export const EXTRACTED_AT = "\u0000cli-contracts:extractedAt\u0000";
/** `EXTRACTED_AT` as it appears inside a JSON string. */
export const EXTRACTED_AT_JSON = JSON.stringify(EXTRACTED_AT).slice(1, -1);

/** Runs the built-in extract command: writes what the CliProgram.extractDocument behavior returns, at the time of the invocation. */
export function runExtract(spec: ExtractSpec, args: ProcessedArgument[], opts: Entry[]): void {
  const result = behavior<{ stdout: string; stderr: string; exitCode: number | bigint }>("extractDocument", {
    spec,
    ids: args[0] as string[],
    opts,
  });
  const now = new Date().toISOString();
  if (result.stdout !== "") process.stdout.write(result.stdout.split(EXTRACTED_AT_JSON).join(now).split(EXTRACTED_AT).join(now));
  if (result.stderr !== "") process.stderr.write(result.stderr);
  process.exitCode = Number(result.exitCode);
}

// ─── invocation ─────────────────────────────────────────────────────

/** Carries out what the invocation came to. */
async function carryOut(inv: Invocation, hooks: ProgramHooks): Promise<void> {
  const args: ProcessedArgument[] = inv.args.map((a) => (a.kind === "strings" ? a.values : a.kind === "string" ? a.value : undefined));
  switch (inv.kind) {
    case "none":
      return;
    case "help":
    case "version":
      process.stdout.write(inv.stdout);
      process.stderr.write(inv.stderr);
      process.exit(Number(inv.exitCode));
      return;
    case "usageError": {
      const { onUsageError } = hooks;
      if (onUsageError) {
        const exitCodes = hooks.exitCodes[inv.commandId] ?? [];
        process.exit(onUsageError({ code: inv.errorCode, exitCode: Number(inv.exitCode), message: inv.message }, { name: () => inv.commandName, exitCodes }));
        return;
      }
      process.stderr.write(inv.stderr);
      process.exit(Number(inv.exitCode));
      return;
    }
    case "extract":
      await hooks.extract!(args, inv.opts);
      return;
    case "introspect":
      hooks.introspect!(inv.commandId, record(inv.globals));
      return;
    default: {
      // 共通 bin から起動した場合だけ、通常コマンドの実行を知らせる。
      if (typeof __cliCommand === "function") __cliCommand();
      const result = await hooks.command(inv.commandId, args, record(inv.opts), record(inv.globals));
      if (inv.showPrompt && typeof result === "string") process.stdout.write(result + "\n");
    }
  }
}

/**
 * The invocation once the files it names that must exist have been looked for
 * (the CliProgram.checkFiles behavior): rejected when one does not exist.
 */
function withFiles(inv: Invocation): Invocation {
  return inv.files.length === 0
    ? inv
    : behavior<Invocation>("checkFiles", { inv, present: inv.files.map((f) => existsSync(f.path)) });
}

/** Creates the program for a command tree (`nodes`, and the `levels` of steps to parse it in). `version` is what `--version` writes. */
export function createProgramRuntime(nodes: NodeSpec[], levels: number[], version: string, hooks: ProgramHooks): Program {
  return {
    parse: (argv = process.argv) =>
      carryOut(withFiles(behavior<Invocation>("parseInvocation", { tree: nodes, levels, version, argv: argv.slice(2) })), hooks),
  };
}
