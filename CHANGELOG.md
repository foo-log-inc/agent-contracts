# 変更履歴

## 0.37.8

- `generate guardrails` は、全部の出力を組み立てられた時だけ書き込みます。`patch` の対象を読めない・解析できない場合は error にして書きません。同じ項目・同じ text は繰り返し追記せず、`section_append` は同じ id の節だけを置き換えます。
- write の出力・builtin・source の複写と、binding の renders が同じファイルを書く場合は `output-conflict` の error にします。
- `builtin:git-hook`・`builtin:recorder` は event の名前を文字列のまま扱います。`builtin:git-hook` は、event ごとに `event_name` を設定してから emit の command を出力します。
- `check` は、`active_guardrail_policy` がある構成・チームについて、`generate guardrails` と同じ診断を書き込まずに実行します。
- 複数チームの構成で DSL のファイルを引数に指定した場合は、そのファイル（それを `dsl` に持つチーム）を対象にします。teams の無い構成の `--team`、どの binding にも無い `--binding`、DSL のどのチームにも無い `include` の名前は error にします。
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
