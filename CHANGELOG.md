# 変更履歴

## 未公開

- 実行時の依存から `handlebars` を外した。

## 0.37.15

- `navigation-index`、チームの interface、`score`、guardrails の解決処理を Contract の operation に移しました。公開関数の引数と同期の戻り値は維持しています。
- `constructor` などの継承プロパティと同名のキーが明示的に定義されていない場合、guardrail の診断は「規則なし」の info から「未定義」の error に変わります。パス変数も未定義の error になり、対象のファイルは書き出しません。`score` でも、継承したキーは scope の解決済み参照に数えません。
- 未検査の DSL を `buildNavigationIndex` に直接渡す場合、`linter` などの検証ツールで `commands[]` の `category` が欠けていると、従来は処理できた入力でも例外になります。`category` は契約で必須のため、検査済みの DSL には影響しません。

## 0.37.13

0.37.12 は npm に公開していないため、その変更は 0.37.13 に含まれます。

- npm の配布物に source map（`dist/agent-contracts.bundle.mjs.map`・`dist/index.js.map`）を含めないようにしました。展開後の大きさは 18.9 MB から 6.1 MB になります。
- `check` と `generate` で、binding のファイルを 1 回の実行で 1 回だけ読むようにしました（template がファイルを書いた場合は読み直します。次の項の場合を除き、出力は変わりません）。
- `generate --binding` で template が binding のファイルを書く場合は、guardrail の出力が書いた後の内容になります（`--binding` なしと同じです）。
- Contract の式のうち、左辺が Schema で必須か合成で必ず補われる箇所の `??` の既定値を削除しました（出力は変わりません）。

## 0.37.11

- ssot-contracts を 0.21.27 に固定し、契約の検査を生成した TypeScript から直接実行するようにしました。省略値、文字数、出力順の扱いを維持するように契約の記述を更新しました。

## 0.37.10

- ssot-contracts を 0.21.26 に更新しました。YAML の引用値や anchor に続くコメントと、字下げのない列の読み取りを修正しました。
- YAML の明示キー（`?`）は `yaml-error` になります。通常の `key: value` に書き換えてください。

## 0.37.9

- パッケージに同梱する Contract（`contracts/`）の id を `foo.log.contracts.<旧 id>` に改名しました（例: `agent.dsl` → `foo.log.contracts.agent.dsl`）。同梱の Contract を id で参照している設定（`extends`・`contract`・`--contract` など）は、新しい id に変えてください。診断の message に現れる id も変わります。公開している export、CLI の引数、`schemas/dsl.schema.json` には id が現れないため、これらの使い方は変わりません。DSL の書き方と生成物は変わりません。
- 引数の誤り（不明な command・option、値の無い option、必須の引数の欠落、選択肢・範囲の外の値、存在しない引数のファイル）の終了コードを 2 にしました（0.37.8 以前は 1）。command を指定しない実行の help は、これまでどおり 1 です。
- README の `audit` の終了コードの手書きの表を、`cli-contract.yaml` から生成する CLI Reference への参照に置き換えました。
- Contract の式の、使われない `??` の既定値を削除しました（出力は変わりません）。
- CLI の所要を公開済みの版と比べる `npm run perf:compare` を追加しました。

## 0.37.8

- `generate guardrails` は、全部の出力を組み立てられた時だけ書き込みます。`patch` の対象を読めない・解析できない場合は error にして書きません。同じ項目・同じ text は繰り返し追記せず、`section_append` は同じ id の節だけを置き換え、無い節は追記します。
- 同じ実行の前の出力が書くファイルは、後の出力の `template`・`source` と binding の renders の `template` に指定できます。renders が作るファイルは、同じ実行の `source`・`template` に指定できません。renders が作るファイルへの patch は、renders の内容に適用します。
- `builtin:git-hook` の emit の command は、`"$event_name"` のように引用符で囲んでください。引用符なしでは空白を含む名前が分割されます（0.37.7 以前は名前を引用して埋め込んでいたため、引用符の有無による結果が入れ替わります）。
- write の出力・builtin・source の複写と、binding の renders が同じファイルを書く場合は `output-conflict` の error にします。
- `builtin:git-hook`・`builtin:recorder` は event の名前を文字列のまま扱います。`builtin:git-hook` は、event ごとに `event_name` を設定してから emit の command を出力します。
- `check` は、`active_guardrail_policy` がある構成・チームについて、`generate guardrails` と同じ診断を書き込まずに実行します。
- 複数チームの構成で DSL のファイルを引数に指定した場合は、そのファイル（それを `dsl` に持つチーム）を対象にします。`validate .` のようにフォルダを引数に渡すと error になります。teams の無い構成の `--team`、どの binding にも無い `--binding`、DSL のどのチームにも無い `include` の名前は error にします。
- `generate --check` は何も書きません。`generate interface` の既定の出力先は、構成ファイルのフォルダです。
- `audit` の `--scope` を削除しました（効果がありませんでした）。
- `artifact-coverage` は、ASCII 以外の文字を含むパスを登録済みと数えられるようにしました。

## 0.37.7

- ssot-contracts 0.21.25 と behavior-contracts 0.13.29 で検査コードを再生成しました。
- YAML の読み込み時に、整数表記の値が −9,007,199,254,740,991 から 9,007,199,254,740,991 までの範囲を超えると、`not-json-compatible` で拒否します。
- ssot-contracts の `stringifyYaml` と `renderYaml` は、この範囲を超える整数値を指数表記で出力します。例えば `100000000000000000000` は `1e+20` になります。`resolve` の YAML 出力形式は従来どおりです。

## 0.37.6

- ssot-contracts 0.21.24 と behavior-contracts 0.13.29 で検査コードを再生成しました。
- YAML の最初の診断に位置情報がある場合、CLI はファイル名と行番号を表示します。複数のエラーを含む入力では、診断の件数と文言が変わります。

## 0.37.5

- ssot-contracts 0.21.23 と behavior-contracts 0.13.28 で検査コードを再生成しました。共通の型変換と標準処理を共有し、圧縮後の CLI bundle を 4,212,718 B から 3,663,447 B に縮小しました。

## 0.37.4

- CLI の通常コマンド実行後に V8 の compile cache を保存し、次の起動で再利用します。`NODE_DISABLE_COMPILE_CACHE=1` を指定した場合、Windows、保存先を利用できない環境では単独の ESM で起動します。
- CLI の合成、検査、operation、描画に生成コードを使うようにしました。
- `contracts/ssot.config.yaml` から個別の Leaf 宣言を削除し、変数と artifact registry の overlay を生成時に定義しました。ファイル合成用と検査用の binding は生成時に分離されます。チームの DSL の合成には [公開 API の resolveDsl](docs/compose-team.md) を利用できます。
- handoff の例生成を標準の処理に、ワークフロー図の色計算を Behavior に移しました。
