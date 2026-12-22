import { readFile, writeFile, mkdir, chmod, unlink, copyFile, stat } from "node:fs/promises";
import { resolve, dirname, extname, basename } from "node:path";
import { isDeepStrictEqual } from "node:util";
import YAML from "yaml";
import type { Dsl } from "../types.js";
import { madeFiles, renderTargets, type LoadedBinding, type RenderTargetRun, type ResolvedConfig } from "../ssot/config.js";
import type { BindingOutput, SoftwareBinding } from "../types.js";
import type { ContextType } from "../types.js";
import type {
  BindingGenerationContext,
  GenerateResult,
  GenerateDiagnostic,
} from "./types.js";
import { resolveChecks } from "./resolve-checks.js";
import { resolveBindingTargetPath } from "./resolve-paths.js";
import { renderText, templateRenderer, RENDERERS, type TemplateRenderer } from "../render-runtime/index.js";

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

/**
 * Merges `incoming` into `existing`. With a merge key, the items of `incoming` that share a key replace
 * the items of `existing` with that key as a group: one key may name several items (a guardrail with
 * several checks), so merging the output of an earlier generation again gives the same array.
 * Items without the key, and keys not in `existing`, are appended in the order of `incoming`; an item without the
 * key that `existing` already has is not appended again.
 */
function deepMergeArrays(
  existing: unknown[],
  incoming: unknown[],
  mergeKey?: string,
): unknown[] {
  const isNew = (item: unknown): boolean => !existing.some((e) => isDeepStrictEqual(e, item));
  if (!mergeKey) return [...existing, ...incoming.filter(isNew)];
  const keyOf = (item: unknown): { key: unknown } | undefined =>
    isPlainObject(item) && mergeKey in item ? { key: item[mergeKey] } : undefined;

  const groups = new Map<unknown, unknown[]>();
  for (const item of incoming) {
    const k = keyOf(item);
    if (k) {
      const group = groups.get(k.key);
      if (group) group.push(item);
      else groups.set(k.key, [item]);
    }
  }

  const merged: unknown[] = [];
  const placed = new Set<unknown>();
  const place = (key: unknown): void => {
    if (placed.has(key)) return;
    placed.add(key);
    merged.push(...groups.get(key)!);
  };
  for (const item of existing) {
    const k = keyOf(item);
    if (k && groups.has(k.key)) place(k.key);
    else merged.push(item);
  }
  for (const item of incoming) {
    const k = keyOf(item);
    if (k) place(k.key);
    else if (isNew(item)) merged.push(item);
  }
  return merged;
}

function deepMerge(
  existing: unknown,
  incoming: unknown,
  arrayMergeKey?: string,
): unknown {
  if (Array.isArray(existing) && Array.isArray(incoming)) {
    return deepMergeArrays(existing, incoming, arrayMergeKey);
  }
  if (isPlainObject(existing) && isPlainObject(incoming)) {
    const result: Record<string, unknown> = { ...existing };
    for (const [key, val] of Object.entries(incoming)) {
      result[key] = key in result
        ? deepMerge(result[key], val, arrayMergeKey)
        : val;
    }
    return result;
  }
  return incoming;
}

function parseContent(raw: string, format: string): unknown {
  if (format === "json") return JSON.parse(raw);
  if (format === "yaml") return YAML.parse(raw);
  throw new Error(`Unsupported format for patch parsing: ${format}`);
}

function serializeContent(data: unknown, format: string): string {
  if (format === "json") return renderText(RENDERERS.jsonDocument, data);
  if (format === "yaml") return renderText(RENDERERS.yamlDocument, data);
  throw new Error(`Unsupported format for patch serialization: ${format}`);
}

/**
 * Infer the output format from explicit setting or from template/target file extension.
 * Defaults to "json" for patch mode when nothing can be inferred.
 */
