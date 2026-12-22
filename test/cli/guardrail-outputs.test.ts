/**
 * generate guardrails keeps the content it does not manage, writes each file from one output, and writes nothing when
 * an output fails.
 */
import { describe, expect, it } from "vitest";
import { binding, GUARDRAIL_CONFIG, GUARDRAIL_DSL, project } from "../support/cli-project.js";

const base = (bindingText: string) => ({ "dsl.yaml": GUARDRAIL_DSL, "agent-contracts.config.yaml": GUARDRAIL_CONFIG, "a.yaml": bindingText });

describe("generate guardrails: existing content of a patch target", () => {
  it.each([
    ["json", `{\n  // kept by the user\n  "keep": true\n}\n`],
    ["yaml", `keep: true\n  : [broken\n`],
  ])("reports an error and leaves a %s file it cannot read as written", async (format, existing) => {
    const p = await project(base(binding("app", "g1", { o: { target: `out/x.${format}`, mode: "patch", inline_template: `{"added": 1}` } })));
    await p.write(`out/x.${format}`, existing);

    const result = await p.run("generate", "guardrails");

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(`x.${format}`);
    expect(await p.read(`out/x.${format}`)).toBe(existing);
  });

  it("writes the generated content into an empty file", async () => {
    const p = await project(base(binding("app", "g1", { o: { target: "out/x.json", mode: "patch", inline_template: `{"added": 1}` } })));
    await p.write("out/x.json", "\n");

    expect((await p.run("generate", "guardrails")).exitCode).toBe(0);
    expect(JSON.parse(await p.read("out/x.json"))).toEqual({ added: 1 });
  });

  it("replaces only the section of the same name with section_append", async () => {
    const block = "# BEGIN guard\nnew\n# END guard\n";
    const p = await project(base(binding("app", "g1", { o: { target: "out/rc.sh", mode: "patch", patch_strategy: "section_append", inline_template: block } })));
    await p.write("out/rc.sh", "# BEGIN guard-extra\nmine\n# END guard-extra\n");

    expect((await p.run("generate", "guardrails")).exitCode).toBe(0);
    expect((await p.run("generate", "guardrails")).exitCode).toBe(0);

    expect(await p.read("out/rc.sh")).toBe("# BEGIN guard-extra\nmine\n# END guard-extra\n" + block);
  });

  it.each(["deep_merge", "array_append"])("adds an item once when generated again (%s without array_merge_key)", async (strategy) => {
    const patch = strategy === "deep_merge" ? `{"hooks": [{"id": "gen"}]}` : `[{"id": "gen"}]`;
    const p = await project(base(binding("app", "g1", { o: { target: "out/x.json", mode: "patch", patch_strategy: strategy, inline_template: patch } })));

    await p.run("generate", "guardrails");
    await p.run("generate", "guardrails");

    expect(JSON.parse(await p.read("out/x.json"))).toEqual(JSON.parse(patch));
  });

  it.each([undefined, "section_append"])("appends a text patch without section markers once (%s)", async (strategy) => {
    const p = await project(base(binding("app", "g1", { o: { target: "out/x.sh", mode: "patch", ...(strategy ? { patch_strategy: strategy } : {}), inline_template: "echo gen\n" } })));
    await p.write("out/x.sh", "#!/bin/sh");

    await p.run("generate", "guardrails");
    await p.run("generate", "guardrails");

    expect(await p.read("out/x.sh")).toBe("#!/bin/sh\necho gen\n");
  });
});

