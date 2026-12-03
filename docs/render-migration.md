# render の機能への置き換えの対象と、置き換えの前の生成物の基準

agent-contracts の既存の成果物の生成処理を、ssot-contracts の render の機能（Renderer Contract と Render Runtime、公開の口 `ssot-contracts/render`）に置き換える際の、置き換えの対象の一覧と、置き換えの前の出力を固定した基準を記載する。

- 基準点: main の `b4b5286`（Merge pull request #195 from foo-log-inc/worktree-sec-cs-1202）
- 基準の置き場所: `test/fixtures/render-baseline/`
- 基準を生成するスクリプト: `scripts/render-baseline.ts`

## 1. 出力の経路の一覧

出力の経路は、入口の関数ごとに分けて記載する。「書き出し箇所」は、`git grep -n -E "writeFile(Sync)?\(" -- src ':!src/generated'` の出力のうち、その経路に対応する箇所である。

| 経路 | 入口の関数（ファイル:行） | 呼び出し元のコマンド | 出力のファイル | テンプレート | 入力 | 書き出し箇所 |
|---|---|---|---|---|---|---|
| T-1 | `renderFromConfig`（`src/renderer/renderer.ts:429`）、書き出しは `emitRenderedOutput`（`src/renderer/renderer.ts:412`） | `generate templates`（`src/cli/handlers.ts:853`）。非推奨の `render`（`src/cli/handlers.ts:304`）も同じ経路を呼ぶ | 設定の `renders[].output` のパターン。`{<context>.id}`・`{<context>.<field>}` を `expandOutputPath`（`src/renderer/renderer.ts:310`）で展開する。`skip_empty` が真で出力が空白のみの場合は、書かずにファイルを削除する（`removeIfExists`、`src/renderer/renderer.ts:400`） | 設定の `renders[].template` が指す Handlebars のファイル（`noEscape: false`、`src/renderer/renderer.ts:438`）。helper は `src/renderer/renderer.ts` の 27 件 | DSL（`resolve` → `substituteVars` → `validateSchema`）、設定の `renders`、`RenderOptions`（`loadedBindings`・`activeGuardrailPolicy`）。context は 12 種（`src/schema/context-type.ts:3` の `CONTEXT_TYPES`） | `src/renderer/renderer.ts:424` |
| T-2 | `checkDriftFromConfig`（`src/renderer/renderer.ts:499`） | `generate templates --check`（`src/cli/handlers.ts:844`）、`check`（`src/cli/handlers.ts:382`、`src/cli/handlers.ts:470`） | 書き込まない。T-1 と同じ描画を行い、既存のファイルとの相違を報告する | T-1 と同じ | T-1 と同じ | なし（読み取りのみ） |
| G-1 | `generateGuardrails`（`src/guardrail-generator/generator.ts:389`）の `builtin:` の分岐、内容は `generateBuiltinContent`（`src/guardrail-generator/generator.ts:358`） | `generate guardrails`（`src/cli/handlers.ts:885`） | binding の `outputs.<id>.target`（`{paths の変数}` を `resolveBindingTargetPath` で展開） | テンプレートのファイルは無い。組み込みの 5 種（`event-mapping`・`task-patterns`・`artifact-lookup`・`recorder`・`git-hook`）をコードで生成する | binding の `event_mapping`・`reporting`、DSL の `tasks`・`artifacts`・`agents` | `src/guardrail-generator/generator.ts:536` |
| G-2 | `generateGuardrails` の `source` の分岐 | `generate guardrails` | binding の `outputs.<id>.target` | なし。`source` のファイルをそのままコピーする（`copyFile`、`src/guardrail-generator/generator.ts:494`）。`executable` が真の場合は 0755 にする | binding の `outputs.<id>.source` | なし（`copyFile` のため `writeFile` の検索の対象外。次の章の `copyFile` の検索で確認する） |
| G-3 | `generateGuardrails` の `group_by` の分岐 | `generate guardrails` | `target` の下に、`group_by` の値ごとのファイル | binding の `outputs.<id>.template` のファイル、または `inline_template`（`noEscape: true`）。helper は `json`・`expand` の 2 件（`src/guardrail-generator/generator.ts:28`、`src/guardrail-generator/generator.ts:33`）。`mode: patch` の場合は `applyPatch`（`src/guardrail-generator/generator.ts:167`）で既存のファイルに統合する | 解決済みの検査（`resolveChecks`）を `group_by` の項目でグループ化した物、DSL、binding | `src/guardrail-generator/generator.ts:605` |
| G-4 | `generateGuardrails` の `outputs` の通常の分岐 | `generate guardrails` | binding の `outputs.<id>.target` | G-3 と同じ（`template` または `inline_template`、`mode: patch` の統合を含む） | 解決済みの検査、DSL、binding | `src/guardrail-generator/generator.ts:627` |
| G-5 | `generateGuardrails` の `renders`（context が `system`・`navigation_index`） | `generate guardrails` | binding の `renders[].output`（`{paths の変数}` を `resolveBindingRenderOutputPath`、`src/guardrail-generator/generator.ts:736` で展開） | `renders[].template` のファイル、または `inline_template`（`noEscape: true`） | `buildSystemContext`・`buildNavigationIndex` の context に `vars`・`paths`・`binding`・`resolved_checks` を加えた物 | `src/guardrail-generator/generator.ts:687` |
| G-6 | `generateGuardrails` の `renders`（context が実体ごとの種別） | `generate guardrails` | G-5 と同じ（`{<context>.id}` の展開を含む） | G-5 と同じ | `buildEntityContext` の context に G-5 と同じ値を加えた物 | `src/guardrail-generator/generator.ts:718` |
| I-1 | `runGenerateInterfaceCli`（`src/cli/commands/generate-interface.ts:14`）、内容は `generateInterface`（`src/interface-generator/generator.ts:86`） | `generate interface`（`src/cli/handlers.ts:867`） | `--output`、チームの設定の `interface_output`、または `team-interface.yaml`（実行時のカレントディレクトリからの相対）。`--dry-run` の場合は標準出力 | なし。`yaml` の `stringify`（`sortMapEntries: true`）または `JSON.stringify` で直接生成する | DSL の `team_interface`・`system`・`handoff_types`・`artifacts` | `src/cli/commands/generate-interface.ts:28` |
| U-1 | `handleAudit`（`src/cli/handlers.ts:691`）→ `runAuditForDsl`（`src/cli/handlers.ts:638`）→ `runAudit`（`src/auditor/auditor.ts:40`）・`runAllAudits`（`src/auditor/auditor.ts:109`）→ `formatAuditResult`（`src/auditor/formatter.ts:100`） | `audit <type> --output`（単一チームの設定） | `--output` のパス | なし。`--show-prompt` の場合は監査のプロンプトの本文、それ以外は model の呼び出しの結果を整形した文字列 | DSL、設定の `audit` | `src/cli/handlers.ts:745` |
| U-2 | U-1 と同じ。複数チームの設定では全チームの出力を連結する | `audit <type> --output`（複数チームの設定） | `--output` のパス | U-1 と同じ | U-1 と同じ（チームごと） | `src/cli/handlers.ts:731` |