function inferOutputFormat(
  outputDef: BindingOutput,
  targetPath: string,
): "json" | "yaml" | "bash" | "text" {
  if (outputDef.format) return outputDef.format as "json" | "yaml" | "bash" | "text";

  // Strip .hbs suffix from template name before checking extension
  const templateRef = (outputDef.template ?? "").replace(/\.hbs$/, "");
  const refs = [templateRef, targetPath].filter(Boolean);

  for (const ref of refs) {
    const ext = extname(basename(ref)).toLowerCase();
    if (ext === ".json") return "json";
    if (ext === ".yaml" || ext === ".yml") return "yaml";
    if (ext === ".sh" || ext === ".bash") return "bash";
    if (ext === ".txt") return "text";
  }

  return "json"; // safe default for patch mode
}

/** `existing` with the lines of `incoming` appended on their own lines, unless `existing` already has them. */
function appendBlock(existing: string, incoming: string): string {
  const terminated = (s: string): string => (s === "" || s.endsWith("\n") ? s : `${s}\n`);
  if (`\n${terminated(existing)}`.includes(`\n${terminated(incoming)}`)) return existing;
  return terminated(existing) + incoming;
}

/**
 * Apply section_append: replace in `existing` the `# BEGIN <id>` / `# END <id>` sections that `incoming` has too, and
 * append the sections it does not have yet; the lines of `incoming` outside its sections take no part in that.
 * `incoming` is appended as a whole when it has no section or none of its ids is in `existing`, and nothing changes
 * when `existing` already has its lines.
 */
function applySectionBlock(existing: string, incoming: string): string {
  const appended = appendBlock(existing, incoming);
  if (appended === existing) return existing;

  // An entire section: the BEGIN line through the END line of the same id
  const section = (begin: string, end: string, flags: string): RegExp => new RegExp(
    `^#\\s*BEGIN\\s+${begin}(?=\\s|$)[^\\n]*(?:\\r?\\n)[\\s\\S]*?^#\\s*END\\s+${end}(?=\\s|$)[^\\n]*$`,
    flags,
  );
  const sameId = (id: string): RegExp => {
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return section(escaped, escaped, "m");
  };

  const sections = [...incoming.matchAll(section("(\\S+)", "\\1", "gm"))].map(([text, id]) => ({ text, id: id! }));
  if (!sections.some(({ id }) => sameId(id).test(existing))) return appended;

  return sections.reduce((content, { text, id }) => {
    const block = sameId(id);
    // Replace with a function to avoid `$` special chars in the replacement
    return block.test(content) ? content.replace(block, () => text) : appendBlock(content, `${text}\n`);
  }, existing);
}

/** The content of a file; undefined when there is none. Any other failure to read it is thrown. */
async function readExisting(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw err;
  }
}

/** The content of `targetPath` after the patch `patchContent` of its current content `existing`. */
function applyPatch(
  existing: string | undefined,
  targetPath: string,
  patchContent: string,
  outputDef: BindingOutput,
): string {
  const format = inferOutputFormat(outputDef, targetPath);
  const strategy = outputDef.patch_strategy ?? "deep_merge";

  // ── text / bash formats ──────────────────────────────────────────────────
  if (format === "text" || format === "bash") {
    return strategy === "section_append"
      ? applySectionBlock(existing ?? "", patchContent)
      : appendBlock(existing ?? "", patchContent);
  }

  // ── JSON / YAML formats ──────────────────────────────────────────────────
  const patchData = parseContent(patchContent, format);
  if (existing === undefined || existing.trim() === "") {
    return serializeContent(patchData, format);
  }
  const existingData = parseContent(existing, format);

  // "array_append" — also handle legacy "append" alias for backward compat
  if (
    (strategy === "array_append" || strategy === ("append" as string)) &&
    Array.isArray(existingData)
  ) {
    const merged = deepMergeArrays(
      existingData,
      Array.isArray(patchData) ? patchData : [patchData],
      outputDef.array_merge_key,
    );
    return serializeContent(merged, format);
  }

  const merged = deepMerge(existingData, patchData, outputDef.array_merge_key);
  return serializeContent(merged, format);
}

