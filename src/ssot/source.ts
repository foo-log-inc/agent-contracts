import { posix, relative, resolve, sep } from "node:path";
import { directorySource, type Config, type SpecSource } from "ssot-contracts";
import { documents, resolutions } from "../generated/behaviors/documents.js";
import { CONTRACT_TEXTS } from "../generated/embedded-assets/index.js";

/**
 * The sources of ssot-contracts that hold the embedded Contracts (contracts/) and one document: the bindings of
 * contracts/ssot.config.yaml for the kind of the document name the document as their file. This is the one place
 * that builds a source; everything that asks ssot-contracts about a document goes through src/ssot/index.ts.
 *
 * The root of a source is the root of the file system, so that a file that a document names is read wherever it is
 * (an absolute path, a path outside the working directory). A document is either a file of the disk, read and
 * composed as the `compose` of its bindings declares (fileSource: its `$ref`s, its parents, its `$clone`s, the
 * inheritance of its tools, the vars), or a value, the content of a file of the working directory (a mount of one
 * file) that is checked as it is given, with the old names of its members read as the new ones and the `default` of
 * the Schemas applied (documentSource): a document is composed once, when it is read from its file. A file that the document names (the cli_contract and
 * component_contract of a tool, `format: pointer` Relations) is read relative to the directory of the document: the
 * directory of the file, or the working directory for a value.
 */

/** The documents the Contracts describe: a DSL (and the entities of its sections), the configuration, a binding. */
export type DocumentKind = "dsl" | "config" | "binding";

type Compose = Record<string, unknown>;

interface Binding {
  files?: string[];
  contract: string;
  select?: string;
  compose?: Compose;
  [member: string]: unknown;
}

interface SsotConfig {
  contracts: string[];
  /** The Leaf class name -> the path of its module (contracts/leaves.ts), relative to the root of the repository. */
  leaves?: Record<string, string>;
  instances: Binding[];
}

const CONFIG = documents["contracts/ssot.config.yaml"] as SsotConfig;

/** The Contract of the document as a whole, by kind. */
export const DOCUMENT_CONTRACT: Readonly<Record<DocumentKind, string>> = {
  dsl: "foo.log.contracts.agent.dsl",
  config: "foo.log.contracts.agent.config",
  binding: "foo.log.contracts.agent.binding",
};

/** The name of the file of the working directory whose content is the document (the file on the disk, if any, is not read). */
const DOCUMENT_FILE = ".agent-contracts-document.yaml";

/** Where the embedded Contracts are mounted (a directory of the root that only the mount is read from). */
const CONTRACTS_MOUNT = ".agent-contracts-embedded/contracts";

/**
 * Where the Renderer Contracts of a run of `generate` are mounted: that of the outputs of operations (the embedded
 * renderers/json-document.yaml) and that of the templates of the render targets (the embedded renderers/template.yaml).
 */
const RENDERERS_MOUNT = ".agent-contracts-embedded/renderers";
const JSON_RENDERER = "json-document.yaml";

/** The Renderer Contract of the templates of the render targets (the `renders` of a configuration and of a binding file), as a binding of `generate` names it. */
export const TEMPLATE_RENDERER = `${RENDERERS_MOUNT}/template.yaml`;

/** Where the text of the `n`th template of a run that is given as text (an `inline_template` of a binding file) is mounted, relative to the root. */
export function inlineTemplateFile(n: number): string {
  return `.agent-contracts-embedded/templates/${n}.hbs`;
}

/** A binding of `generate` (the `generate` of the configuration of ssot-contracts, docs/render.md of ssot-contracts). */
export type GenerateBinding = NonNullable<Config["generate"]>[number];

/**
 * The files of contracts/ but contracts/ssot.config.yaml (the configuration that sourceOf builds from it): the YAML files
 * as the documents that the build parsed (src/generated/behaviors/documents.js, `npm run behaviors:compile`), which a
 * source reads without parsing them, and the files that are not YAML (the sources that a Behavior takes with
 * `sourceRef`, the module of the Leaves) as their texts.
 */
