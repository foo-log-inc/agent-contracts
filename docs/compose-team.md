# チームの DSL を合成する

`resolveDsl` はファイルに記述した親と参照を解決し、引数の変数を展開します。戻り値の `data` に合成結果、`basePaths` に親の絶対パス、`findings` に合成時の診断が入ります。

```ts
import { resolveDsl, validateSchema } from "agent-contracts";

const { data, findings } = resolveDsl("./team.yaml", { language: "TypeScript" });
const checked = await validateSchema(data);
if (checked.success) console.log(checked.data);
```

変数を指定しなければ `${vars.language}` はそのまま残ります。変数を指定して空の辞書を渡すと、未定義の変数はエラーになります。生成済みの binding を利用するため、呼び出し側で `contracts/ssot.config.yaml` を読む必要はありません。

`resolveDsl` は合成した値を返します。旧プロパティ名の変換と既定値の適用を含む検査結果が必要な場合は、例のように `validateSchema(data)` を呼びます。