// ── Planned files ────────────────────────────────────────────────────────────

/** A patch of a file that an output declares. */
interface PlannedPatch {
  at: string;
  rendered: string;
  outputDef: BindingOutput;
}

/** What a run writes to one file: a copy of `source`, then `content`. */
interface PlannedFile {
  path: string;
  /** The output that planned it first. */
  at: string;
  /** Whether an output writes or copies the whole file (it is patched only otherwise). */
  whole: boolean;
  source?: string;
  /** The planned file that `source` names, when an earlier output of the run writes it. */
  from?: PlannedFile;
  content?: string;
  /** Patched from no content: an empty output with skip_empty removes the file first. */
  fresh?: boolean;
  /** The patches to apply to the file, in order. */
  patches: PlannedPatch[];
  executable: boolean;
}

/** The patches that cannot be applied, as diagnostics of the outputs that declare them. */
class PatchFailures extends Error {
  constructor(readonly diagnostics: GenerateDiagnostic[]) {
    super(diagnostics.map((d) => d.message).join("\n"));
  }
}

/**
 * The files of the outputs of the bindings. They are assembled first and written only when every output of the run
 * can be made: an output that writes or copies a whole file owns it, and patches apply one after another.
 */
class OutputPlan {
  readonly files = new Map<string, PlannedFile>();
  readonly removed = new Set<string>();

  /** A whole file (rendered content or a copy of a source): false when another output of the run already writes it. */
  write(path: string, file: Pick<PlannedFile, "at" | "source" | "content" | "executable">): boolean {
    if (this.files.has(path)) return false;
    this.removed.delete(path);
    this.files.set(path, { ...file, path, whole: true, from: file.source === undefined ? undefined : this.files.get(file.source), patches: [] });
    return true;
  }

  /** A patch of the content planned for the file, else of the file itself; applied by `resolve`. */
  patch(at: string, path: string, rendered: string, outputDef: BindingOutput): void {
    let file = this.files.get(path);
    if (!file) {
      file = { path, at, whole: false, fresh: this.removed.delete(path), patches: [], executable: false };
      this.files.set(path, file);
    }
    file.patches.push({ at, rendered, outputDef });
    file.executable ||= outputDef.executable === true;
  }

  /** An empty output with skip_empty: the file is removed unless another output of the run writes it. */
  remove(path: string): void {
    if (!this.files.has(path)) this.removed.add(path);
  }

  /** The files that outputs write as a whole, which no render may write too. */
  wholeFiles(): Set<string> {
    return new Set([...this.files].filter(([, file]) => file.whole).map(([path]) => path));
  }

  /** The content the run plans for a file, else the content of the file; undefined when there is none. */
  async read(path: string): Promise<string | undefined> {
    const planned = this.files.get(path);
    if (planned) return this.contentOf(planned);
    return this.removed.has(path) ? undefined : readExisting(path);
  }

  /**
   * Applies the patches. `renders` has the content that the renders of the run write to each of their files (undefined
   * for a file they do not make): a patch of such a file applies to it, not to the file. Throws PatchFailures.
   */
  async resolve(renders: ReadonlyMap<string, string | undefined>): Promise<void> {
    const failures: GenerateDiagnostic[] = [];
    for (const [path, content] of renders) {
      if (content !== undefined) this.removed.delete(path);
    }
    for (const file of this.files.values()) {
      if (file.patches.length === 0) continue;
      try {
        file.content = await this.contentOf(file, renders.has(file.path) ? { content: renders.get(file.path) } : undefined);
        file.patches = [];
      } catch (err) {
        if (!(err instanceof PatchFailures)) throw err;
        failures.push(...err.diagnostics);
      }
    }
    if (failures.length > 0) throw new PatchFailures(failures);
  }