const CONTRACT_DOCUMENTS: Readonly<Record<string, unknown>> = {
  ...Object.fromEntries(Object.entries(documents).filter(([path]) => path.startsWith("contracts/") && path !== "contracts/ssot.config.yaml")),
  ...CONTRACT_TEXTS,
};

interface DeclaredContract {
  id?: unknown;
  extends?: unknown;
  inverseRelations?: unknown;
  "x-diagnostics"?: Record<string, unknown>;
}

const DECLARED_CONTRACTS: ReadonlyMap<string, DeclaredContract> = new Map(
  Object.values(CONTRACT_DOCUMENTS).flatMap((doc) =>
    typeof doc === "object" && doc !== null && typeof (doc as DeclaredContract).id === "string"
      ? [[(doc as DeclaredContract).id as string, doc as DeclaredContract] as const]
      : [],
  ),
);

/**
 * The `x-diagnostics` of the Contract with this id (`<id>` or `<id>@<version>`): how the violations of the Contract
 * become diagnostics (src/ssot/diagnostics.ts). A Contract that extends another one has the declarations of its
 * ancestors, which it may replace by name (`relations`, `behaviors`) or as a whole (`identity`).
 */
export function diagnosticsDeclarationOf(contract: string): Record<string, unknown> {
  const declared = DECLARED_CONTRACTS.get(contract.split("@")[0]);
  if (declared === undefined) return {};
  const parentId = typeof declared.extends === "string" ? declared.extends : undefined;
  const inherited = parentId === undefined ? {} : diagnosticsDeclarationOf(parentId);
  const own = declared["x-diagnostics"] ?? {};
  const merged: Record<string, unknown> = { ...inherited, ...own };
  for (const key of ["relations", "behaviors"]) {
    if (inherited[key] !== undefined || own[key] !== undefined) {
      merged[key] = { ...(inherited[key] as object | undefined), ...(own[key] as object | undefined) };
    }
  }
  return merged;
}

/** Whether `name` is an inverse Relation of the Contract with this id (`<id>` or `<id>@<version>`) or of an ancestor. */
export function isInverseRelationOf(contract: string, name: string): boolean {
  const declared = DECLARED_CONTRACTS.get(contract.split("@")[0]);
  if (declared === undefined) return false;
  const inverse = declared.inverseRelations;
  if (typeof inverse === "object" && inverse !== null && Object.hasOwn(inverse, name)) return true;
  return typeof declared.extends === "string" && isInverseRelationOf(declared.extends, name);
}

function contractOf(binding: Binding): string {
  return binding.contract.split("@")[0];
}

/** Whether `binding` names the files of the binding of the document of `kind` as a whole: the bindings of one document name the same files. */
function namesFilesOf(kind: DocumentKind, binding: Binding): boolean {
  const whole = CONFIG.instances.find((b) => contractOf(b) === DOCUMENT_CONTRACT[kind]);
  return JSON.stringify(binding.files ?? []) === JSON.stringify(whole?.files ?? []);
}

/**
 * Whether a binding is one of the bindings of a document of `kind` that is checked: those of the files of the DSL, and
 * the binding of the configuration or of a binding file as a whole. The bindings of the run of the render of the
 * context of the system (foo.log.contracts.agent.team, foo.log.contracts.agent.binding-guardrails) are only in that run (configurationSource).
 */
function belongsTo(kind: DocumentKind, binding: Binding): boolean {
  return kind === "dsl" ? namesFilesOf("dsl", binding) : contractOf(binding) === DOCUMENT_CONTRACT[kind];
}

/** The select patterns of the bindings of a kind (JSON Pointer patterns of the elements that are Instances of their own). */
export function selectsOf(kind: DocumentKind): string[] {
  return CONFIG.instances.filter((b) => belongsTo(kind, b) && b.select !== undefined).map((b) => b.select!);
}

/** The embedded Contract files below their directory (contracts/), as the mount holds them. */
const CONTRACT_MOUNT_FILES: Readonly<Record<string, unknown>> = Object.fromEntries(
  Object.entries(CONTRACT_DOCUMENTS).map(([path, value]) => [path.slice("contracts/".length), value]),
);

