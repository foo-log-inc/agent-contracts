import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { access } from "node:fs/promises";
import { basename, dirname, join, resolve as pathResolve } from "node:path";
import { stringify } from "yaml";
import { ResolveError } from "ssot-contracts/yaml";
import type { CommandHandlers, LintHandlerOptions, ValidateHandlerOptions } from "../generated/cli-contract/program.js";
import { configFileOf, loadConfig, loadBindings, ConfigLoadError, renderChecked, madeFiles, driftFiles } from "../ssot/config.js";
import type { LoadedBinding, ResolvedConfig, ResolvedTeamConfig } from "../ssot/config.js";
import type { GenerateResult } from "../guardrail-generator/types.js";
import { checkDocument, deriveDsl, expandDefaults, resolveDsl, type ConfigurationRun } from "../ssot/index.js";
import { schemaResult, validateSchema, type SchemaValidationResult } from "../ssot/validate.js";
import type { AuditConfig, AuditType, OutputFormat as AuditOutputFormat } from "../auditor/index.js";
import { formatDiagnostics, formatScoreText, type CliDiagnostic, type OutputFormat } from "./format.js";
import { teamsOf, writeTeamHeader, type TeamRun } from "./multi-team.js";
import { buildNavigationIndex, selectArtifact, type ProjectNavigationIndex } from "../navigation-index/index.js";

// ─── shared wiring ──────────────────────────────────────────────

/** Thrown after the issues of a DSL that fails the checks were written (navigationIndexOf): nothing more is written for it. */
class ChecksFailed extends Error {}

/**
 * Ends a command that threw: its message on stderr and exit 1 (only exit 1 for ChecksFailed, whose issues were written).
 * `Config error:` heads the message of a configuration that cannot be loaded when `configError`.
 */
function fail(err: unknown, configError = false): void {
  process.exitCode = 1;
  if (err instanceof ChecksFailed) return;
  const msg = err instanceof Error ? err.message : String(err);
  const cause = err instanceof ConfigLoadError ? err.cause : err;
  const issue = cause instanceof ResolveError ? cause.errors[0] : undefined;
  const location = issue?.path && ["yaml-error", "duplicate-key", "not-json-compatible"].includes(issue.code)
    ? ` (${issue.path})` : "";
  const prefix = configError && err instanceof ConfigLoadError ? "Config error" : "Error";
  process.stderr.write(`${prefix}: ${msg}${location}\n`);
}

/** The configuration a command that needs one reads; null (with the error written and exit 1) when there is none. */
async function requireConfig(path: string | undefined): Promise<ResolvedConfig | null> {
  const config = await loadConfig(path);
  if (!config) {
    process.stderr.write("Error: agent-contracts.config.yaml not found. Use --config to specify path.\n");
    process.exitCode = 1;
  }
  return config;
}

/** The result of the checks of the DSL of a team (resolved with the team's variables). */
async function checkTeam(team: ResolvedTeamConfig) {
  const checked = await checkDocument("dsl", resolveDsl(team.dsl, team.vars).data);
  return { ...schemaResult(checked), prepared: checked.prepared };
}

function writeDiagnostics(diagnostics: CliDiagnostic[], opts: { format?: string; quiet?: boolean }): void {
  const output = formatDiagnostics(diagnostics, { format: opts.format as OutputFormat, quiet: !!opts.quiet });
  if (output) process.stderr.write(output + "\n");
}

/** The single value of a single DSL, else the values keyed by team. */
function keyedByTeam<T>(teams: TeamRun[], values: T[]): T | Record<string, T> {
  return teams[0].id === undefined ? values[0] : Object.fromEntries(teams.map((t, i) => [t.id, values[i]]));
}

/** The DSLs of the teams of the configuration other than `id`, whose elements an `include` may name too. */
function otherDslsOf(config: ResolvedConfig, id: string | undefined): () => unknown[] {
  return () => Object.entries(config.teams ?? {})
    .filter(([other]) => other !== id)
    .map(([, team]) => resolveDsl(team.dsl, team.vars).data);
}

/** generate guardrails of one team with its configuration. */
async function guardrailsOf(
  config: ResolvedConfig,
  { id, team }: TeamRun,
  dsl: NonNullable<SchemaValidationResult["data"]>,
  loadedBindings: LoadedBinding[],
  options: { filterBindings?: string[]; dryRun: boolean },
): Promise<GenerateResult> {
  const { generateGuardrails } = await import("../guardrail-generator/index.js");
  return generateGuardrails({
    dsl,
    config: id ? resolvedConfigForTeam(config, team) : config,
    loadedBindings,
    otherDsls: otherDslsOf(config, id),
    ...options,
  });
}