describe("generate guardrails: several outputs", () => {
  const twoBindings = (a: string, b: string) => ({
    "dsl.yaml": GUARDRAIL_DSL,
    "agent-contracts.config.yaml": "dsl: ./dsl.yaml\nbindings: [./a.yaml, ./b.yaml]\nactive_guardrail_policy: default\n",
    "a.yaml": a,
    "b.yaml": b,
  });

  it("is an error when two outputs write the same file", async () => {
    const p = await project(twoBindings(
      binding("one", "g1", { o: { target: "out/hook", inline_template: "one\n" } }),
      binding("two", "g2", { o: { target: "out/hook", inline_template: "two\n" } }),
    ));

    const result = await p.run("generate", "guardrails");

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("output-conflict");
    expect(p.exists("out/hook")).toBe(false);
  });

  it("is an error when a render of a binding writes the file of an output", async () => {
    const p = await project(base(binding("app", "g1", { o: { target: "out/dev.md", inline_template: "one\n" } }, {
      renders: [{ context: "agent", inline_template: "two\n", output: "out/{agent.id}.md" }],
    })));

    const result = await p.run("generate", "guardrails");

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("output-conflict");
    expect(p.exists("out/dev.md")).toBe(false);
  });

  it("merges the patches of two bindings into one file", async () => {
    const p = await project(twoBindings(
      binding("one", "g1", { o: { target: "out/x.json", mode: "patch", inline_template: `{"a": 1}` } }),
      binding("two", "g2", { o: { target: "out/x.json", mode: "patch", inline_template: `{"b": 2}` } }),
    ));

    expect((await p.run("generate", "guardrails")).exitCode).toBe(0);
    expect(JSON.parse(await p.read("out/x.json"))).toEqual({ a: 1, b: 2 });
  });

  it("writes no file when a later output fails", async () => {
    const p = await project(twoBindings(
      binding("one", "g1", { o: { target: "out/one", inline_template: "new one\n" } }),
      binding("two", "g2", { o: { target: "out/two", inline_template: "{{#if}}broken" } }),
    ));
    await p.write("out/one", "old one\n");
    await p.write("out/two", "old two\n");

    const result = await p.run("generate", "guardrails");

    expect(result.exitCode).toBe(1);
    expect(await p.read("out/one")).toBe("old one\n");
    expect(await p.read("out/two")).toBe("old two\n");
  });
});

describe("generate guardrails: section_append with several sections", () => {
  const section = (id: string, body: string) => `# BEGIN ${id}\n${body}\n# END ${id}\n`;
  const withPatch = (block: string) =>
    base(binding("app", "g1", { o: { target: "out/rc.sh", mode: "patch", patch_strategy: "section_append", inline_template: block } }));

  it("adds the sections once when generated again", async () => {
    const block = `# header\n${section("a", "one")}${section("b", "two")}`;
    const p = await project(withPatch(block));

    await p.run("generate", "guardrails");
    await p.run("generate", "guardrails");

    expect(await p.read("out/rc.sh")).toBe(block);
  });

  it("replaces each section of the same id and appends the others, without the lines outside sections", async () => {
    const p = await project(withPatch(`# header\n${section("a", "new")}${section("b", "two")}`));
    await p.write("out/rc.sh", `mine\n${section("a", "old")}`);

    await p.run("generate", "guardrails");
    await p.run("generate", "guardrails");

    expect(await p.read("out/rc.sh")).toBe(`mine\n${section("a", "new")}${section("b", "two")}`);
  });
});

describe("generate guardrails: files of the same run", () => {
  it("writes no file when a source is a directory", async () => {
    const p = await project(base(binding("app", "g1", {
      first: { target: "out/one", inline_template: "one\n" },
      copy: { target: "out/two", source: "lib" },
    })));
    await p.write("lib/file", "x\n");

    const result = await p.run("generate", "guardrails");

    expect(result.exitCode).toBe(1);
    expect(p.exists("out/one")).toBe(false);
  });

  it("patches a file that a render of an earlier binding writes", async () => {
    const p = await project({
      "dsl.yaml": GUARDRAIL_DSL,
      "agent-contracts.config.yaml": "dsl: ./dsl.yaml\nbindings: [./a.yaml, ./b.yaml]\nactive_guardrail_policy: default\n",
      "a.yaml": binding("one", "g1", {}, { renders: [{ context: "agent", inline_template: `{"rendered": 1}`, output: "out/{agent.id}.json" }] }),
      "b.yaml": binding("two", "g2", { o: { target: "out/dev.json", mode: "patch", inline_template: `{"patched": 2}` } }),
    });

    expect((await p.run("check")).exitCode).toBe(0);
    for (let i = 0; i < 2; i++) {
      expect((await p.run("generate", "guardrails")).exitCode).toBe(0);
      expect(JSON.parse(await p.read("out/dev.json"))).toEqual({ rendered: 1, patched: 2 });
    }
  });

  it("uses a file of an earlier output as template and source on the first run", async () => {
    const p = await project(base(binding("app", "g1", {
      made: { target: "out/made.hbs", inline_template: "made\n" },
      templated: { target: "out/templated", template: "out/made.hbs" },
      copied: { target: "out/copied", source: "out/made.hbs" },
    }, { renders: [{ context: "agent", template: "out/made.hbs", output: "out/{agent.id}.txt" }] })));

    expect((await p.run("generate", "guardrails")).exitCode).toBe(0);

    for (const file of ["out/templated", "out/copied", "out/dev.txt"]) expect(await p.read(file)).toBe("made\n");
  });
});