/** The root of every source: the root of the file system. */
const ROOT = resolve("/");

/**
 * The path of `path` (absolute, or relative to the working directory) as a source spells it: a source whose root is the
 * root of the file system spells a path as its absolute path (`/` first), in the paths it reports (the files of
 * `generate`) and in the IDs of the Instances (`{file}`).
 */
function fromRoot(path: string): string {
  return posix.join("/", relative(ROOT, resolve(path)).split(sep).join("/"));
}

/** The absolute path of `file`, a path relative to the root of a source. */
export function absolutePath(file: string): string {
  return resolve(ROOT, file);
}

/**
 * A file of a source (`file`, relative to the root), bound by the bindings `bound` with the `compose` that `composeOf`
 * makes of the declared one and the members of `override` (the scope of the bindings in a run that holds several
 * documents). With `document`, the file is a mount of its value.
 */
interface Placed {
  bound: (b: Binding) => boolean;
  file: string;
  composeOf: (declared: Compose) => Compose;
  document?: { value: unknown };
  override?: Record<string, unknown>;
}

/** The Renderer Contracts that the bindings of `generate` of a run name (TEMPLATE_RENDERER and that of the outputs of operations), by their file below RENDERERS_MOUNT. */
const RENDERER_MOUNT_FILES: Readonly<Record<string, unknown>> = Object.fromEntries(
  [JSON_RENDERER, TEMPLATE_RENDERER.slice(RENDERERS_MOUNT.length + 1)].map((name) => [name, documents[`renderers/${name}`]]),
);

/** The configurations that configOf returned, by their JSON text (the last CONFIGS_KEPT of them). */
const CONFIGS = new Map<string, Config>();
const CONFIGS_KEPT = 32;

/**
 * The configuration of a source: `config`, or the object that an earlier source of the process was given for an equal
 * configuration. ssot-contracts checks a configuration object once in a process, so the sources of a run that bind
 * documents alike (the document of a kind, each binding file, the renders of the teams) share the check. Only the last
 * CONFIGS_KEPT configurations are kept, so that a process that reads many files does not keep them all.
 */
function configOf(config: Config): Config {
  const key = JSON.stringify(config);
  const known = CONFIGS.get(key);
  if (known !== undefined) return known;
  if (CONFIGS.size >= CONFIGS_KEPT) CONFIGS.delete(CONFIGS.keys().next().value!);
  CONFIGS.set(key, config);
  return config;
}

/**
 * A source with the embedded Contracts and the files `placed`, with the bindings `generate` of `generate` and the text
 * files `texts` (the templates given as text, by their path relative to the root).
 */
function sourceOf(placed: readonly Placed[], generate: readonly GenerateBinding[] = [], texts: Readonly<Record<string, string>> = {}): SpecSource {
  const instances = placed.flatMap((p) =>
    CONFIG.instances
      .filter(p.bound)
      .map(({ files: _files, compose, ...b }) => ({ ...b, ...p.override, paths: [p.file], compose: p.composeOf(compose ?? {}) })),
  );
  const mounted = placed.flatMap((p) => (p.document === undefined ? [] : [[p.file, { file: JSON.parse(JSON.stringify(p.document.value ?? null)) as unknown }] as const]));
  return directorySource(ROOT, {
    config: configOf({ contracts: [CONTRACTS_MOUNT], ...(CONFIG.leaves === undefined ? {} : { leaves: CONFIG.leaves }), instances, ...(generate.length === 0 ? {} : { generate }) } as Config),
    // The resolutions of the Contracts that the build recorded: the mount holds the Contract files at the same places relative to each other.
    resolutions,
    mounts: {
      [CONTRACTS_MOUNT]: { files: CONTRACT_MOUNT_FILES },
      // The Leaf modules at the paths that contracts/ssot.config.yaml names (relative to the root, as when the Behaviors are generated).
      ...Object.fromEntries(Object.values(CONFIG.leaves ?? {}).map((path) => [path, { file: CONTRACT_TEXTS[path] }])),
      ...(generate.length === 0 ? {} : { [RENDERERS_MOUNT]: { files: RENDERER_MOUNT_FILES } }),
      ...Object.fromEntries(Object.entries(texts).map(([path, text]) => [path, { file: text }])),
      ...Object.fromEntries(mounted),
    },
  });
}

