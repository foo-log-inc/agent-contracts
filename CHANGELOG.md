# 変更履歴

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
