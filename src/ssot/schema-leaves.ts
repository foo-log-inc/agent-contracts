type Leaves = typeof import("ssot-contracts/schema-leaves");
let leaves: Leaves;

// operationLeaves はモジュールの評価時に関数を保持する。同期で呼ばれた時点でロード済みの実装に渡す。
export const schemaLint: Leaves["schemaLint"] = (...args) => leaves.schemaLint(...args);
export const schemaProblems: Leaves["schemaProblems"] = (...args) => leaves.schemaProblems(...args);
export const metaSchemaProblems: Leaves["metaSchemaProblems"] = (...args) => leaves.metaSchemaProblems(...args);

export async function loadSchemaLeaves(): Promise<void> {
  leaves ??= await import("ssot-contracts/schema-leaves");
}