書き込まない出力の経路として、`navigation-index`（`src/cli/handlers.ts:1007`）は標準出力のみに出力する。`scripts/generate-json-schema.ts` は `schemas/dsl.schema.json` を書き出すビルド用のスクリプトであり、`src` の外のため本書の対象外とする。

## 2. 書き出し箇所と一覧の対応の照合

`git grep -n -E "writeFile(Sync)?\(" -- src ':!src/generated'` の出力（`b4b5286`）は次の 10 件である。

```
src/cli/commands/generate-interface.ts:28:  writeFileSync(result.outputPath, result.content, "utf8");
src/cli/handlers.ts:731:      if (opts.output) writeFileSync(opts.output, allOutput.join(""), "utf8");
src/cli/handlers.ts:745:    if (opts.output) writeFileSync(opts.output, result.output, "utf8");
src/guardrail-generator/generator.ts:536:            await writeFile(targetPath, builtinContent, "utf8");
src/guardrail-generator/generator.ts:605:            await writeFile(groupTarget, output, "utf8");
src/guardrail-generator/generator.ts:627:            await writeFile(targetPath, output, "utf8");
src/guardrail-generator/generator.ts:687:          await writeFile(outputPath, rendered, "utf8");
src/guardrail-generator/generator.ts:718:            await writeFile(outputPath, rendered, "utf8");
src/renderer/renderer.ts:424:    await writeFile(outputPath, output, "utf8");
```

`git grep` の件数は、次のコマンドで確認する（出力は 9）。

```bash
git grep -n -E "writeFile(Sync)?\(" -- src ':!src/generated' | wc -l
```

