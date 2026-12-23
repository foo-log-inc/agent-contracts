import { NavigationOperation } from "../generated/behaviors/foo.log.contracts.agent.navigation-operation@1.0.0.js";
import { NavigationTool } from "../generated/behaviors/foo.log.contracts.agent.navigation-tool@1.0.0.js";
import { NavigationArtifact } from "../generated/behaviors/foo.log.contracts.agent.navigation-artifact@1.0.0.js";
import { NavigationRoutes } from "../generated/behaviors/foo.log.contracts.agent.navigation-routes@1.0.0.js";
import type { Dsl } from "../types.js";
import { applyDefaults, type DslDerivation } from "../ssot/index.js";
import type {
  ArtifactOperation,
  ArtifactRoute,
  ArtifactRouteStep,
  CompiledArtifactNode,
  ProjectNavigationIndex,
} from "./types.js";

const validationTerm = /lint|check|validate|test|verify|audit/;

type ToolArtifactLink = ReturnType<typeof NavigationTool.links>[number];

function sortedOperations(entries: Map<string, ArtifactOperation>): ArtifactOperation[] {
  return [...entries.values()].sort((a, b) => a.tool.localeCompare(b.tool) || a.slot.localeCompare(b.slot));
}

function routeStep({ type, target, candidate_agents }: { type: string; target: string; candidate_agents: string[] }): ArtifactRouteStep {
  return type === "edit_artifact"
    ? { type, artifact: target, candidate_agents }
    : { type: "run_operation", operation: target, candidate_agents };
}

/**
 * Build the navigation index of a DSL, as `resolveDsl` returns it or as already
 * checked. The sections the DSL omits take the defaults of the Schemas of the
 * Contracts (contracts/), and a tool takes the values of the tool it extends (the
 * `inherit` of contracts/ssot.config.yaml); the DSL itself is not checked here
 * (`validate` is the check).
 */
