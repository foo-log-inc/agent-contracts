// The Behavior that every element which can carry an extension (`x-*` member) shares: the entity Contracts of the
// node types of `extensions[].scope` name it with `sourceRef: ./extension-host.ts#ExtensionHost.requiredExtensionsPresent`
// and declare the Relations `usedExtensions` and `allExtensions` and the operation `nodeType` it reads.
// This file is not compiled by itself: ssot-contracts takes the source of the method into the module of each Contract.

export class ExtensionHost {
  /**
   * Every declaration of `extensions` that is `required` and applies to this node type (no `scope`, or a `scope`
   * that names the node type) has a member of the element. One violation for each declaration that is missing, at
   * the position of the member that would hold it (the diagnostic names the element: `path: parent:1`).
   */
  @behavior static requiredExtensionsPresent(self: Self, usedExtensions: XExtensionDecl[], allExtensions: XExtensionDecl[]): VerdictWithItems {
    const kind: string = this.nodeType(self);
    const used: string[] = usedExtensions.map((d) => d["x-ssot-id"] ?? "");
    const missing: XExtensionDecl[] = allExtensions
      .filter((d) => d.required === true)
      .filter((d) => (d.scope ?? []).length === 0 || (d.scope ?? []).includes(kind))
      .filter((d) => !used.includes(d["x-ssot-id"] ?? ""));
    const items: VerdictItem[] = missing.map((d) => ({
      path: "/" + [...(d["x-ssot-id"] ?? "")].map((c) => (c === "/" ? "~1" : c === "~" ? "~0" : c)).join(""),
      reason: "Required extension \"" + (d["x-ssot-id"] ?? "") + "\" is missing on " + kind + ".",
    }));
    return items.length === 0
      ? { valid: true, reason: "", items: [] as VerdictItem[] }
      : { valid: false, reason: "", items: items };
  }
}