各箇所が、1 章の表の「書き出し箇所」の列に 1 回現れることを、次のコマンドで照合する。

```bash
git grep -n -E "writeFile(Sync)?\(" -- src ':!src/generated' | cut -d: -f1,2 | while read -r site; do
  echo "$site $(grep -c "| \`$site\` |$" docs/render-migration.md)"
done
```

`writeFile` 以外の書き出し（`copyFile`・`appendFile`・`createWriteStream`・`outputFile`）は、次のコマンドで確認する。

```bash
git grep -n -E "copyFile|appendFile|createWriteStream|outputFile\b" -- src ':!src/generated' | grep -v "^src/guardrail-generator/generator.ts:1:"
```

出力は `src/guardrail-generator/generator.ts:494`（G-2）の 1 件のみである。

## 3. 基準

### 3.1 生成の手順

`scripts/render-baseline.ts` は、次の手順で基準を生成する。

1. 実行ごとに、`sample/` と `test/fixtures/` を作業用のディレクトリ（`--work` の下の実行ごとの新しいディレクトリ）にコピーし、コピーしたファイルの更新時刻を固定する
2. 作業用のディレクトリの中で、CLI のハンドラ（`src/cli/handlers.ts`）を子プロセスで実行する。時計は `2026-01-01T00:00:00.000Z` に固定する
3. 実行で書かれたファイル（更新時刻が固定値より新しい物）を `--out` の下の `runs/<実行の ID>/` にコピーし、削除されたファイルを記録する
4. `manifest.json` に、実行ごとの引数・終了コード・書かれたファイル（パス・バイト数・SHA-256・パーミッション）・削除されたファイル・実行ごとに変わる値の検出結果を記載する

子プロセスは `src/cli/cli.ts` と同じ文（`createProgram` と `handlers` の呼び出し）を実行する。`src/cli/cli.ts` は `../package.json` を実行ファイルからの相対で読むため、ソースのままでは実行できないためである。

実行のコマンドは次のとおりである（`--out` と `--work` には空のディレクトリを渡す）。

```bash
npx tsx scripts/render-baseline.ts --out <空のディレクトリ> --work <空のディレクトリ>
```

### 3.2 実行（経路 × 入力）と基準のファイル

基準は 15 件の実行から成り、`manifest.json` の `runs` の件数と、`test/fixtures/render-baseline/runs/` の直下のディレクトリの数と、次の表の行の数が一致する。基準のファイルは 25 件である。

入力は次の 7 種である。

| 入力 | 内容 |
|---|---|
| IN-1 | `sample/agent-contracts.config.yaml`（DSL は `sample/agent-contracts.yaml`、binding は `sample/agent-contracts/bindings/` の 3 件、テンプレートは `sample/templates/`） |
| IN-2 | `sample/multi-team/config.yaml`（DSL は `backend-team.yaml`・`qa-consumer.yaml`） |
| IN-3 | `test/fixtures/minimal/agent-contracts.config.yaml` |
| IN-4 | `test/fixtures/with-bindings/agent-contracts.config.yaml` |
| IN-5 | 合成した設定。DSL は `sample/agent-contracts.yaml`、テンプレートは `test/fixtures/templates/tool-script.sh.hbs`、context は `tool` |
| IN-6 | 合成した設定。DSL は `test/fixtures/minimal/agent-contracts.yaml`、テンプレートは `test/fixtures/templates/navigation-index.hbs`、context は `navigation_index` |
| IN-7 | 合成した設定。DSL・binding・active_guardrail_policy は IN-1 と同じ、テンプレートは `sample/templates/guardrail-matrix.md.hbs`、context は `system` |

合成した設定は、設定を持たないテンプレートを実行するためにスクリプトの中で生成する（既存の試験 `test/cli/cli.test.ts` が設定を合成する方法と同じである）。