/** The navigation index of `input`; `derivation` is that of the same DSL (deriveDsl). */
export function buildNavigationIndex(input: Partial<Dsl>, derivation: DslDerivation): ProjectNavigationIndex {
  const dsl = applyDefaults("dsl", input) as Dsl;
  const linksByArtifact = new Map<string, ToolArtifactLink[]>();
  const byTool = new Map<string, { read: Set<string>; write: Set<string>; validator: boolean }>();
  for (const [id, tool] of Object.entries(dsl.tools)) {
    const cli = !!tool.cli_contract;
    const slots = cli ? derivation.toolSlots[id] : [];
    if (slots === undefined) throw new Error(`The derivation of the DSL has no tool "${id}"`);
    const base = { id, cli, kind: tool.kind ?? "", command: tool.command ?? "", matches: validationTerm.test((tool.command ?? "").toLowerCase()), slots: slots.map(({ artifact, direction, slot }) => ({ artifact, direction, slot })), reads: [], writes: [] };
    const index = { read: new Set<string>(), write: new Set<string>(), validator: NavigationTool.validator(base) };
    byTool.set(id, index);
    const add = (link: ToolArtifactLink) => {
      const links = linksByArtifact.get(link.artifactId) ?? [];
      links.push(link);
      linksByArtifact.set(link.artifactId, links);
      (link.direction === "read" ? index.read : index.write).add(link.artifactId);
    };
    if (cli) NavigationTool.links(base).forEach(add);
    for (const cmd of tool.commands ?? []) {
      const input = { ...base, command: cmd.command, matches: validationTerm.test(cmd.category.toLowerCase()) || validationTerm.test(cmd.command.toLowerCase()), reads: cmd.reads ?? [], writes: cmd.writes ?? [] };
      index.validator ||= NavigationTool.validator(input);
      if (!cli) NavigationTool.links(input).forEach(add);
    }
  }

  const membership = new Map<string, CompiledArtifactNode["agents"]>();
  for (const [id, agent] of Object.entries(dsl.agents)) {
    for (const [role, ids] of [
      ["owners", agent.own_artifacts], ["editors", agent.can_write_artifacts], ["readers", agent.can_read_artifacts],
    ] as const) {
      for (const key of new Set(ids)) {
        const row = membership.get(key) ?? { owners: [], editors: [], readers: [] };
        row[role].push(id);
        membership.set(key, row);
      }
    }
  }
  const artifacts: Record<string, CompiledArtifactNode> = {};
  const agentsByArtifact = new Map<string, CompiledArtifactNode["agents"]>();

  for (const [artifactId, artifactDef] of Object.entries(dsl.artifacts)) {
    // Artifacts are read from the caller-supplied DSL. When artifact_binding is
    // configured, pass the DSL that resolveDsl() composed with the artifact registry, so its path_patterns apply.
    const artifactLinks = linksByArtifact.get(artifactId) ?? [];
    const sources = new Set<string>();
    const derived = new Set<string>();
    for (const id of new Set(artifactLinks.map(link => link.toolId))) {
      const refs = byTool.get(id)!;
      if (refs.write.has(artifactId)) for (const key of refs.read) sources.add(key);
      if (refs.read.has(artifactId)) for (const key of refs.write) derived.add(key);
    }
    const { agents, relations, properties } = NavigationArtifact.project({
      id: artifactId, type: artifactDef.type, authority: artifactDef.authority,
      manual_edit: artifactDef.manual_edit, change_control: artifactDef.change_control,
      sources: [...sources], derived: [...derived],
      ...(membership.get(artifactId) ?? { owners: [], editors: [], readers: [] }),
    });
    agentsByArtifact.set(artifactId, agents);
    const groups = {
      producers: new Map<string, ArtifactOperation>(),
      validators: new Map<string, ArtifactOperation>(),
      consumers: new Map<string, ArtifactOperation>(),
    };
    const processedPairs = new Set<string>();
    for (const link of artifactLinks) {
      const pairKey = `${link.toolId}:${link.direction}:${link.slot}:${link.command}`;
      if (processedPairs.has(pairKey)) continue;
      processedPairs.add(pairKey);
      const tool = dsl.tools[link.toolId];
      const refs = byTool.get(link.toolId)!;
      const { group, key, operation } = NavigationOperation.project({
        tool: link.toolId, cli: tool.cli_contract ?? "", command: link.command, fallback: tool.command ?? "",
        slot: link.slot, agents: tool.invokable_by ?? [], writes: refs.write.has(artifactId), validator: refs.validator,
      });
      const entries = groups[group as keyof typeof groups];
      if (!entries.has(key)) entries.set(key, operation);
    }

    const routes: CompiledArtifactNode["routes"] = {};
    const dedupedValidators = sortedOperations(groups.validators);
    const dedupedProducers = sortedOperations(groups.producers);

    const steps = NavigationRoutes.routes({
      id: artifactId, authority: properties.authority, editors: agents.editors,
      sources: relations.source_artifacts.map(id => ({ id, editors: agentsByArtifact.get(id)?.editors ?? [] })),
      producers: dedupedProducers, validators: dedupedValidators,
    });
    if (steps.validate.length) routes.validate = steps.validate as ArtifactRoute[];
    if (steps.regenerate.length) routes.regenerate = [{ purpose: "regenerate", steps: steps.regenerate.map(routeStep) }];
    if (steps.update.length) routes.update = [{ purpose: "update", steps: steps.update.map(routeStep) }];

    artifacts[artifactId] = {
      id: artifactId,
      files: {
        path_patterns: artifactDef.path_patterns ?? [],
        exclude_patterns: artifactDef.exclude_patterns ?? [],
      },
      properties: properties as CompiledArtifactNode["properties"],
      relations,
      operations: {
        producers: dedupedProducers,
        validators: dedupedValidators,
        consumers: sortedOperations(groups.consumers),
      },
      agents,
      routes,
    };
  }

  return {
    version: "1.0.0",
    generated_at: new Date().toISOString(),
    system: {
      id: dsl.system.id,
      name: dsl.system.name,
    },
    artifacts,
  };
}

/** The navigation index with the one artifact `artifactId` of `index`; an error when `index` has no such artifact. */
export function selectArtifact(index: ProjectNavigationIndex, artifactId: string): ProjectNavigationIndex {
  const node = index.artifacts[artifactId];
  if (!node) {
    throw new Error(`Artifact not found: ${artifactId}`);
  }
  return {
    ...index,
    artifacts: { [artifactId]: node },
  };
}