/** Writes the diagnostics of generate guardrails of the severities `severities` on stderr (warnings and infos unless quiet). */
function writeGuardrailDiagnostics(
  generated: GenerateResult,
  id: string | undefined,
  quiet: boolean,
  severities: readonly ("error" | "warning" | "info")[] = ["error", "warning", "info"],
): void {
  const heading = { error: "Errors", warning: "Warnings", info: undefined };
  for (const severity of severities) {
    if (severity !== "error" && quiet) continue;
    const found = generated.diagnostics.filter((d) => d.severity === severity);
    if (found.length === 0) continue;
    if (heading[severity]) process.stderr.write(`${heading[severity]}${id ? ` (team ${id})` : ""}:\n`);
    for (const d of found) process.stderr.write(`  ${severity} [${d.path}] ${d.message}\n`);
  }
}

/** The configuration a DSL is rendered with when its team names bindings (the context of the system then has them). */
async function configurationOf(configPath: string | undefined, { id, team }: TeamRun, bindings: () => Promise<LoadedBinding[]>): Promise<ConfigurationRun | undefined> {
  if (team.bindings.length === 0) return undefined;
  return { config: configFileOf(configPath), team: id, dsl: team.dsl, bindings: await bindings() };
}

// ─── resolve ────────────────────────────────────────────────────

const handleResolve: CommandHandlers["resolve"] = async (dir, opts) => {
  try {
    const teams = teamsOf(await loadConfig(opts.config), opts.team, dir);
    const resolved = async (team: ResolvedTeamConfig): Promise<Record<string, unknown>> => {
      const data = resolveDsl(team.dsl, team.vars).data;
      return opts.expandDefaults ? expandDefaults(data) : data;
    };
    if (opts.format === "json") {
      const values = [];
      for (const { team } of teams) values.push(await resolved(team));
      process.stdout.write(JSON.stringify(keyedByTeam(teams, values), null, 2) + "\n");
      return;
    }
    for (const { id, team } of teams) {
      writeTeamHeader(process.stdout, id);
      process.stdout.write(stringify(await resolved(team)));
    }
  } catch (err) {
    fail(err);
  }
};

// ─── validate / lint ────────────────────────────────────────────

/**
 * validate and lint: the diagnostics of each team that `select` reports (and whether they fail the command), exit 1
 * when a team fails, and `passed` when no team has a diagnostic.
 */
async function reportDiagnostics(
  dir: string | undefined,
  opts: ValidateHandlerOptions | LintHandlerOptions,
  select: (result: SchemaValidationResult, warnings: SchemaValidationResult["diagnostics"]) => { diagnostics: CliDiagnostic[]; failed: boolean },
  passed: string,
): Promise<void> {
  try {
    let failed = false;
    let clean = true;
    for (const { id, team } of teamsOf(await loadConfig(opts.config), opts.team, dir)) {
      if (!opts.quiet) writeTeamHeader(process.stdout, id);
      const result = await checkTeam(team);
      if (!result.success) {
        writeDiagnostics(result.diagnostics, opts);
        failed = true;
        clean = false;
        continue;
      }
      const selected = select(result, result.diagnostics.filter((d) => d.severity === "warning"));
      if (selected.diagnostics.length > 0) {
        clean = false;
        writeDiagnostics(selected.diagnostics, opts);
        if (selected.failed) failed = true;
      }
    }
    if (failed) {
      process.exitCode = 1;
      return;
    }
    if (!opts.quiet && clean) process.stdout.write(passed);
  } catch (err) {
    fail(err);
  }
}

const handleValidate: CommandHandlers["validate"] = (dir, opts) =>
  reportDiagnostics(dir, opts, (result, warnings) => ({
    diagnostics: [...result.references.validate, ...warnings],
    failed: result.references.validate.length > 0 || (opts.strict && warnings.length > 0),
  }), "Validation passed.\n");

const handleLint: CommandHandlers["lint"] = (dir, opts) =>
  reportDiagnostics(dir, opts, (result, warnings) => {
    const diagnostics = [...result.lint, ...result.references.lint, ...warnings];
    return {
      diagnostics,
      failed: diagnostics.some((d) => d.severity === "error") || (opts.strict && diagnostics.some((d) => d.severity === "warning")),
    };
  }, "Lint passed.\n");

// ─── render (deprecated) ────────────────────────────────────────

