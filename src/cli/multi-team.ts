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

/**
 * The teams a command runs over: each team of a multi-team configuration (only the one `teamFilter` names, when
 * given), otherwise the one DSL that the argument `dir` names (else the configuration's, else the default file) with
 * the configuration's values.
 */
export function teamsOf(config: ResolvedConfig | null, teamFilter: string | undefined, dir?: string): TeamRun[] {
  if (config !== null && isMultiTeamConfig(config)) {
    return getTeamEntries(config, teamFilter).map(([id, team]) => ({ id, team }));
  }
  return [
    {
      id: undefined,
      team: {
        dsl: resolveDslPath(dir ?? DSL_DEFAULT, DSL_DEFAULT, config),
        vars: config?.vars,
        bindings: config?.bindings ?? [],
        renders: config?.renders ?? [],
        activeGuardrailPolicy: config?.activeGuardrailPolicy,
        paths: config?.paths,
        artifactBinding: config?.artifactBinding,
      },
    },
  ];
}

/** Writes the line that heads the output of a team of a multi-team configuration (nothing for a single DSL). */
export function writeTeamHeader(stream: NodeJS.WriteStream, id: string | undefined): void {
  if (id !== undefined) stream.write(`\n--- Team: ${id} ---\n`);
}
