import { escapePointerToken } from "./pointer.js";

interface Condition {
  skip?: boolean;
  required?: string[];
  equals?: [string, unknown][];
}
interface Order {
  keys?: [string, Order][];
  branches?: [Condition, Order][][];
  items?: Order;
  rest?: Order;
}
export interface Layout {
  key: string;
  diagnostics: Record<string, unknown>;
  inverse: string[];
  settle: string[];
  schema: boolean;
  order: Order;
}

function collect(order: Order, value: Record<string, unknown>, keys: Map<string, Order>) {
  for (const [name, child] of order.keys ?? []) if (!keys.has(name)) keys.set(name, child);
  for (const alternatives of order.branches ?? []) {
    const selected = alternatives.find(([c]) => !c.skip && !c.required?.some(k => !(k in value)) &&
      !c.equals?.some(([key, expected]) => value[key] !== expected));
    if (selected) collect(selected[1], value, keys);
  }
}

// 生成時に確定した順序のうち、入力値で決まる分岐だけをここで選ぶ。
export function orderByContract(document: unknown, byPointer: ReadonlyMap<string, Order>, positions?: Map<string, unknown>): unknown {
  function visit(value: unknown, pointer: string, inherited?: Order): unknown {
    const order = byPointer.get(pointer) ?? inherited;
    if (Array.isArray(value)) {
      const array = value.map((v, i) => visit(v, pointer + "/" + i, order?.items));
      if (byPointer.has(pointer)) positions?.set(pointer, array);
      return array;
    }
    if (value === null || typeof value !== "object") return value;
    const obj = value as Record<string, unknown>;
    const keys = new Map<string, Order>();
    if (order) collect(order, obj, keys);
    const result: Record<string, unknown> = {};
    function put(name: string, sub?: Order) {
      result[name] = visit(obj[name], pointer + "/" + escapePointerToken(name), sub);
    }
    for (const [name, sub] of keys) if (name in obj) put(name, sub);
    for (const name of Object.keys(obj)) if (!keys.has(name)) put(name, order?.rest);
    if (byPointer.has(pointer)) positions?.set(pointer, result);
    return result;
  }
  return visit(document, "");
}
