# 変更履歴

## 0.37.4

- CLI の合成、検査、operation、描画に生成コードを使うようにしました。
- `contracts/ssot.config.yaml` から個別の Leaf 宣言を削除し、変数と artifact registry の overlay を生成時に定義しました。ファイル合成用と検査用の binding は生成時に分離されます。チームの DSL の合成には [公開 API の resolveDsl](docs/compose-team.md) を利用できます。
- handoff の例生成を標準の処理に、ワークフロー図の色計算を Behavior に移しました。
