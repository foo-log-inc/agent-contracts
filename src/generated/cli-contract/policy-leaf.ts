// Standalone policy leaf. Copied by cli-contracts generate.
// This file imports the generated behaviors (./bc/cli-program.js) and nothing else.
//
// The policy derivation (the `--introspect` of a generated program, and
// `derivePolicy` of the library) is the CliProgram.derivePolicy and introspect
// behaviors (src/behaviors/cli-program.ts), generated for TypeScript into ./bc/.
// This file is their side: it gives them a command's policy definition and the
// option values as their input, and returns the policy as the JSON object a
// program writes (snake_case keys; a field that has no value is left out).

import { bind } from "./bc/cli-program.js";
import type {
  DerivedPolicy as BcDerivedPolicy,
  Introspection,
  NetworkEffect,
  OptionValue,
  PolicyDef,
  ReadEffect,
  WriteEffect,
} from "./bc/cli-program.js";

const behaviors = bind({});

function behavior<T>(name: string, input: Record<string, unknown>): T {
  return behaviors[name]!(input as never) as T;
}

export type RiskLevel = "low" | "medium" | "high" | "critical";
export type ExecutionMode = "normal" | "long-running" | "watch" | "interactive" | "background";

export type DerivedReadEffect =
  | { kind: "option-file"; option: string; path?: string | undefined; source: string }
  | { kind: "semantic"; target: string; description?: string | undefined; source: string };

export type DerivedWriteEffect =
  | {
      kind: "option-file";
      option: string;
      path?: string | undefined;
      mode: string;
      source: string;
    }
  | {
      kind: "semantic";
      target: string;
      description?: string | undefined;
      overwrite?: boolean | undefined;
      destructive?: boolean | undefined;
      idempotent?: boolean;
      idempotency_key?: string;
      idempotent_note?: string;
      source: string;
    };

export interface DerivedNetworkEffect {
  description?: string;
  domains?: string[];
  idempotent?: boolean;
  idempotency_key?: string;
  idempotent_note?: string;
  source: string;
}

export interface DerivedPolicy {
  risk_level: RiskLevel;
  requires_confirmation: boolean;
  idempotent: boolean;
  side_effects: string[];
  reads: DerivedReadEffect[];
  writes: DerivedWriteEffect[];
  network?: DerivedNetworkEffect[];
  execution_mode?: ExecutionMode;
  requires_secrets?: string[];
}

export interface IntrospectionResult {
  command: string;
  active_options: string[];
  policy: DerivedPolicy;
}

/** A type with the integers the behaviors read as numbers (the generated types name them bigint, the values a program holds are numbers). */
type IntsAsNumbers<T> = T extends bigint
  ? number
  : T extends readonly (infer U)[]
    ? IntsAsNumbers<U>[]
    : T extends object
      ? { [K in keyof T]: IntsAsNumbers<T[K]> }
      : T;

/** A command's policy definition, the input of the CliProgram derivePolicy and introspect behaviors. */
export type PolicyDefinition = IntsAsNumbers<PolicyDef>;
export type EffectsDefinition = PolicyDefinition["effects"];
export type OptionDefinition = PolicyDefinition["options"][number];
export type ReadEntry = PolicyDefinition["effects"]["reads"][number];
export type WriteEntry = PolicyDefinition["effects"]["writes"][number];
export type NetworkEntry = PolicyDefinition["effects"]["networkEffects"][number];

/** An option value as the derivation reads it. */
export function optionValueOf(value: unknown): OptionValue {
  if (typeof value === "boolean") return { kind: "bool", bool: value, string: null, strings: [] };
  if (typeof value === "string") return { kind: "string", bool: false, string: value, strings: [] };
  if (Array.isArray(value)) return { kind: "strings", bool: false, string: null, strings: value.map(String) };
  return { kind: "other", bool: false, string: null, strings: [] };
}

// The policy the behaviors derive, with the keys and the optional fields of the
// result a program writes: a field that has no value is left out.
function readEffect(r: ReadEffect): DerivedReadEffect {
  return r.kind === "option-file"
    ? { kind: "option-file", option: r.option!, ...(r.path !== null ? { path: r.path } : {}), source: r.source }
    : { kind: "semantic", target: r.target!, ...(r.description !== null ? { description: r.description } : {}), source: r.source };
}

function writeEffect(w: WriteEffect): DerivedWriteEffect {
  return w.kind === "option-file"
    ? {
        kind: "option-file",
        option: w.option!,
        ...(w.path !== null ? { path: w.path } : {}),
        mode: w.mode!,
        source: w.source,
      }
    : {
        kind: "semantic",
        target: w.target!,
        ...(w.description !== null ? { description: w.description } : {}),
        ...(w.overwrite !== null ? { overwrite: w.overwrite } : {}),
        ...(w.destructive !== null ? { destructive: w.destructive } : {}),
        ...(w.idempotent !== null ? { idempotent: w.idempotent } : {}),
        ...(w.idempotencyKey !== null ? { idempotency_key: w.idempotencyKey } : {}),
        ...(w.idempotentNote !== null ? { idempotent_note: w.idempotentNote } : {}),
        source: w.source,
      };
}

function networkEffect(n: NetworkEffect): DerivedNetworkEffect {
  return {
    ...(n.description !== null ? { description: n.description } : {}),
    ...(n.domains !== null ? { domains: n.domains } : {}),
    ...(n.idempotent !== null ? { idempotent: n.idempotent } : {}),
    ...(n.idempotencyKey !== null ? { idempotency_key: n.idempotencyKey } : {}),
    ...(n.idempotentNote !== null ? { idempotent_note: n.idempotentNote } : {}),
    source: n.source,
  };
}

function derivedPolicy(p: BcDerivedPolicy): DerivedPolicy {
  return {
    risk_level: p.riskLevel as RiskLevel,
    requires_confirmation: p.requiresConfirmation,
    idempotent: p.idempotent,
    side_effects: p.sideEffects,
    reads: p.reads.map(readEffect),
    writes: p.writes.map(writeEffect),
    ...(p.network.length > 0 ? { network: p.network.map(networkEffect) } : {}),
    ...(p.executionMode !== null ? { execution_mode: p.executionMode as ExecutionMode } : {}),
    ...(p.requiresSecrets.length > 0 ? { requires_secrets: p.requiresSecrets } : {}),
  };
}

/** The policy a command derives from the option values given, keyed as the program keys them (`dry-run` is `dryRun`). */
export function derivePolicy(def: PolicyDefinition, values: Record<string, OptionValue>): DerivedPolicy {
  return derivedPolicy(behavior<BcDerivedPolicy>("derivePolicy", { def, values }));
}

/** Derives a command's policy from the option values commander parsed for it. */
export function introspectCommand(
  commandId: string,
  definition: PolicyDefinition,
  optionValues: Record<string, unknown>,
): IntrospectionResult {
  const values: Record<string, OptionValue> = {};
  for (const opt of definition.options) {
    const value = optionValues[opt.key];
    if (value !== undefined && value !== null) values[opt.key] = optionValueOf(value);
  }
  const result = behavior<Introspection>("introspect", { commandId, def: definition, values });
  return { command: result.command, active_options: result.activeOptions, policy: derivedPolicy(result.policy) };
}