const handleRender: CommandHandlers["render"] = async (opts) => {
  process.stderr.write(
    "Warning: 'render' is deprecated. Use 'agent-contracts generate templates' instead.\n",
  );
  const generateOpts = { config: opts.config, team: opts.team, check: opts.check, format: "yaml", dryRun: false, quiet: opts.quiet };
  await handleGenerate("templates", generateOpts, generateOpts);
};

// ─── check ──────────────────────────────────────────────────────

const handleCheck: CommandHandlers["check"] = async (opts) => {
  try {
    const config = await requireConfig(opts.config);
    if (!config) return;
    const teams = teamsOf(config, opts.team);
    let failed = false;
    const checked: SchemaValidationResult["data"][] = [];
    for (const run of teams) {
      const { id, team } = run;
      if (!opts.quiet) writeTeamHeader(process.stderr, id);
      const result = await checkTeam(team);
      checked.push(result.data);
      if (!result.success) {
        writeDiagnostics(result.diagnostics, opts);
        failed = true;
        continue;
      }

      const refDiags = [...result.references.validate, ...result.diagnostics.filter((d) => d.severity === "warning")];
      if (refDiags.length > 0) {
        writeDiagnostics(refDiags, opts);
        failed = true;
      }
      if (result.lint.length > 0) {
        writeDiagnostics(result.lint, opts);
        if (result.lint.some((d) => d.severity === "error")) failed = true;
        if (opts.strict && result.lint.some((d) => d.severity === "warning")) failed = true;
      }

      // The binding files of the team are read once, for the render and for the guardrails.
      let loaded: Promise<LoadedBinding[]> | undefined;
      const bindings = (): Promise<LoadedBinding[]> => (loaded ??= loadBindings(team.bindings));
      const drift = driftFiles(await renderChecked(result.data!, team.renders, { configuration: await configurationOf(opts.config, run, bindings), check: true, otherDsls: otherDslsOf(config, id) }, result.prepared));
      if (drift.length > 0) {
        process.stderr.write(`Drift detected${id === undefined ? "" : ` for team ${id}`} in:\n`);
        for (const f of drift) process.stderr.write(`  ${f}\n`);
        failed = true;
      }

      // What generate guardrails would report, without writing.
      if (team.activeGuardrailPolicy) {
        const generated = await guardrailsOf(config, run, result.data!, await bindings(), { dryRun: true });
        writeGuardrailDiagnostics(generated, id, !!opts.quiet, ["error", "warning"]);
        if (generated.diagnostics.some((d) => d.severity === "error" || (opts.strict && d.severity === "warning"))) failed = true;
      }

      // The team interface file of the DSL: the one its team's interface_output names, else the configuration's directory's.
      if (result.data!.team_interface) {
        const { defaultInterfaceOutput, interfaceDiffers } = await import("../interface-generator/index.js");
        const interfacePath = team.interfaceOutput ?? join(config.configDir, defaultInterfaceOutput("yaml"));
        if (existsSync(interfacePath) && interfaceDiffers(result.data!, readFileSync(interfacePath, "utf8"))) {
          process.stderr.write(`Drift detected${id === undefined ? "" : ` for team ${id}`} in ${basename(interfacePath)}\n`);
          failed = true;
        }
      }
    }

    // The interface file each import of a DSL names exists.
    if (!failed) {
      for (const [i, { id, team }] of teams.entries()) {
        for (const [importName, importDef] of Object.entries(checked[i]!.imports ?? {})) {
          const interfacePathRel = importDef?.interface;
          if (typeof interfacePathRel !== "string") continue;
          const interfacePath = pathResolve(dirname(team.dsl), interfacePathRel);
          try {
            await access(interfacePath);
          } catch {
            process.stderr.write(
              `Cross-team error: ${id === undefined ? "The DSL" : `Team "${id}"`} imports "${importName}" ` +
                `but interface file not found: ${interfacePath}\n`,
            );
            failed = true;
          }
        }
      }
    }

    if (failed) {
      process.exitCode = 1;
      return;
    }
    if (!opts.quiet) process.stdout.write("All checks passed.\n");
  } catch (err) {
    fail(err, true);
  }
};

// ─── score ──────────────────────────────────────────────────────

