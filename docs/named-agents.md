# named agent の定義の手順と雛形

この文書は、AI 組織の各チームが、担当するプロダクトごとに named agent（名前を持つ担当のエージェント）を定義し、エージェントごとのドメイン知識を agent-contracts と artifact-contracts で結び付けるための手順と雛形を示す。

- 対象: AI 組織の各チーム（案件のチーム・技術のチームなど）の統括と担当
- 前提: チームのワークスペースに、agent-contracts の DSL（`agents/agent-contracts.yaml`）と artifact-contracts の宣言（`agents/artifact-contracts.yaml`）がある。ワークスペースが git のリポでない場合は、2 節に記載した置き方による

## 1. 定義の単位

- 1 プロダクト = 1 named agent を基本とし、プロダクトは 1 リポに対応させる。
- 同じプロダクトの言語の移植（例: TypeScript 版のリポと Rust 版のリポ）は、1 つの agent にまとめる。別の CLI・別の公開パッケージとして版を持つリポは、別の agent にする。
- 1 つのリポの中に独立したプロダクトが複数ある場合（例: 1 つのリポに受注のアプリと在庫のアプリがある）は、プロダクトごとに agent を分け、artifact の `path_patterns` でリポの中の範囲を分ける。
- 名前は英小文字・数字・`-`（30 文字まで）とする。`lead`・`coo` は使用しない。連絡のアドレスは `<チームのアドレス>.<名前>`、作業のセッションは `w-<名前>` とする。

## 2. 定義の置き場

named agent は、次の 3 か所で定義する。1 と 2 はチームが PR で変更し、3 はチームが組織の定義の管理者に依頼する。

| # | 置き場 | 内容 | 変更する者 |
|---|---|---|---|
| 1 | チームのワークスペースの `agents/agent-contracts.yaml` の `agents.<名前>` | 役割（`role_name`・`purpose`・`responsibilities`）、持つ成果物（`own_artifacts`・`can_write_artifacts`）、読む成果物（`can_read_artifacts`）、プロダクトに固有の規則（`rules`）、ドメイン知識の出典（`sections`） | チームの統括・担当（PR と、作成者と別の者の監査） |
| 2 | チームのワークスペースの `agents/artifact-contracts.yaml` の `artifacts.<名前>` | そのリポ（またはリポの中の範囲）の `path_patterns` | 同上 |
| 3 | 組織の定義（連絡の基盤の名前の表と、AI 組織の画面が読む組織の定義） | `agent <チームのアドレス>.<名前> <sandbox>/w-<名前>` の行 | 組織の定義の管理者（セキュリティ統括）。チームは 5.3 節の依頼文で依頼する |

- 1 と 2 は同じ commit で変更し、agent の `own_artifacts` と artifact の ID を一致させる。
- チームのワークスペースが git のリポでない（チーム全体の DSL が無い）場合は、各プロダクトのリポの agent-contracts の DSL に、1 をそのプロダクトの 1 件ずつ置く。チームのためだけに新しいリポを作らない（定義とドメイン知識が別のリポに分かれるため）。
- プロダクトのリポの artifact-contracts に成果物が宣言済みの場合は、2 の成果物を足さず、named agent の `can_write_artifacts`・`can_read_artifacts` に既存の成果物の ID を並べる。既存の agent が所有する成果物は、named agent の `own_artifacts` に入れない（所有を 1 か所に保つ）。リポ全体の成果物を足すと既存の成果物と範囲が重なり、`artifact-contracts validate --check-files` が「同じファイルが複数の成果物に当たる」エラーで失敗する。成果物が宣言されていないリポでは、リポ全体を指す成果物（`path_patterns: ["**"]`）を 1 件宣言し、`own_artifacts` に指定する。
- AI 組織の画面に出る named agent は、3 の行と 1 対 1 に対応する。1・2 だけを定義しても画面には出ない。3 の行はチームの sandbox から書き込めないため、必ず管理者に依頼する。
- 画面のメンバーの欄には、担当範囲・リポ・ドメイン知識の欄が無い。ドメイン知識は画面ではなく、1・2 の DSL に持つ（4 節）。
- 組織の定義の agent の行の正本は、各チームの agent-contracts の DSL に移す計画がある。移行の後は、3 の依頼は 1 の DSL の変更に置き換わる。移行までは、本節の 3 か所で定義する。

## 3. AI 組織の画面に出るまでの流れ

1. チームが 1・2 を PR で変更し、監査を経て merge する。
2. チームが管理者に 3 の行の追加を依頼する（5.3 節）。
3. 管理者が組織の定義に行を追加し、連絡の基盤の名前の表と、AI 組織の画面の組織の定義に登録する。登録の後、連絡のアドレス `<チームのアドレス>.<名前>` が引けるようになる。
4. AI 組織の画面の取り込み（ホストの定期の処理。5 分ごと）が組織の定義を読み、named agent を、アドレスの親（チームの統括）のチームの担当として表示する。

## 4. ドメイン知識の置き方