| No | 実行の ID | 経路 | 入力 | コマンドの引数 | 基準のファイル |
|---|---|---|---|---|---|
| R-01 | `templates-sample` | T-1 | IN-1 | `generate templates -c agent-contracts.config.yaml` | 4 |
| R-02 | `templates-minimal` | T-1 | IN-3 | `generate templates -c agent-contracts.config.yaml` | 2 |
| R-03 | `templates-with-bindings` | T-1 | IN-4 | `generate templates -c agent-contracts.config.yaml` | 1 |
| R-04 | `templates-sample-tool-script` | T-1 | IN-5 | `generate templates -c synthetic.config.yaml` | 2 |
| R-05 | `templates-minimal-navigation-index` | T-1 | IN-6 | `generate templates -c synthetic.config.yaml` | 1 |
| R-06 | `templates-sample-guardrail-matrix` | T-1 | IN-7 | `generate templates -c synthetic.config.yaml` | 1 |
| R-07 | `guardrails-sample` | G-2、G-3、G-4 | IN-1 | `generate guardrails -c agent-contracts.config.yaml` | 6 |
| R-08 | `interface-multi-team-yaml` | I-1 | IN-2 | `generate interface -c config.yaml --team backend` | 1 |
| R-09 | `interface-multi-team-json` | I-1 | IN-2 | `generate interface -c config.yaml --team backend --format json` | 1 |
| R-10 | `audit-sample-render` | U-1 | IN-1 | `audit render --show-prompt -c agent-contracts.config.yaml -o ./audit-render.txt` | 1 |
| R-11 | `audit-sample-dsl` | U-1 | IN-1 | `audit dsl --show-prompt -c agent-contracts.config.yaml -o ./audit-dsl.txt` | 1 |
| R-12 | `audit-sample-prompt` | U-1 | IN-1 | `audit prompt --show-prompt -c agent-contracts.config.yaml -o ./audit-prompt.txt` | 1 |
| R-13 | `audit-sample-extensions` | U-1 | IN-1 | `audit extensions --show-prompt -c agent-contracts.config.yaml -o ./audit-extensions.txt` | 1 |
| R-14 | `audit-sample-all` | U-1 | IN-1 | `audit all --show-prompt -c agent-contracts.config.yaml -o ./audit-all.txt` | 1 |
| R-15 | `audit-multi-team-all` | U-2 | IN-2 | `audit all --show-prompt -c config.yaml -o ./audit-all.txt` | 1 |

R-07 の 6 件の内訳は、G-4 の通常の出力（`.cursor/hooks/guardrail-hook.sh`・`.observ/config/guardrail-events.yaml`）、G-4 の `mode: patch` の統合（`.cursor/guardrails/policy.json`。`cursor.yaml` と `observability.yaml` の 2 つの binding が同じファイルに統合する）、G-3 の `group_by`（`scripts/git-hooks/pre-commit`・`scripts/git-hooks/pre-push`）、G-2 の `source` のコピー（`.observ/config/enrich.lua`）である。

監査（R-10〜R-15）は、`--show-prompt` を付けて model を呼ばずにプロンプトを出力する形のみを基準にする。`--show-prompt` を付けない場合は model の呼び出しの結果が出力されるため、基準にしない。

### 3.3 件数の照合

次のコマンドで、実行の数とファイルの数を照合する。

```bash
jq '.runs | length' test/fixtures/render-baseline/manifest.json                         # 15
find test/fixtures/render-baseline/runs -mindepth 1 -maxdepth 1 -type d | wc -l        # 15
grep -c '^| R-[0-9]' docs/render-migration.md                                           # 15
jq '[.runs[].files | length] | add' test/fixtures/render-baseline/manifest.json          # 25
find test/fixtures/render-baseline/runs -type f | wc -l                                 # 25
grep '^| R-[0-9]' docs/render-migration.md | awk -F'|' '{s+=$7} END{print s}'                # 25
```

### 3.4 実行の決定性

同じコミットで、出力先と作業用のディレクトリを変えて 2 回実行した結果の差分は、次のとおり無かった。

```bash
diff -r <1 回目の出力先> <2 回目の出力先> && echo "差分なし"    # 出力: 差分なし
```

負の対照として、時計の固定を外して（環境変数 `AGC_BASELINE_REAL_CLOCK=1`）2 回実行すると、`interface-multi-team-yaml` と `interface-multi-team-json` の `backend-team-interface.yaml` の 2 件に差分が出た（`generated_at: 2026-12-03T04:38:31.710Z` と `generated_at: 2026-12-03T04:38:36.247Z`）。他の 23 件は時計を固定しない場合も差分が無かった。

## 4. 実行ごとに変わる値

基準の比較で扱う方法は、置き換えの段階で決める。ここでは、値の所在のみを列挙する。