  /** The content of a planned file: its own, else that of `base`, of its source or of the file, with its patches applied. */
  private async contentOf(file: PlannedFile, base?: { content: string | undefined }): Promise<string | undefined> {
    let patching = file.patches[0];
    try {
      let content = base ? base.content
        : file.content ?? (file.from ? await this.contentOf(file.from)
        : file.source !== undefined ? await readExisting(file.source)
        : file.fresh ? undefined : await readExisting(file.path));
      for (patching of file.patches) content = applyPatch(content, file.path, patching.rendered, patching.outputDef);
      return content;
    } catch (err) {
      if (err instanceof PatchFailures || !patching) throw err;
      const message = `Cannot patch '${file.path}': ${err instanceof Error ? err.message : String(err)}`;
      throw new PatchFailures([{ path: patching.at, message, severity: "error" }]);
    }
  }

  async commit(): Promise<void> {
    for (const path of this.removed) {
      try { await unlink(path); } catch { /* not found */ }
    }
    for (const [path, file] of this.files) {
      await mkdir(dirname(path), { recursive: true });
      if (file.source !== undefined) await copyFile(file.source, path);
      if (file.content !== undefined) await writeFile(path, file.content, "utf8");
      if (file.executable) await chmod(path, 0o755);
    }
  }
}

// ── Builtin templates ────────────────────────────────────────────────────────
//
// A builtin output assembles its input from the DSL and the binding; the Renderer Contract
// (renderers/) and the template (templates/) produce the text.

function emitCommand(ctx: BindingGenerationContext): string {
  return ctx.reporting?.commands?.["emit"] ?? 'echo "event: $event_name"';
}

/**
 * Input of `builtin:task-patterns`: maps each task ID to its agent, workflow,
 * and a structured tag map derived entirely from DSL declarations.
 */
function taskPatternsInput(ctx: BindingGenerationContext): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [taskId, task] of Object.entries(ctx.tasks)) {
    const agent = ctx.agents[task.target_agent];
    result[taskId] = {
      agent: task.target_agent,
      workflow: task.workflow,
      tags: {
        "task.id": taskId,
        "task.workflow": task.workflow,
        "agent.id": task.target_agent,
        ...(agent ? { "agent.role": agent.role_name } : {}),
      },
    };
  }
  return result;
}

/**
 * Input of `builtin:artifact-lookup`: maps each artifact ID to its declared path globs.
 * Only artifacts that have `path_patterns` are included so the output remains strictly
 * derived from the DSL — no project-specific patterns are ever hard-coded here.
 */
function artifactLookupInput(ctx: BindingGenerationContext): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [artifactId, artifact] of Object.entries(ctx.artifacts)) {
    if (artifact.path_patterns && artifact.path_patterns.length > 0) {
      result[artifactId] = {
        path_patterns: artifact.path_patterns,
        ...(artifact.exclude_patterns && artifact.exclude_patterns.length > 0
          ? { exclude_patterns: artifact.exclude_patterns }
          : {}),
      };
    }
  }
  return result;
}

/** An event name on one line, for a comment of a script. */
const oneLine = (name: string): string => name.replace(/[\r\n]+/g, " ");