describe("generate guardrails: patches of a file that a render writes apply to the render", () => {
  const files = {
    "dsl.yaml": GUARDRAIL_DSL,
    "agent-contracts.config.yaml": "dsl: ./dsl.yaml\nbindings: [./a.yaml, ./b.yaml]\nactive_guardrail_policy: default\n",
    "a.yaml": binding("one", "g1", {}, { renders: [{ context: "agent", template: "t.hbs", output: "out/{agent.id}.json", skip_empty: true }] }),
    "b.yaml": binding("two", "g2", { o: { target: "out/dev.json", mode: "patch", inline_template: `{"patched": 2}` } }),
  };

  it("writes nothing when the render cannot be patched, and succeeds once the template is fixed", async () => {
    const p = await project({ ...files, "t.hbs": `{"rendered": ` });

    const failed = await p.run("generate", "guardrails");

    expect(failed.exitCode).toBe(1);
    expect(failed.stderr).toContain("binding.two.outputs.o");
    expect(p.exists("out/dev.json")).toBe(false);

    await p.write("t.hbs", `{"rendered": 1}`);
    expect((await p.run("generate", "guardrails")).exitCode).toBe(0);
    expect(JSON.parse(await p.read("out/dev.json"))).toEqual({ rendered: 1, patched: 2 });
  });

  it("leaves no content of an earlier render when the render becomes empty", async () => {
    const p = await project({ ...files, "t.hbs": `{"rendered": 1}` });
    expect((await p.run("generate", "guardrails")).exitCode).toBe(0);
    await p.write("t.hbs", "");

    expect((await p.run("generate", "guardrails")).exitCode).toBe(0);

    expect(JSON.parse(await p.read("out/dev.json"))).toEqual({ patched: 2 });
  });
});

describe("generate: a binding file that a template writes", () => {
  const guard = (software: string, content: string) =>
    binding(software, "g1", { o: { target: `out/${software}`, inline_template: content } });

  it("generates the guardrails from the written content of a .json binding", async () => {
    const p = await project({
      "dsl.yaml": GUARDRAIL_DSL,
      "agent-contracts.config.yaml":
        "dsl: ./dsl.yaml\nbindings: [./a.json]\nactive_guardrail_policy: default\nrenders:\n  - { context: system, template: ./a.hbs, output: ./a.json }\n",
      "a.json": guard("app", "old\n"),
      "a.hbs": guard("app", "new\n"),
    });

    expect((await p.run("generate")).exitCode).toBe(0);

    expect(await p.read("out/app")).toBe("new\n");
  });

  it("generates the guardrails of a later team from the binding that an earlier team writes, with --binding", async () => {
    const p = await project({
      "dsl.yaml": GUARDRAIL_DSL,
      "agent-contracts.config.yaml": `teams:
  one:
    dsl: ./dsl.yaml
    bindings: [./a.yaml]
    active_guardrail_policy: default
    renders:
      - { context: system, template: ./b.hbs, output: ./b.yaml }
  two:
    dsl: ./dsl.yaml
    bindings: [./b.yaml]
    active_guardrail_policy: default
`,
      "a.yaml": guard("one", "one\n"),
      "b.yaml": guard("two", "old\n"),
      "b.hbs": guard("two", "new\n"),
    });

    expect((await p.run("generate", "--binding", "two")).exitCode).toBe(0);

    expect(await p.read("out/two")).toBe("new\n");
  });
});
