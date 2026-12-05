/** The merge operators of a DSL document (`$append`, `$prepend`, `$insert_after`, `$replace`, `$remove`). */

export interface AppendOperator {
  $append: Record<string, unknown>;
}

export interface PrependOperator {
  $prepend: Record<string, unknown>;
}

export interface InsertAfterOperator {
  $insert_after: { after: string; entries: Record<string, unknown> };
}

export interface ReplaceOperator {
  $replace: unknown;
}

export interface RemoveOperator {
  $remove: (string | { id: string })[];
}

export type MergeableRecord<T> =
  | Record<string, T>
  | AppendOperator
  | PrependOperator
  | InsertAfterOperator
  | ReplaceOperator
  | RemoveOperator;