/** A string as one word of sh. */
const shellWord = (value: string): string => `'${value.replaceAll("'", `'\\''`)}'`;

/**
 * Input of `builtin:git-hook`: the promotion events declared in `event_mapping`. Events whose
 * names start with `git:` or contain `promotion`, `commit`, or `push` are promotion events.
 * The command of each event reads its name from the variable `event_name`.
 */
function gitHookInput(ctx: BindingGenerationContext): { events: Array<{ name: string; command: string }> } {
  const emitCmd = emitCommand(ctx);
  const events = Object.keys(ctx.binding.event_mapping ?? {})
    .filter(
      (name) =>
        name.startsWith("git:") ||
        name.includes("promotion") ||
        name.includes("commit") ||
        name.includes("push"),
    )
    .map((name) => ({ name: oneLine(name), command: `event_name=${shellWord(name)}\n${emitCmd}` }));
  return { events };
}

const BUILTINS: Record<string, (ctx: BindingGenerationContext) => string> = {
  "event-mapping": (ctx) => renderText(RENDERERS.jsonDocument, ctx.binding.event_mapping ?? {}),
  "task-patterns": (ctx) => renderText(RENDERERS.jsonDocument, taskPatternsInput(ctx)),
  "artifact-lookup": (ctx) => renderText(RENDERERS.jsonDocument, artifactLookupInput(ctx)),
  "recorder": (ctx) =>
    renderText(RENDERERS.builtinRecorder, {
      emitCmd: emitCommand(ctx),
      eventNames: Object.keys(ctx.binding.event_mapping ?? {}).map(oneLine),
    }),
  "git-hook": (ctx) => renderText(RENDERERS.builtinGitHook, gitHookInput(ctx)),
};

/**
 * Renders a builtin output. Returns `null` for unknown builtin names so the caller can
 * push an "info" diagnostic and skip the output.
 */
function generateBuiltinContent(
  builtinName: string,
  ctx: BindingGenerationContext,
): string | null {
  return Object.hasOwn(BUILTINS, builtinName) ? BUILTINS[builtinName]!(ctx) : null;
}


export interface GenerateGuardrailsOptions {
  dsl: Dsl;
  config: ResolvedConfig;
  loadedBindings: LoadedBinding[];
  filterBindings?: string[];
  /** Assembles the outputs and reports their diagnostics without writing any file. */
  dryRun?: boolean;
  /** The other DSLs whose elements an include of a render may name (renderTargets). */
  otherDsls?: () => readonly unknown[];
}

export async function generateGuardrails(
  options: GenerateGuardrailsOptions,
): Promise<GenerateResult> {
  const { dsl, config, loadedBindings, filterBindings, dryRun, otherDsls } = options;
  // The renderer of the templates of the outputs of the bindings for the DSL (templateRenderer), made once when a template is rendered.
  let renderer: TemplateRenderer | undefined;
  const renderTemplate = async (template: string, context: unknown): Promise<string> => (renderer ??= await templateRenderer(dsl))(template, context);
  const outputFiles: string[] = [];
  const diagnostics: GenerateDiagnostic[] = [];

  // Select active policy
  const policyName = config.activeGuardrailPolicy;
  if (!policyName) {
    diagnostics.push({
      path: "config.active_guardrail_policy",
      message:
        "No active_guardrail_policy specified in config — no guardrails will be generated",
      severity: "warning",
    });
    return { outputFiles, diagnostics };
  }

  const policy = dsl.guardrail_policies[policyName];
  if (!policy) {
    diagnostics.push({
      path: "config.active_guardrail_policy",
      message: `Active guardrail policy "${policyName}" not found in DSL guardrail_policies`,
      severity: "error",
    });
    return { outputFiles, diagnostics };
  }

  // Build all_bindings map
  const allBindings: Record<string, LoadedBinding["binding"]> = {};
  for (const lb of loadedBindings) {
    allBindings[lb.binding.software] = lb.binding;
  }

  // Find reporting binding (one with `reporting` section)
  let reporting: BindingGenerationContext["reporting"] = null;
  for (const lb of loadedBindings) {
    if (lb.binding.reporting) {
      reporting = {
        commands: lb.binding.reporting.commands,
        fail_open: lb.binding.reporting.fail_open,
        timeout_ms: lb.binding.reporting.timeout_ms,
      };
      break;
    }
  }

  const paths = config.paths ?? {};
  const vars = config.vars ?? {};
  const plan = new OutputPlan();
  const renderRuns: RenderTargetRun[] = [];

  // Process each binding
  for (const lb of loadedBindings) {
    const binding = lb.binding as SoftwareBinding;

    if (filterBindings && !filterBindings.includes(binding.software)) {
      continue;
    }

    if (!binding.outputs && !binding.renders) continue;

    // Resolve checks for this binding
    const checkResult = resolveChecks(dsl, binding, policy);
    diagnostics.push(...checkResult.diagnostics);

    // Build generation context
    const ctx: BindingGenerationContext = {
      system: { id: dsl.system.id, name: dsl.system.name },
      guardrails: dsl.guardrails,
      policy,
      binding,
      all_bindings: allBindings,
      vars,
      paths,
      reporting,
      resolved_checks: checkResult.resolved,
      tasks: dsl.tasks,
      artifacts: dsl.artifacts,
      agents: dsl.agents,
      handoff_types: dsl.handoff_types,
      workflow: dsl.workflow,
    };

    // Process each output
    for (const [outputId, outputDef] of Object.entries(binding.outputs ?? {})) {
      const at = `binding.${binding.software}.outputs.${outputId}`;
      const error = (message: string): void => {
        diagnostics.push({ path: at, message, severity: "error" });
      };
      const writeWhole = (path: string, file: Pick<PlannedFile, "source" | "content">): void => {
        if (plan.write(path, { at, ...file, executable: outputDef.executable === true })) outputFiles.push(path);
        else error(`output-conflict: ${plan.files.get(path)!.at} and ${at} write the same file '${path}'`);
      };

      // Resolve target path
      const pathResult = resolveBindingTargetPath(
        outputDef.target,
        paths,
        binding.software,
      );
      diagnostics.push(...pathResult.diagnostics);

      if (pathResult.diagnostics.some((d) => d.severity === "error")) {
        continue;
      }

      const targetPath = resolve(config.configDir, pathResult.resolved);

      // ── source: file copy without template processing ──────────────────
      if (outputDef.source) {
        const sourcePath = resolve(config.configDir, outputDef.source);
        // A file that an earlier output of the run writes need not exist yet.
        if (!plan.files.has(sourcePath)) {
          const found = plan.removed.has(sourcePath) ? undefined : await stat(sourcePath).catch((err: NodeJS.ErrnoException) => {
            if (err.code !== "ENOENT") throw err;
            return undefined;
          });
          if (!found?.isFile()) {
            error(found ? `Source is not a file: ${sourcePath}` : `Source file not found: ${sourcePath}`);
            continue;
          }
        }
        writeWhole(targetPath, { source: sourcePath });
        continue;
      }

      // ── template / inline_template rendering ──────────────────────────
      let templateContent: string;
      if (outputDef.inline_template) {
        templateContent = outputDef.inline_template;
      } else if (outputDef.template) {
        // ── builtin template dispatch ──────────────────────────────────
        if (outputDef.template.startsWith("builtin:")) {
          const builtinName = outputDef.template.slice("builtin:".length);
          const builtinContent = generateBuiltinContent(builtinName, ctx);

          if (builtinContent === null) {
            diagnostics.push({
              path: at,
              message: `Builtin template "${outputDef.template}" is not yet implemented — skipping`,
              severity: "info",
            });
            continue;
          }

          writeWhole(targetPath, { content: builtinContent });
          continue;
        }

        const templatePath = resolve(config.configDir, outputDef.template);
        let template: string | undefined;
        try {
          template = await plan.read(templatePath);
        } catch (err) {
          error(`Cannot read template '${templatePath}': ${err instanceof Error ? err.message : String(err)}`);
          continue;
        }
        if (template === undefined) {
          error(`Template file not found: ${templatePath}`);
          continue;
        }
        templateContent = template;
      } else {
        error("Output has neither template, inline_template, nor source");
        continue;
      }

      const emit = (path: string, rendered: string): void => {
        if (outputDef.skip_empty === true && rendered.trim().length === 0) {
          plan.remove(path);
        } else if (outputDef.mode === "patch") {
          plan.patch(at, path, rendered, outputDef);
          outputFiles.push(path);
        } else {
          writeWhole(path, { content: rendered });
        }
      };

      // If group_by is set, render once per group
      if (outputDef.group_by) {
        const groupField = outputDef.group_by;
        const groups = new Map<string, typeof checkResult.resolved>();

        for (const rc of checkResult.resolved) {
          const key = String(
            (rc.check as Record<string, unknown>)[groupField] ?? "default",
          );
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key)!.push(rc);
        }

        for (const [groupKey, groupChecks] of groups) {
          const groupCtx = {
            ...ctx,
            resolved_checks: groupChecks,
            current_group: groupKey,
          };
          emit(resolve(targetPath, groupKey), await renderTemplate(templateContent, groupCtx));
        }
      } else {
        emit(targetPath, await renderTemplate(templateContent, ctx));
      }
    }

    // Process binding renders (entity-iteration rendering with full DSL context): each render target as a run renders it
    // (src/ssot/config.ts renderTargets): the context of its kind (the DSL alone, as a binding file names no configuration)
    // with the vars, the paths, the binding and its resolved checks added, and the output path with the paths of the
    // configuration in it, relative to the directory of the configuration.
    for (const [n, renderTarget] of (binding.renders ?? []).entries()) {
      let templateContent: string;
      if (renderTarget.inline_template) {
        templateContent = renderTarget.inline_template;
      } else if (renderTarget.template) {
        const templatePath = resolve(config.configDir, renderTarget.template);
        let template: string | undefined;
        let failure = "Template file not found";
        try {
          template = await plan.read(templatePath);
        } catch (err) {
          failure = `Cannot read template (${err instanceof Error ? err.message : String(err)})`;
        }
        if (template === undefined) {
          diagnostics.push({
            path: `binding.${binding.software}.renders`,
            message: `${failure}: ${templatePath}`,
            severity: "error",
          });
          continue;
        }
        templateContent = template;
      } else {
        diagnostics.push({
          path: `binding.${binding.software}.renders`,
          message: "Render target has neither template nor inline_template",
          severity: "error",
        });
        continue;
      }

      renderRuns.push({
        at: `binding.${binding.software}.renders[${n}]`,
        inline_template: templateContent,
        context: renderTarget.context as ContextType,
        output: resolve(config.configDir, resolveBindingRenderOutputPath(renderTarget.output, paths)),
        ...(renderTarget.include === undefined ? {} : { include: renderTarget.include }),
        ...(renderTarget.exclude === undefined ? {} : { exclude: renderTarget.exclude }),
        ...(renderTarget.skip_empty === true ? { skip_empty: true } : {}),
        ...(renderTarget.executable === true ? { executable: true } : {}),
        // The renders of a binding write no rule document: they render for no runtime (src/ssot/config.ts generateBindingsOf).
        runtime: "none",
        values: { vars, paths, binding, resolved_checks: checkResult.resolved },
      });
    }
  }

  if (diagnostics.some((d) => d.severity === "error")) {
    return { outputFiles: [], diagnostics };
  }

  // The renders of all bindings are one render: it writes nothing when one of them fails or writes a whole file of an
  // output, or when a patch cannot be applied (to the content of a render for a file of a render).
  try {
    if (renderRuns.length > 0) {
      const files = await renderTargets(dsl, renderRuns, {
        dryRun: !!dryRun, reserved: plan.wholeFiles(), otherDsls, beforeWrite: (renders) => plan.resolve(renders),
      });
      outputFiles.push(...madeFiles(files));
    } else {
      await plan.resolve(new Map());
    }
  } catch (err) {
    if (!(err instanceof PatchFailures)) throw err;
    diagnostics.push(...err.diagnostics);
    return { outputFiles: [], diagnostics };
  }
  if (!dryRun) await plan.commit();

  return { outputFiles, diagnostics };
}

/**
 * Resolve path variables ({name}) from config.paths in binding render output paths.
 * Uses the same {var} syntax as binding outputs target paths.
 */
function resolveBindingRenderOutputPath(
  output: string,
  paths: Record<string, string>,
): string {
  return output.replace(/\{(\w+)\}/g, (match, varName: string) => {
    const value = paths[varName];
    return value !== undefined ? value : match;
  });
}