const handleScore: CommandHandlers["score"] = async (dir, opts) => {
  try {
    const threshold = opts.threshold === undefined ? undefined : parseInt(opts.threshold, 10);
    let failed = false;
    for (const { id, team } of teamsOf(await loadConfig(opts.config), opts.team, dir)) {
      writeTeamHeader(process.stdout, id);
      const result = await checkTeam(team);
      if (!result.success) {
        const issues = result.diagnostics.map((d) => `  ${d.path}: ${d.message}`).join("\n");
        process.stderr.write(`Schema validation failed:\n${issues}\n`);
        failed = true;
        continue;
      }
      const { score } = await import("../scorer/index.js");
      const scored = score(result.data!);
      process.stdout.write((opts.format === "json" ? JSON.stringify(scored, null, 2) : formatScoreText(scored)) + "\n");
      if (threshold !== undefined && scored.overall < threshold) {
        process.stderr.write(`Score ${scored.overall} is below threshold ${threshold}\n`);
        failed = true;
      }
    }
    if (failed) process.exitCode = 1;
  } catch (err) {
    fail(err);
  }
};

// ─── audit ──────────────────────────────────────────────────────

async function runAuditForDsl(
  team: ResolvedTeamConfig,
  config: ResolvedConfig,
  auditConfig: AuditConfig,
  auditType: string,
  auditOpts: { format: AuditOutputFormat; showPrompt: boolean; logFile?: string },
  failOn: string,
): Promise<{ exitCode: number; output: string }> {
  const result = await checkTeam(team);
  if (!result.success) {
    process.stderr.write("Schema validation failed. Run 'agent-contracts validate' first.\n");
    return { exitCode: 1, output: "" };
  }
  // The auditor (and the schemas of its results) is loaded by the audit command only, not to start every command.
  const { runAudit, runAllAudits, formatAuditResult, formatAuditResults, computeExitCode } = await import("../auditor/index.js");
  // The configuration as the audit reads it: its render targets are those of the team (the context of the render audit).
  const ofTeam: ResolvedConfig = { ...config, renders: team.renders };

  if (auditType === "all") {
    const results = await runAllAudits(result.data!, ofTeam, auditConfig, auditOpts);
    const output = auditOpts.showPrompt
      ? results.map((r) => `\n--- Audit prompt: ${r.auditType} ---\n${r.prompt}\n`).join("")
      : formatAuditResults(results, auditOpts.format) + "\n";
    return { exitCode: computeExitCode(results, failOn), output };
  }

  const audited = await runAudit(result.data!, ofTeam, auditConfig, { ...auditOpts, auditType: auditType as AuditType });
  const output = auditOpts.showPrompt ? audited.prompt + "\n" : formatAuditResult(audited, auditOpts.format) + "\n";
  return { exitCode: computeExitCode([audited], failOn), output };
}

const handleAudit: CommandHandlers["audit"] = async (type, opts) => {
  try {
    const config = await requireConfig(opts.config);
    if (!config) return;
    const auditConfig: AuditConfig = { ...config.audit };
    if (opts.adapter) auditConfig.adapter = opts.adapter;
    if (opts.model) auditConfig.model = opts.model;
    const auditOpts = { format: (opts.reportFormat ?? opts.format) as AuditOutputFormat, showPrompt: !!opts.showPrompt, logFile: opts.logFile };

    let exitCode = 0;
    const outputs: string[] = [];
    for (const { id, team } of teamsOf(config, opts.team)) {
      writeTeamHeader(process.stderr, id);
      const result = await runAuditForDsl(team, config, auditConfig, type ?? "all", auditOpts, opts.failOn);
      process.stdout.write(result.output);
      outputs.push(result.output);
      exitCode = Math.max(exitCode, result.exitCode);
    }
    if (opts.output) writeFileSync(opts.output, outputs.join(""), "utf8");
    process.exitCode = exitCode;
  } catch (err) {
    fail(err, true);
    const msg = err instanceof Error ? err.message : String(err);
    if (err instanceof ConfigLoadError) return;
    if (msg.includes("not installed")) process.exitCode = 11;
    else if (msg.includes("adapter") || msg.includes("API")) process.exitCode = 12;
  }
};

// ─── generate ───────────────────────────────────────────────────

function resolvedConfigForTeam(
  workspace: ResolvedConfig,
  teamConfig: ResolvedTeamConfig,
): ResolvedConfig {
  return {
    dsl: "",
    vars: teamConfig.vars,
    renders: teamConfig.renders,
    configDir: workspace.configDir,
    bindings: teamConfig.bindings,
    activeGuardrailPolicy: teamConfig.activeGuardrailPolicy,
    paths: teamConfig.paths,
  };
}

