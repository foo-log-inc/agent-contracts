import { describe, expect, it } from "vitest";
import { bindJson } from "../src/generated/behaviors/foo.log.contracts.agent.workflow@1.0.0.js";
import { handoffPayload } from "./support/handoff-helpers.js";

describe("生成コードの互換性", () => {
  it("明示例を優先し、無い場合は properties の順に必須項目だけを再帰的に生成する", () => {
    const schema = {
      type: "object", required: ["last", "rows", "first"],
      properties: {
        first: { example: false, const: 4, enum: [1, 2] },
        optional: { type: "number" },
        rows: { type: "array", items: { type: "object", required: ["a", "b"],
          properties: { a: { const: 0, enum: [3] }, b: { enum: ["one", "two"] } } } },
        last: { type: "string" },
      },
    };
    const example = { literal: "例" };
    expect(handoffPayload({ version: 1, schema, example })).toEqual(example);
    const payload = handoffPayload({ version: 1, schema });
    expect(JSON.stringify(payload)).toBe('{"first":false,"rows":[{"a":0,"b":"one"}],"last":"<last>"}');
    expect(handoffPayload({ version: 1, schema: { $ref: "#/definitions/example" } })).toEqual({});
  });

  const { sequenceDiagram } = bindJson({});
  function color(id: string) {
    const diagram = sequenceDiagram({ self: { "x-ssot-id": id, steps: [] }, steps: [],
      allTasks: [], allAgents: [], allTools: [], allArtifacts: [], allValidations: [] });
    return /rect (rgb\(.*\))/.exec(diagram)?.[1];
  }
  // 0.37.3 での値。zzzzzz は符号付き 32 bit に折り返すと -685785664。
  it.each([
    ["", "rgb(244,240,240)"],
    ["abc", "rgb(240,241,244)"],
    ["日本語", "rgb(240,244,242)"],
    ["😀", "rgb(243,240,244)"],
    ["A😀日", "rgb(244,240,244)"],
    ["zzzzzz", "rgb(244,240,244)"],
    ["aaaaaa", "rgb(244,244,240)"],
    ["AAAAAA", "rgb(240,244,240)"],
    ["zzzzzzz", "rgb(240,244,241)"],
    ["workflow".repeat(24), "rgb(244,243,240)"],
    ["AaAaAaAaAaAaAaAaAaAaAaAa", "rgb(240,240,244)"],
  ])("ワークフロー名 %j の RGB が一致する", (id, expected) => expect(color(id)).toBe(expected));

  it("色相の全360通りで丸め境界を含めて旧版と一致する", () => {
    for (let h = 0; h < 360; h++) {
      const c = (1 - Math.abs(2 * 0.95 - 1)) * 0.15;
      const x = c * (1 - Math.abs((h / 60) % 2 - 1));
      const m = 0.95 - c / 2;
      const rgb = [[c,x,0],[x,c,0],[0,c,x],[0,x,c],[x,0,c],[c,0,x]][Math.floor(h / 60)];
      expect(color(String.fromCharCode(360 + h))).toBe("rgb(" + rgb.map(v => Math.round((v + m) * 255)).join(",") + ")");
    }
  });
});
