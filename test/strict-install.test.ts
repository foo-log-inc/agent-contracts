import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import ts from "typescript";
import { compiledBehaviors } from "../src/generated/behaviors/index.js";

/**
 * 生成物が参照するパッケージを ssot-contracts の公開 entry に限定する。
 * 直接実行する契約には runtime の import は不要。生成 CLI は従来どおり runtime を参照する。
 * 公開する依存だけを持つ環境でも dist/index.js が sample を検証し、出力を生成できることを確かめる。
 */
const ROOT = join(__dirname, "..");
const PACKAGE = { dependencies: {}, ...JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) } as { dependencies: Record<string, string>; devDependencies: Record<string, string> };

function filesOf(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return filesOf(path);
    return /\.(js|ts)$/.test(entry.name) ? [path] : [];
  });
}

/** The specifiers of the packages that a module imports (static, dynamic, type-only and re-exports): not a relative path and not a module of Node.js. */
function packageImportsOf(file: string): string[] {
  return ts
    .preProcessFile(readFileSync(file, "utf8"), true, true)
    .importedFiles.map((f) => f.fileName)
    .filter((specifier) => !specifier.startsWith(".") && !specifier.startsWith("node:"));
}

describe("the generated modules import only entries of ssot-contracts", () => {
  const ssotExports = (JSON.parse(readFileSync(join(ROOT, "node_modules", "ssot-contracts", "package.json"), "utf8")) as { exports: Record<string, unknown> }).exports;
  const entries = new Set(Object.keys(ssotExports).map((key) => (key === "." ? "ssot-contracts" : `ssot-contracts/${key.slice(2)}`)));

  /** The imports of packages in `files` that are not an entry of ssot-contracts, and the modules of `runtimeModules` that do not import the runtime from it. */
  function faultsOf(files: string[], runtimeModules: string[]): { outside: string[]; withoutRuntime: string[] } {
    return {
      outside: files.flatMap((file) => packageImportsOf(file).filter((s) => !entries.has(s)).map((s) => `${relative(ROOT, file)}: ${s}`)),
      withoutRuntime: runtimeModules.filter((file) => !packageImportsOf(file).includes("ssot-contracts/bc-runtime")).map((file) => relative(ROOT, file)),
    };
  }

  it("ssot-contracts は開発時だけ使用する", () => {
    expect(PACKAGE.devDependencies).toHaveProperty("ssot-contracts");
    expect(PACKAGE.dependencies).not.toHaveProperty("ssot-contracts");
    expect(PACKAGE.dependencies).not.toHaveProperty("behavior-contracts");
  });

  it("契約の生成モジュールが揃い、外部依存は ssot-contracts の公開 entry に限られる", () => {
    const files = filesOf(join(ROOT, "src", "generated", "behaviors"));
    // Behavior を持たない Contract の検査モジュールも、外部依存の照合には含める。
    const modules = Object.keys(compiledBehaviors).map(key => join(ROOT, "src", "generated", "behaviors", key + ".js"));
    // At least the 36 modules that test/behaviors.test.ts counts.
    expect(modules.length).toBeGreaterThanOrEqual(36);
    expect(files).toEqual(expect.arrayContaining(modules));
    expect(faultsOf(files, [])).toEqual({ outside: [], withoutRuntime: [] });
  });

  it("the generated CLI program (src/generated/cli-contract/) imports, of the packages, entries of ssot-contracts only, and the runtime from ssot-contracts/bc-runtime", () => {
    const files = filesOf(join(ROOT, "src", "generated", "cli-contract"));
    const program = join(ROOT, "src", "generated", "cli-contract", "bc", "cli-program.ts");
    expect(files).toContain(program);
    expect(faultsOf(files, [program])).toEqual({ outside: [], withoutRuntime: [] });
  });
});

describe("the library (dist/index.js) in a strict installation", () => {
  const BASELINE = join(ROOT, "test", "fixtures", "render-baseline", "runs", "templates-sample", "sample", "output");
  let dir: string;
  let installed: string;

  beforeAll(() => {
    expect(existsSync(join(ROOT, "dist", "index.js")), "dist/index.js (npm run build, or npx tsup)").toBe(true);
    dir = mkdtempSync(join(tmpdir(), "agent-contracts-strict-"));
    // The package as `npm pack` makes it, unpacked where an installation puts it.
    const pack = spawnSync("npm", ["pack", "--json", "--ignore-scripts", "--pack-destination", dir], { cwd: ROOT, encoding: "utf8" });
    expect(pack.status, pack.stderr).toBe(0);
    const [{ filename }] = JSON.parse(pack.stdout) as { filename: string }[];
    installed = join(dir, "node_modules", "agent-contracts");
    mkdirSync(installed, { recursive: true });
    const untar = spawnSync("tar", ["-xzf", join(dir, filename), "-C", installed, "--strip-components=1"], { encoding: "utf8" });
    expect(untar.status, untar.stderr).toBe(0);
    // Next to it, the dependencies of package.json only (each a link to the installed package, as pnpm links them).
    for (const name of Object.keys(PACKAGE.dependencies)) {
      const link = join(dir, "node_modules", name);
      mkdirSync(dirname(link), { recursive: true });
      symlinkSync(realpathSync(join(ROOT, "node_modules", name)), link, "dir");
    }
    // Without outputs of an earlier render: the render writes every file of the baseline.
    cpSync(join(ROOT, "sample"), join(dir, "sample"), { recursive: true, filter: (source) => source !== join(ROOT, "sample", "output") });
    writeFileSync(
      join(dir, "consumer.mjs"),
      [
        'import { loadBindings, loadConfig, madeFiles, renderTargets, resolveDsl, validateSchema } from "agent-contracts";',
        'const config = await loadConfig("agent-contracts.config.yaml");',
        "const result = await validateSchema(resolveDsl(config.dsl, config.vars).data);",
        'const faults = [...result.diagnostics.filter((d) => d.severity !== "warning"), ...result.references.validate];',
        'const configuration = { config: process.cwd() + "/agent-contracts.config.yaml", dsl: config.dsl, bindings: await loadBindings(config.bindings) };',
        "const files = madeFiles(await renderTargets(result.data, config.renders, { configuration }));",
        "process.stdout.write(JSON.stringify({ success: result.success, faults, files: files.length }));",
      ].join("\n"),
    );
  }, 60_000);

  afterAll(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it("公開型は開発時のパッケージを参照しない", () => {
    const imports = packageImportsOf(join(installed, "dist", "index.d.ts"));
    expect(imports.filter(name => ["ssot-contracts", "behavior-contracts", "zod"].includes(name.split("/")[0]))).toEqual([]);
  });

  it("has no behavior-contracts that the package can resolve (negative control: the installation is strict)", () => {
    const result = spawnSync(process.execPath, ["--input-type=module", "--eval", 'await import("behavior-contracts/runtime")'], { cwd: installed, encoding: "utf8" });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("ERR_MODULE_NOT_FOUND");
  });

  it("validates the sample and renders its templates as the CLI does", () => {
    const result = spawnSync(process.execPath, [join(dir, "consumer.mjs")], { cwd: join(dir, "sample"), encoding: "utf8" });
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ success: true, faults: [], files: 4 });
    for (const name of readdirSync(BASELINE)) {
      expect(readFileSync(join(dir, "sample", "output", name), "utf8"), name).toBe(readFileSync(join(BASELINE, name), "utf8"));
    }
  });
});