const handleGenerate: CommandHandlers["generate"] = async (type, opts) => {
  // --check writes nothing: it applies to the templates target only.
  const targets = {
    templates: type === undefined || type === "templates",
    guardrails: !opts.check && (type === undefined || type === "guardrails"),
    interface: !opts.check && (type === undefined || type === "interface"),
  };

  try {
    const config = await requireConfig(opts.config);
    if (!config) return;
    const teams = teamsOf(config, opts.team);

    const loaded = new Map<TeamRun, LoadedBinding[]>();
    const bindingsOf = async (run: TeamRun): Promise<LoadedBinding[]> => {
      const bindings = loaded.get(run) ?? await loadBindings(run.team.bindings);
      loaded.set(run, bindings);
      return bindings;
    };
    if (targets.guardrails && opts.binding?.length) {
      const software = new Set<string>();
      for (const run of teams) for (const b of await bindingsOf(run)) software.add(b.binding.software);
      const unknown = opts.binding.filter((name) => !software.has(name));
      if (unknown.length > 0) {
        process.stderr.write(`Error: --binding names no binding of the configuration: ${unknown.join(", ")}\n`);
        process.exitCode = 1;
        return;
      }
    }

    /** Generates the targets for one team; true when it failed. */
    const processTeam = async (run: TeamRun): Promise<boolean> => {
      const { id, team } = run;
      let exitWithError = false;
      const result = await checkTeam(team);
      if (!result.success) {
        process.stderr.write(
          `Schema validation failed${id ? ` for team ${id}` : ""}. Run 'agent-contracts validate' for details.\n`,
        );
        return true;
      }

      if (targets.templates) {
        const configuration = await configurationOf(opts.config, run, () => bindingsOf(run));
        if (opts.check) {
          const drift = driftFiles(await renderChecked(result.data!, team.renders, { configuration, check: true, otherDsls: otherDslsOf(config, id) }, result.prepared));
          if (drift.length > 0) {
            process.stderr.write(`Drift detected${id ? ` for team ${id}` : ""} in the following files:\n`);
            for (const f of drift) process.stderr.write(`  ${f}\n`);
            exitWithError = true;
          } else if (!opts.quiet) {
            process.stdout.write("No drift detected.\n");
          }
        } else {
          const rendered = await renderChecked(result.data!, team.renders, { configuration, dryRun: !!opts.dryRun, otherDsls: otherDslsOf(config, id) }, result.prepared);
          // A template may write a binding file (of any team) or one it extends: the bindings are then read again.
          if (rendered.some((f) => f.status === "written")) loaded.clear();
          const files = madeFiles(rendered);
          if (!opts.quiet) {
            const action = opts.dryRun ? "Would render" : "Rendered";
            process.stdout.write(`${action} ${files.length} file(s):\n`);
            for (const f of files) process.stdout.write(`  ${f}\n`);
          }
        }
      }

      if (targets.interface) {
        if (result.data!.team_interface) {
          const { runGenerateInterfaceCli } = await import("./commands/generate-interface.js");
          const { defaultInterfaceOutput } = await import("../interface-generator/index.js");
          runGenerateInterfaceCli({
            dsl: result.data!,
            // By default the file check reads: in the directory of the configuration.
            output: team.interfaceOutput ?? opts.output ?? join(config.configDir, defaultInterfaceOutput(opts.format as "yaml" | "json")),
            dryRun: !!opts.dryRun,
            format: opts.format as "yaml" | "json",
            quiet: !!opts.quiet,
          });
        } else if (type === "interface") {
          process.stderr.write("Error: DSL has no team_interface section.\n");
          exitWithError = true;
        }
      }

      if (targets.guardrails) {
        const generated = await guardrailsOf(config, run, result.data!, await bindingsOf(run), { filterBindings: opts.binding, dryRun: !!opts.dryRun });
        writeGuardrailDiagnostics(generated, id, !!opts.quiet);
        if (generated.diagnostics.some((d) => d.severity === "error")) exitWithError = true;
        if (!opts.quiet) {
          const action = opts.dryRun ? "Would generate" : "Generated";
          process.stdout.write(`${action} ${generated.outputFiles.length} file(s):\n`);
          for (const f of generated.outputFiles) process.stdout.write(`  ${f}\n`);
        }
      }

      return exitWithError;
    };

    let failed = false;
    for (const run of teams) {
      if (!opts.quiet) writeTeamHeader(process.stdout, run.id);
      if (await processTeam(run)) failed = true;
    }
    if (failed) process.exitCode = 1;
  } catch (err) {
    fail(err, true);
  }
};