/** The bindings of `generate` of `outputs`: each renders the output of the operation with the JSON Renderer Contract. */
function operationBindings(outputs: readonly OperationOutput[]): GenerateBinding[] {
  return outputs.map((g) => ({
    renderer: `${RENDERERS_MOUNT}/${JSON_RENDERER}`,
    input: { contract: g.contract, operation: g.operation, ...(g.include === undefined ? {} : { forEach: "instance" as const, include: g.include }) },
    output: g.output,
  }));
}

/**
 * The `compose` of a document that is checked: the old names of its members read as the new ones (the `rename` of the
 * declared `compose`) and the `default` of the Schemas applied. The rest of the declared `compose` is that of a file
 * (fileSource).
 */
function checkCompose({ rename }: Compose): Compose {
  return { ...(rename === undefined ? {} : { rename }), defaults: true };
}

/** The path of the document of `documentSource`: the file DOCUMENT_FILE of the working directory. */
function documentFile(): string {
  return posix.join(fromRoot(process.cwd()), DOCUMENT_FILE);
}

/**
 * A source with the embedded Contracts and `document` (at the working directory), bound by the Instances of `kind`.
 * The document is checked as it is given (the composition that the bindings declare is that of a file, fileSource),
 * with the old names of its members read as the new ones and the `default` of the Schemas applied (checkCompose).
 */
export function documentSource(kind: DocumentKind, document: unknown): SpecSource {
  return sourceOf([{ bound: (b) => belongsTo(kind, b), file: documentFile(), composeOf: checkCompose, document: { value: document } }]);
}

/**
 * The output of an operation of the Instances of a Contract (one JSON array, in the order of the Instances), at
 * `output`; with `include`, the output of the one Instance of those IDs that the run holds (one JSON value).
 */
export interface OperationOutput {
  contract: string;
  operation: string;
  output: string;
  include?: string[];
}

/** The DSL `document` at the working directory, bound as documentSource binds it. */
function dslPlaced(document: unknown): Placed {
  return { bound: (b) => belongsTo("dsl", b), file: documentFile(), composeOf: checkCompose, document: { value: document } };
}

/**
 * The source of `documentSource` for a DSL, with a `generate` binding for each of `outputs`: `generate` with the
 * `content` option returns each output (rendered by the JSON Renderer Contract) and writes nothing.
 */
export function operationSource(document: unknown, outputs: readonly OperationOutput[]): SpecSource {
  return sourceOf([dslPlaced(document)], operationBindings(outputs));
}

/** A source with the embedded Contracts and their Leaves and no document: the operations that the helpers of the templates run take the values that a template gives them. */
export function contractsSource(): SpecSource {
  return sourceOf([]);
}

/** A document of a run as it was read (composed, with the defaults applied): its file (absolute, or relative to the working directory) and its value. */
export interface ReadDocument {
  path: string;
  value: unknown;
}

/**
 * The documents of a run with the bindings of a configuration: the configuration file (`config`) and the team of a
 * configuration with several teams (`team`), and the DSL and the binding files that it names, as they were read.
 */
export interface ConfigurationDocuments {
  config: string;
  team?: string;
  dsl: ReadDocument;
  bindings: readonly ReadDocument[];
}

/** The Contracts that only the run of the render of the context of the system binds (configurationSource): what names the DSL, the binding files and the active guardrail policy of the render, and a binding file as the implementations of its guardrails. */
const RUN_CONTRACTS = { names: "foo.log.contracts.agent.team", bindingFile: "foo.log.contracts.agent.binding-guardrails" } as const;

/** The ID of the Instance of foo.log.contracts.agent.team that names the DSL of `run`: the configuration as a whole has the ID of its file (`id: "{file}"`), a team its name. */
export function teamInstanceOf(run: { config: string; team?: string }): string {
  return run.team ?? fromRoot(run.config);
}