| 経路 | 値 | 所在 | 基準での扱い |
|---|---|---|---|
| I-1 | 現在時刻の ISO 8601 の文字列（`generated_at`） | `src/interface-generator/generator.ts:91`（`new Date().toISOString()`）。出力の `generated_at` の項目（R-08、R-09 の各 1 件） | スクリプトが時計を `2026-01-01T00:00:00.000Z` に固定する |
| T-1、G-5 | 現在時刻の ISO 8601 の文字列（`generated_at`） | `src/navigation-index/builder.ts:392`。context が `navigation_index` の場合の context の値。基準の入力（IN-6）のテンプレートは出力しない | 出力に現れないため、基準のファイルには含まれない |
| I-1、T-1、G-1〜G-6 | 絶対パス | 標準出力の「Wrote <絶対パス>」（`src/cli/commands/generate-interface.ts:31`）と、描画したファイルの一覧（`src/cli/handlers.ts:860`、`src/cli/handlers.ts:912`）。ファイルの内容には含まれない | 標準出力は基準に含めない。基準のファイルに作業用のディレクトリの絶対パスが含まれないことを、`manifest.json` の `volatileValues`（種別 `work-path`）の検出が 0 件であることで確認した |
| T-1、G-1〜G-6 | 乱数・UUID | `src` に `Math.random`・`randomUUID`・`randomBytes` の使用は無い（`git grep` の出力が 0 件）。基準のファイルに UUID は含まれない（`volatileValues` の種別 `uuid` が 0 件） | 該当なし |
| 全経路 | ファイルのパーミッション | `executable` が真の出力は 0755（`.cursor/hooks/guardrail-hook.sh`・`.observ/config/enrich.lua`・`scripts/git-hooks/pre-commit`・`scripts/git-hooks/pre-push`）。`manifest.json` の `mode` に記録した | 基準の比較の対象に含めるかは、置き換えの段階で決める |
| G-3、G-4 | 既存のファイルの内容（`mode: patch`） | `applyPatch`（`src/guardrail-generator/generator.ts:167`）が、書き込み先に既に有るファイルを読んで統合する。基準の入力には、コミット済みの `sample/.cursor/guardrails/policy.json` が含まれる | 入力の一部として固定される（実行のたびに作業用のディレクトリを新しくコピーする） |

## 5. 基準が被覆しない経路と入力

`sample/` と `test/fixtures/` の入力から生成できる範囲を基準とした。次の経路・条件は、これらの入力に含まれないため、基準に出力が無い。

| 区分 | 内容 | 被覆していない理由 |
|---|---|---|
| 経路 | G-1（`builtin:` の組み込み 5 種）、G-5（`renders` の `system`・`navigation_index`）、G-6（`renders` の実体ごとの種別） | `sample/` と `test/fixtures/` の binding が、これらを宣言していない |
| 経路 | T-2（`--check`）、`--dry-run`、`skip_empty` による削除 | 出力のファイルを生成しない経路のため。基準の対象は生成されたファイルのみとした |
| 条件 | `mode: patch` の `array_append`・`section_append`・`text`・`bash` の形式 | `sample/` の binding が、`deep_merge` の `json` のみを宣言している |
| context | T-1 の context 12 種のうち、`agent`・`tool`・`system`・`navigation_index` の 4 種のみ | 設定が使うテンプレートの context が、この 4 種のみ |
| 入力 | `test/fixtures/full/agent-contracts.yaml` | 未インストールの `@agent-contracts/base-team` を継承するため、解決できない |
| 入力 | `test/fixtures/invalid/`、`test/fixtures/circular-extends/` ほか、設定を持たない DSL | 生成の経路の入力にならない（検証・解決の試験の入力） |
| 入力 | 監査（U-1、U-2）の `--show-prompt` を付けない実行 | model の呼び出しの結果は、実行ごとに変わるため |

被覆しない経路の出力は、既存の試験（`test/guardrail-generator/`・`test/renderer/`・`test/interface-generator/`）が、試験の中で合成した入力で確認している。基準に追加するかどうかは、置き換えの段階で決める。

## 6. 所見

- `sample/.cursor/guardrails/policy.json`（コミット済み）は、`b4b5286` の生成の結果（基準の `guardrails-sample/sample/.cursor/guardrails/policy.json`）と一致しない。コミット済みのファイルは配列、生成の結果は `checks` を持つオブジェクトである。
- `interface-multi-team-json`（`--format json`）は、`interface_output` に設定された `backend-team-interface.yaml` に JSON の内容を書き込む（拡張子と内容の形式が一致しない）。
- `src/cli/handlers.ts:486` の `check` は、インターフェースの比較で `generated_at` を除いて比較している（既存の比較の方法）。