// ─── navigation-index ───────────────────────────────────────────

/**
 * The navigation index of the DSL of a team (with its artifact registry laid over the artifacts of the DSL; its paths
 * fill the {NAME} of their path_patterns). A DSL that fails the checks: its issues on stderr and ChecksFailed.
 */
async function navigationIndexOf(team: ResolvedTeamConfig): Promise<ProjectNavigationIndex> {
  const registry = team.artifactBinding === undefined ? undefined : { ...team.artifactBinding, paths: team.paths };
  const result = await validateSchema(resolveDsl(team.dsl, team.vars, registry).data);
  if (!result.success) {
    const issues = result.diagnostics.map((d) => `  ${d.path}: ${d.message}`).join("\n");
    process.stderr.write(`Schema validation failed:\n${issues}\n`);
    throw new ChecksFailed("schema validation failed");
  }
  return buildNavigationIndex(result.data!, await deriveDsl(result.data!));
}

const handleNavigationIndex: CommandHandlers["navigationIndex"] = async (dir, opts) => {
  try {
    const teams = teamsOf(await loadConfig(opts.config), opts.team, dir);
    let failed = false;
    const indexes: ProjectNavigationIndex[] = [];
    for (const { id, team } of teams) {
      if (opts.format === "yaml" && !opts.quiet) writeTeamHeader(process.stdout, id);
      try {
        const index = await navigationIndexOf(team);
        indexes.push(opts.artifact ? selectArtifact(index, opts.artifact) : index);
        if (opts.format === "yaml") process.stdout.write(stringify(indexes[indexes.length - 1]));
      } catch (err) {
        // A DSL that fails the checks (navigationIndexOf wrote its issues): the other teams still run.
        if (!(err instanceof ChecksFailed)) throw err;
        failed = true;
      }
    }
    if (failed) {
      process.exitCode = 1;
      return;
    }
    if (opts.format === "json") process.stdout.write(JSON.stringify(keyedByTeam(teams, indexes), null, 2) + "\n");
  } catch (err) {
    fail(err);
  }
};

// ─── artifact-coverage ───────────────────────────────────────────

const handleArtifactCoverage: CommandHandlers["artifactCoverage"] = async (dir, opts) => {
  try {
    // The coverage module (and the schemas of artifact-contracts it reads) is loaded by the artifact-coverage command only, not to start every command.
    const { artifactFilesOf, buildCoverageReport, enumerateProjectFiles, formatCoverageText } = await import("../artifact-coverage/index.js");
    const config = await loadConfig(opts.config);
    const excludePatterns = config?.artifactCoverage?.exclude_patterns ?? [];
    const teams = teamsOf(config, opts.team, dir);

    const reports = [];
    for (const { id, team } of teams) {
      // The files of a team are those below its DSL; those of a single DSL are below its configuration, if any.
      const artifactFiles = artifactFilesOf(await navigationIndexOf(team));
      const projectRoot = id === undefined ? (config?.configDir ?? dirname(team.dsl)) : dirname(team.dsl);
      reports.push(buildCoverageReport(enumerateProjectFiles(projectRoot, excludePatterns), artifactFiles));
    }

    if (opts.format === "json") {
      process.stdout.write(JSON.stringify(keyedByTeam(teams, reports), null, 2) + "\n");
    } else {
      for (const [i, { id }] of teams.entries()) {
        writeTeamHeader(process.stdout, id);
        process.stdout.write(formatCoverageText(reports[i]));
      }
    }

    if (opts.minCoverage !== undefined) {
      const threshold = parseFloat(opts.minCoverage);
      if (teams[0].id === undefined) {
        const percent = reports[0].summary.coverage_percent;
        if (percent < threshold) {
          process.stderr.write(`Coverage ${percent}% is below threshold (${threshold}%)\n`);
          process.exitCode = 1;
        }
      } else if (!reports.every((r) => r.summary.coverage_percent >= threshold)) {
        process.stderr.write(`Coverage below threshold (${threshold}%)\n`);
        process.exitCode = 1;
      }
    }
  } catch (err) {
    fail(err);
  }
};

// ─── Export ─────────────────────────────────────────────────────

export const handlers: CommandHandlers = {
  resolve: handleResolve,
  validate: handleValidate,
  lint: handleLint,
  render: handleRender,
  check: handleCheck,
  score: handleScore,
  audit: handleAudit,
  generate: handleGenerate,
  navigationIndex: handleNavigationIndex,
  artifactCoverage: handleArtifactCoverage,
};