/**
 * The configuration file of the disk (`config`, composed as its bindings declare; the configuration as a whole and
 * each of its teams), and the DSL and the binding files that it names, at their paths, as the values that were read
 * (a document is composed once; the DSL is bound as operationSource binds it). The bindings of the DSL have the scope
 * global, as those of the configuration and the binding files declare, so that the configuration refers to the DSL
 * and the bindings by their files (`match: file`).
 */
function configurationPlaced(run: ConfigurationDocuments): Placed[] {
  return [
    { bound: (b) => contractOf(b) === RUN_CONTRACTS.names, file: fromRoot(run.config), composeOf: ({ rename: _rename, ...declared }) => declared },
    { bound: (b) => belongsTo("dsl", b), file: fromRoot(run.dsl.path), composeOf: checkCompose, document: { value: run.dsl.value }, override: { scope: "global" } },
    ...run.bindings.map((binding): Placed => ({ bound: (b) => contractOf(b) === RUN_CONTRACTS.bindingFile, file: fromRoot(binding.path), composeOf: checkCompose, document: { value: binding.value } })),
  ];
}

/**
 * The source of the render of the context of the system with the bindings of a configuration (configurationPlaced),
 * with a `generate` binding of the operation systemContext of the configuration (no `team`) or of the team `team`, at
 * `output`.
 */
export function configurationSource(run: ConfigurationDocuments, output: string): SpecSource {
  return sourceOf(configurationPlaced(run), operationBindings([{ contract: `${RUN_CONTRACTS.names}@1.0.0`, operation: "systemContext", output, include: [teamInstanceOf(run)] }]));
}

/** The navigation index of a DSL as the one Instance of the run of a render that renders it (foo.log.contracts.agent.navigation-index; a value that src/navigation-index/ builds). */
const NAVIGATION_INDEX = { contract: "foo.log.contracts.agent.navigation-index", file: ".agent-contracts-embedded/navigation-index.json" } as const;

/**
 * The source of a run of `generate` that renders the templates of render targets (src/ssot/config.ts renderTargets):
 * the DSL `dsl` (bound as operationSource binds it) or, with `configuration`, the configuration with its DSL and
 * binding files (configurationPlaced); the navigation index of the DSL, when it is given, as the Instance of
 * foo.log.contracts.agent.navigation-index; the bindings `generate` and the templates given as text, `texts` (by their path relative to the root).
 */
export function renderSource(
  dsl: unknown,
  generate: readonly GenerateBinding[],
  texts: Readonly<Record<string, string>>,
  options: { configuration?: ConfigurationDocuments; navigationIndex?: unknown },
): SpecSource {
  const documents = options.configuration === undefined ? [dslPlaced(dsl)] : configurationPlaced(options.configuration);
  const index: Placed[] = options.navigationIndex === undefined ? [] : [{ bound: (b) => contractOf(b) === NAVIGATION_INDEX.contract, file: NAVIGATION_INDEX.file, composeOf: (declared) => declared, document: { value: options.navigationIndex } }];
  return sourceOf([...documents, ...index], generate, texts);
}

/**
 * A source with the embedded Contracts and the file `path` (absolute, or relative to the working directory) of the
 * disk, bound as the document of `kind` as a whole (the binding that composes the file; the elements are bound when
 * the composed value is checked, documentSource) and composed as its `compose` declares, with the values of the run
 * (`run`: the `vars` of a DSL, the `overlay` of its artifact registry) added. The `rename` of the `compose` and the
 * `default` of the Schemas are not applied (checkCompose applies them when the composed value is checked): the value
 * is the document as it is composed. `file` is the path of the file relative to the root of the source.
 */
export function fileSource(kind: DocumentKind, path: string, run: Compose = {}): { source: SpecSource; file: string } {
  const file = fromRoot(path);
  return { source: sourceOf([{ bound: (b) => contractOf(b) === DOCUMENT_CONTRACT[kind], file, composeOf: ({ rename: _rename, ...declared }) => ({ ...declared, ...run }) }]), file };
}

/** The path of `path` (absolute, or relative to the working directory) relative to the root of a source, as a `compose` names a file. */
export function rootPath(path: string): string {
  return fromRoot(path);
}