- 正本はリポの中に置く: `README.md`・`docs/`・リポの `CLAUDE.md`／`AGENTS.md`・契約（`cli-contract.yaml`・OpenAPI・リポの `agent-contracts.yaml`／`artifact-contracts.yaml`）。
- チームの規則・決定事項のうち、そのプロダクトに固有の事項は、チームの知識の索引の該当ファイルを、agent の `sections` の「ドメイン知識の出典」に列挙する。
- agent の定義には出典の位置だけを記載し、本文を写さない（写しは更新されず、正本と食い違う）。
- 機械で守らせる事項（必須の手順・禁止事項）は、`rules` に ID 付きで記載する。
- named agent の作業のセッションは、そのリポのフォルダを作業のフォルダとして起動する（リポの `CLAUDE.md` が読み込まれる）。

## 5. 雛形

### 5.1 agents/agent-contracts.yaml

```yaml
artifacts:
  <名前>:
    type: source
    description: "<owner>/<repo> のプロダクト"
agents:
  <名前>:
    role_name: "<名前> 担当"
    purpose: "<owner>/<repo>（<プロダクトの説明を 1 行>）の実装・修正・試験・文書・リリースを担う named agent"
    mode: read-write
    responsibilities:
      - "<repo> の実装・試験・文書・リリースを行う"
      - "<repo> の欠陥・脆弱性の issue を起票し、修正まで完了する"
    own_artifacts: [<名前>]
    can_write_artifacts: [<名前>]
    can_read_artifacts: [<名前>, docs, test-code]
    rules:
      - id: R-<名前の英大文字>-001
        severity: mandatory
        description: "<そのプロダクトに固有の必須の規則>"
    sections:
      - title: ドメイン知識の出典
        content: |
          - <repo>/README.md
          - <repo>/docs/
          - <repo>/cli-contract.yaml
          - <チームの知識の索引の該当ファイル>
```

- `role_name` と `purpose` は必須である。`rules` の各項目は `id`・`description`・`severity`（`mandatory`・`recommended`・`optional` のいずれか）が必須である。
- `can_read_artifacts` の `docs`・`test-code` は、チームの DSL に宣言済みの共通の成果物の ID に置き換える。
- `own_artifacts`・`can_write_artifacts`・`can_read_artifacts` で参照する成果物の ID は、同じ DSL の `artifacts` 節にも宣言する（無いと validate が参照の不在で失敗する）。DSL の宣言は `type` と `description` だけの既定値とし、範囲（`path_patterns`）は 5.2 節の artifact-contracts の宣言にだけ持たせる。両者は agent-contracts の設定ファイル（`agent-contracts.config.yaml`）の `artifact_binding` で結び付け、artifact-contracts の宣言が項目ごとに上書きする（`docs/spec/artifact-binding-spec.md` の 3.1 節・4.2 節）。

```yaml
# agent-contracts.config.yaml
dsl: ./agents/agent-contracts.yaml
artifact_binding: ./agents/artifact-contracts.yaml
```

### 5.2 agents/artifact-contracts.yaml

```yaml
artifacts:
  <名前>:
    type: source
    authority: canonical
    path_patterns:
      - "<repo のフォルダ>/"
```

1 つのリポの中で agent を分ける場合は、`path_patterns` にリポの中のフォルダを指定し、agent ごとの範囲が重ならないようにする。

### 5.3 組織の定義への追加の依頼（チームの統括 → セキュリティ統括）

```text
[REQUEST named-agents-tree-<チーム>-<MMDD>]
やること: 組織の定義の論理名の段に次の行を追加し、連絡の基盤の名前の表と AI 組織の画面の組織の定義に登録する
agent <チームのアドレス>.<名前1> <sandbox>/w-<名前1>   # <owner>/<repo> の named agent
agent <チームのアドレス>.<名前2> <sandbox>/w-<名前2>   # <owner>/<repo> の named agent
AC1: 連絡の基盤のメンバーの一覧に、上の名前がチームの統括を親として出る
AC2: AI 組織の画面に、上の名前がチームの担当として出る
```

## 6. 確認

| 確認 | 方法 |
|---|---|
| DSL の検査 | `agent-contracts validate -c agent-contracts.config.yaml` が成功する |
| 成果物の宣言の検査 | `artifact-contracts validate --config agents/artifact-contracts.yaml` が成功する |
| 生成物の検査 | チームのワークスペースが DSL から生成物（エージェントの定義のファイルなど）を作る仕組みを持つ場合は、生成を実行し、生成物と DSL の間に差分が無いことを検査する。生成物の本文にドメイン知識の出典があることを確認する |
| 連絡のアドレス | 管理者の登録の後、連絡の基盤のメンバーの一覧に `<チームのアドレス>.<名前>` が出る |
| 画面 | 登録と取り込みの後、AI 組織の画面に、チームの担当として名前が出る |

## 7. 根拠（agent-contracts の Contract）

| 事項 | 根拠 |
|---|---|
| DSL の `agents`・`artifacts` の段 | `contracts/dsl.contract.yaml:13`・`:15` |
| agent の必須の欄（`role_name`・`purpose`）と各欄の型 | `contracts/agent.contract.yaml:7-25` |
| artifact の必須の欄（`type`）と `authority`・`path_patterns` | `contracts/artifact.contract.yaml:7`・`:20-21` |
| `sections` の項目（`title` が必須、`content`） | `contracts/common.yaml:11-19` |
| `rules` の項目の欄と `severity` の値 | `contracts/common.yaml:23-34`・`contracts/rule.contract.yaml:7` |
