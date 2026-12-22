// The Behavior that the contexts of the templates of the agents, the tasks, the tools and the artifacts share: their
// Contracts name it with `sourceRef: ./prompt-context.ts#PromptContext.relatedGuardrails` and declare the Relations
// `allGuardrails` and `allGuardrailPolicies` and the operation `nodeType` it reads.
// This file is not compiled by itself: ssot-contracts takes the source of the method into the module of each Contract.

export class PromptContext {
  /**
   * The guardrails of the element: those it lists in `guardrails` (in its order), then those whose `scope` names it
   * (in the order of the document), each once and only when the guardrail is defined; `source` tells which of the two
   * names it. Each has the severity and the action of the first rule that names it of the guardrail policies (in the
   * order of the document), when one does.
   */
  @behavior static relatedGuardrails(self: Self, allGuardrails: Guardrail[], allGuardrailPolicies: GuardrailPolicy[]): { guardrail_id: string; description: string; rationale?: string | null; tags: string[]; source: string; severity?: string | null; action?: WireValue | null }[] {
    const kind: string = this.nodeType(self);
    const id: string = self["x-ssot-id"] ?? "";
    const listed: string[] = self.guardrails ?? [];
    const defined: { id: string; description: string; rationale?: string | null; tags: string[]; names: string[] }[] = allGuardrails.map((g) => ({
      id: g["x-ssot-id"] ?? "",
      description: g.description,
      ...(g.rationale != null ? { rationale: g.rationale } : {}),
      tags: g.tags ?? [],
      names: kind === "agent" ? (g.scope.agents ?? []) : kind === "task" ? (g.scope.tasks ?? []) : kind === "tool" ? (g.scope.tools ?? []) : (g.scope.artifacts ?? []),
    }));
    const scoped: string[] = defined.filter((g) => g.names.includes(id)).map((g) => g.id);
    const ids: string[] = [...listed, ...scoped].reduce<string[]>((acc, g) => (acc.includes(g) ? acc : [...acc, g]), [] as string[]);
    const rules: { guardrail: string; severity: string; action: WireValue }[] = allGuardrailPolicies
      .map((p) => p.rules.map((r) => ({ guardrail: r.guardrail, severity: r.severity, action: r.action })))
      .flat();
    const found: { id: string; description: string; rationale?: string | null; tags: string[]; names: string[] }[] = ids.map((gid) => defined.filter((g) => g.id === gid)).flat();
    const entries: { guardrail_id: string; description: string; rationale?: string | null; tags: string[]; source: string; severity?: string | null; action?: WireValue | null }[] = found.map((g) => {
      const rule = rules.filter((r) => r.guardrail === g.id)[0] ?? null;
      const severity = rule?.severity ?? null;
      const action = rule?.action ?? null;
      return {
        guardrail_id: g.id,
        description: g.description,
        ...(g.rationale != null ? { rationale: g.rationale } : {}),
        tags: g.tags,
        source: listed.includes(g.id) && scoped.includes(g.id) ? "both" : listed.includes(g.id) ? "entity" : "scope",
        ...(severity != null ? { severity: severity } : {}),
        ...(action != null ? { action: action } : {}),
      };
    });
    return entries;
  }
}
