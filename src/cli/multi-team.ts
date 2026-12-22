import { resolve } from "node:path";
import { resolveDslPath, type ResolvedConfig, type ResolvedTeamConfig } from "../ssot/config.js";

/** The DSL file a command reads when neither its argument nor a configuration names one. */
export const DSL_DEFAULT = "agent-contracts.yaml";

export function isMultiTeamConfig(config: ResolvedConfig): boolean {
  return config.teams !== undefined && Object.keys(config.teams).length > 0;
}

export function getTeamEntries(
  config: ResolvedConfig,
  teamFilter?: string,
): [string, ResolvedTeamConfig][] {
  if (!config.teams) return [];
  const entries = Object.entries(config.teams);
  if (teamFilter) {
    const found = entries.filter(([k]) => k === teamFilter);
    if (found.length === 0) {
      throw new Error(
        `Team "${teamFilter}" not found. Available teams: ${entries.map(([k]) => k).join(", ")}`,
      );
    }
    return found;
  }
  return entries;
}

/** One team a command runs over: its id in a multi-team configuration (undefined otherwise) and its configuration. */
export interface TeamRun {
  id: string | undefined;
  team: ResolvedTeamConfig;
}

/** The one DSL at `dsl` with the values of the configuration as a whole. */
function singleRun(config: ResolvedConfig | null, dsl: string): TeamRun {
  return {
    id: undefined,
    team: {
      dsl,
      vars: config?.vars,
      bindings: config?.bindings ?? [],
      renders: config?.renders ?? [],
      activeGuardrailPolicy: config?.activeGuardrailPolicy,
      paths: config?.paths,
      artifactBinding: config?.artifactBinding,
    },
  };
}

/**
 * The teams a command runs over. With a multi-team configuration: each team (only the one `teamFilter` names, when
 * given), and when the argument `dir` names a file, the teams whose DSL it is, else that file alone. Otherwise the one
 * DSL that `dir` names (else the configuration's, else the default file). The default value of `dir` names no file.
 */
export function teamsOf(config: ResolvedConfig | null, teamFilter: string | undefined, dir?: string): TeamRun[] {
  if (config !== null && isMultiTeamConfig(config)) {
    const teams = getTeamEntries(config, teamFilter).map(([id, team]) => ({ id, team }));
    if (dir === undefined || dir === DSL_DEFAULT) return teams;
    const file = resolve(dir);
    const named = teams.filter((t) => t.team.dsl === file);
    if (named.length > 0) return named;
    if (teamFilter !== undefined) throw new Error(`Team "${teamFilter}" does not use the DSL file ${file}`);
    return [singleRun(config, file)];
  }
  if (teamFilter !== undefined) throw new Error(`Team "${teamFilter}" not found: the configuration has no teams`);
  return [singleRun(config, resolveDslPath(dir ?? DSL_DEFAULT, DSL_DEFAULT, config))];
}

/** Writes the line that heads the output of a team of a multi-team configuration (nothing for a single DSL). */
export function writeTeamHeader(stream: NodeJS.WriteStream, id: string | undefined): void {
  if (id !== undefined) stream.write(`\n--- Team: ${id} ---\n`);
}
