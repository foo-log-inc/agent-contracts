# render の機能への置き換えの対象と、置き換えの前の生成物の基準

agent-contracts の既存の成果物の生成処理を、ssot-contracts の render の機能（Renderer Contract と Render Runtime、公開の口 `ssot-contracts/render`）に置き換える際の、置き換えの対象の一覧と、置き換えの前の出力を固定した基準を記載する。

- 基準点: main の `b4b5286`（Merge pull request #195 from foo-log-inc/worktree-sec-cs-1202）
- 基準の置き場所: `test/fixtures/render-baseline/`
- 基準を生成するスクリプト: `scripts/render-baseline.ts`

## 1. 出力の経路の一覧

出力の経路は、入口の関数ごとに分けて記載する。表のファイル:行は、現在のコードの位置である。「書き出し箇所」は、`git grep -n -E "writeFile(Sync)?\(" -- src ':!src/generated'` の出力のうち、その経路に対応する箇所である。

| 経路 | 入口の関数（ファイル:行） | 呼び出し元のコマンド | 出力のファイル | テンプレート | 入力 | 書き出し箇所 |
|---|---|---|---|---|---|---|
| T-1 | `renderTargets`（`src/ssot/config.ts:347`）。設定の `renders` を `generateBindingsOf`（`src/ssot/config.ts:297`。変換の 1 か所）で ssot-contracts の `generate` の binding にし、`generateFiles`（`src/ssot/index.ts:396`）が `generate` を実行する。作ったファイルの一覧は `madeFiles`（`src/ssot/config.ts:358`） | `generate templates`（`src/cli/handlers.ts:376`）。非推奨の `render`（`src/cli/handlers.ts:150`）も同じ経路を呼ぶ | 設定の `renders[].output` のパターン。`{<context>.<member>}` は `generate` の出力のパスの placeholder として文脈の値で埋める（値の無い要素はファイルを作らない。`onMissing: skip`）。`skip_empty` が真で出力が空白のみの場合は、書かずにファイルを削除する（`generate` の binding の `skipEmpty`） | Renderer Contract `renderers/template.yaml`（`foo.log.contracts.agent-contracts.template`）。テンプレートは、設定の `renders[].template` が指す Handlebars のファイルを `generate` の binding の資源 `template` として渡す。helper は ssot-contracts の標準の helper、`renderers/template.yaml` の `helpers` の宣言（Contract の operation）、`src/render-runtime/helpers.ts` の 2 件 | DSL（`resolveDsl` → `validateSchema`）、設定の `renders`、binding を持つ設定（`ConfigurationRun`）。文脈は種類の Contract の operation `promptContext`（binding を持つ設定の `system` は foo.log.contracts.agent.team の `systemContext`、`navigation_index` は foo.log.contracts.agent.navigation-index の Instance）。context は 12 種（`src/context-types.ts:9` の `CONTEXT_TYPES`） | なし（ssot-contracts の `generate` が書く。`writeFile` の検索の対象外） |
| T-2 | `renderTargets` の `check`（`src/ssot/config.ts:347`）と `driftFiles`（`src/ssot/config.ts:363`） | `generate templates --check`（`src/cli/handlers.ts:367`）、`check`（`src/cli/handlers.ts:189`） | 書き込まない。T-1 と同じ描画を `generate` の `check` で行い、既存のファイルとの相違（`drift`）を報告する | T-1 と同じ | T-1 と同じ | なし（読み取りのみ） |
| G-1 | `generateGuardrails`（`src/guardrail-generator/generator.ts:310`）の `builtin:` の分岐、内容は `generateBuiltinContent`（`src/guardrail-generator/generator.ts:294`）が表 `BUILTINS`（`src/guardrail-generator/generator.ts:278`）で選ぶ | `generate guardrails`（`src/cli/handlers.ts:401`） | binding の `outputs.<id>.target`（`{paths の変数}` を `resolveBindingTargetPath` で展開） | 組み込みの 5 種。`event-mapping`・`task-patterns`・`artifact-lookup` は Renderer Contract `renderers/json-document.yaml`（Engine `json`、テンプレートなし）。`recorder` は `renderers/builtin-recorder.yaml` と `templates/builtin-recorder.sh.hbs`。`git-hook` は `renderers/builtin-git-hook.yaml` と `templates/builtin-git-hook.sh.hbs` | binding の `event_mapping`・`reporting`、DSL の `tasks`・`artifacts`・`agents` | `src/guardrail-generator/generator.ts:460` |
| G-2 | `generateGuardrails` の `source` の分岐 | `generate guardrails` | binding の `outputs.<id>.target` | なし。`source` のファイルをそのままコピーする（`copyFile`、`src/guardrail-generator/generator.ts:418`）。生成ではなくコピーのため、Renderer を介さない。`executable` が真の場合は 0755 にする | binding の `outputs.<id>.source` | なし（`copyFile` のため `writeFile` の検索の対象外。次の章の `copyFile` の検索で確認する） |
| G-3 | `generateGuardrails` の `group_by` の分岐（`src/guardrail-generator/generator.ts:493`） | `generate guardrails` | `target` の下に、`group_by` の値ごとのファイル | `renderers/template.yaml`。テンプレートは、binding の `outputs.<id>.template` のファイル、または `inline_template` を `templateRenderer`（`src/render-runtime/index.ts:61`）で描画する。helper は T-1 と同じ（ssot-contracts の標準の helper の `json`・`expand` を含む）。`mode: patch` の場合は `applyPatch`（`src/guardrail-generator/generator.ts:159`）で既存のファイルに統合し、JSON・YAML の直列化は `renderers/json-document.yaml`・`renderers/yaml-document.yaml` | 解決済みの検査（`resolveChecks`）を `group_by` の項目でグループ化した物、DSL、binding | `src/guardrail-generator/generator.ts:528` |
| G-4 | `generateGuardrails` の `outputs` の通常の分岐（`src/guardrail-generator/generator.ts:536`） | `generate guardrails` | binding の `outputs.<id>.target` | G-3 と同じ（`template` または `inline_template`、`mode: patch` の統合を含む） | 解決済みの検査、DSL、binding | `src/guardrail-generator/generator.ts:549` |
| G-5 | `generateGuardrails` の `renders`（context が `system`・`navigation_index`。`src/guardrail-generator/generator.ts:559`）。binding ごとに、全ての `renders` を 1 回の `renderTargets`（T-1 と同じ。`src/guardrail-generator/generator.ts:601`）で描画する | `generate guardrails` | binding の `renders[].output`（`{paths の変数}` を `resolveBindingRenderOutputPath`、`src/guardrail-generator/generator.ts:612` で展開し、`{<context>.<member>}` は T-1 と同じ）。`skip_empty` は T-1 と同じ。`executable` が真の対象は `generate` の binding の `mode: "0755"`（`generateBindingsOf`、`src/ssot/config.ts:297`） | `renderers/template.yaml`。テンプレートは `renders[].template` のファイル、または `inline_template` | 文脈は foo.log.contracts.agent.system の operation `promptContext`（binding のファイルは設定を名指さないため、DSL だけの文脈）と、`buildNavigationIndex`（`src/navigation-index/builder.ts:272`）が作る foo.log.contracts.agent.navigation-index の Instance。`generate` の binding の `values` で `vars`・`paths`・`binding`・`resolved_checks` を加える | なし（T-1 と同じ） |
| G-6 | `generateGuardrails` の `renders`（context が実体ごとの種別。`src/guardrail-generator/generator.ts:559`）。G-5 と同じ 1 回の `renderTargets` で描画する | `generate guardrails` | G-5 と同じ（`{<context>.id}` の展開を含む） | G-5 と同じ | 種類の Contract の operation `promptContext` の出力に、G-5 と同じ値を加えた物 | なし（T-1 と同じ） |
| I-1 | `runGenerateInterfaceCli`（`src/cli/commands/generate-interface.ts:14`）、内容は `generateInterface`（`src/interface-generator/generator.ts:109`） | `generate interface`（`src/cli/handlers.ts:387`） | チームの設定の `interface_output`、`--output`（実行時のカレントディレクトリからの相対）、または構成ファイルのフォルダの `team-interface.<format>`（`defaultInterfaceOutput`、`src/interface-generator/generator.ts:105`。yaml は `team-interface.yaml`、json は `team-interface.json`）。`--dry-run` の場合は標準出力 | yaml は `renderers/team-interface-yaml.yaml`（Engine `yaml`）、json は `renderers/json-document.yaml`（Engine `json`）。テンプレートなし | DSL の `team_interface`・`system`・`handoff_types`・`artifacts` | `src/cli/commands/generate-interface.ts:28` |
| U-1 | `handleAudit`（`src/cli/handlers.ts:295`）→ `runAuditForDsl`（`src/cli/handlers.ts:266`）→ `runAudit`（`src/auditor/auditor.ts:40`）・`runAllAudits`（`src/auditor/auditor.ts:109`）→ `formatAuditResult`（`src/auditor/formatter.ts:21`） | `audit <type> --output`（単一チームの設定） | `--output` のパス | model の呼び出しの結果の整形は、text が `renderers/audit-report-text.yaml` と `templates/audit-report.text.hbs`、markdown が `renderers/audit-report-markdown.yaml` と `templates/audit-report.md.hbs`、json が `renderers/audit-report-json.yaml`（Engine `json`）。`--show-prompt` の出力（プロンプトの本文）は 8 章のとおり整形の対象外 | DSL、設定の `audit` | `src/cli/handlers.ts:313` |
| U-2 | U-1 と同じ。複数チームの設定では全チームの出力を連結する（`formatAuditResults`、`src/auditor/formatter.ts:32`） | `audit <type> --output`（複数チームの設定） | `--output` のパス | U-1 と同じ | U-1 と同じ（チームごと） | U-1 と同じ（`src/cli/handlers.ts:313`） |

書き込まない出力の経路として、`navigation-index`（`src/cli/handlers.ts:463`）は標準出力のみに出力する。`schemas/dsl.schema.json` は、Contract から `ssot-contracts schema`（`npm run schema:generate`）で生成する（本書の作成時は `src` の外のため対象外であった）。

## 2. 書き出し箇所と一覧の対応の照合

`git grep -n -E "writeFile(Sync)?\(" -- src ':!src/generated'` の出力（現在のコード）は次の 5 件である。T-1・T-2・G-5・G-6 のファイルは ssot-contracts の `generate` が書くため、この検索の対象外である。

```
src/cli/commands/generate-interface.ts:28:  writeFileSync(result.outputPath, result.content, "utf8");
src/cli/handlers.ts:313:    if (opts.output) writeFileSync(opts.output, outputs.join(""), "utf8");
src/guardrail-generator/generator.ts:460:            await writeFile(targetPath, builtinContent, "utf8");
src/guardrail-generator/generator.ts:528:            await writeFile(groupTarget, output, "utf8");
src/guardrail-generator/generator.ts:549:            await writeFile(targetPath, output, "utf8");
```

`git grep` の件数は、次のコマンドで確認する（出力は 5）。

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

出力は `src/guardrail-generator/generator.ts:418`（G-2）の 1 件のみである。


## 3. 基準

### 3.1 生成の手順

`scripts/render-baseline.ts` は、次の手順で基準を生成する。

1. 実行ごとに、`sample/` と `test/fixtures/`（`test/fixtures/render-baseline/inputs/` の合成した入力を含み、基準そのもの〔`runs/` と `manifest.json`〕は含まない）を作業用のディレクトリ（`--work` の下の実行ごとの新しいディレクトリ）にコピーし、コピーしたファイルの更新時刻を固定する
2. 作業用のディレクトリの中で、実行ごとに定めた CLI のコマンド（複数の場合は順に）を、CLI のハンドラ（`src/cli/handlers.ts`）の子プロセスで実行する。時計は `2026-01-01T00:00:00.000Z` に固定する
3. 実行で書かれたファイル（更新時刻が固定値より新しい物）を `--out` の下の `runs/<実行の ID>/` にコピーし、削除されたファイルを記録する。標準出力を出力の対象とする実行（`--dry-run` の interface）は、最後のコマンドの標準出力を `__stdout.txt` に保存する
4. `manifest.json` に、実行ごとのコマンド・終了コード・書かれたファイル（パス・バイト数・SHA-256・パーミッション）・削除されたファイル・実行ごとに変わる値の検出結果を記載する

子プロセスは `src/cli/cli.ts` と同じ文（`createProgram` と `handlers` の呼び出し）を実行する。`src/cli/cli.ts` は `../package.json` を実行ファイルからの相対で読むため、ソースのままでは実行できないためである。

実行のコマンドは次のとおりである（`--out` と `--work` には空のディレクトリを渡す）。

```bash
npx tsx scripts/render-baseline.ts --out <空のディレクトリ> --work <空のディレクトリ>
```

### 3.2 実行（経路 × 入力）と基準のファイル

基準は 34 件の実行から成り、`manifest.json` の `runs` の件数と、次の表の行の数が一致する。`test/fixtures/render-baseline/runs/` の直下のディレクトリは、書かれたファイルが 0 件の 3 件の実行（R-23〜R-25）を除く 31 件である。基準のファイルは 105 件である。

入力は次の 16 種である。IN-1〜IN-7 と IN-15・IN-16 は `sample/` と `test/fixtures/` の入力（IN-5〜IN-7 は設定を合成した物）、IN-8〜IN-14 は `test/fixtures/render-baseline/inputs/` に合成した入力である。

| 入力 | 内容 |
|---|---|
| IN-1 | `sample/agent-contracts.config.yaml`（DSL は `sample/agent-contracts.yaml`、binding は `sample/agent-contracts/bindings/` の 3 件、テンプレートは `sample/templates/`） |
| IN-2 | `sample/multi-team/config.yaml`（DSL は `backend-team.yaml`・`qa-consumer.yaml`） |
| IN-3 | `test/fixtures/minimal/agent-contracts.config.yaml` |
| IN-4 | `test/fixtures/with-bindings/agent-contracts.config.yaml` |
| IN-5 | 合成した設定。DSL は `sample/agent-contracts.yaml`、テンプレートは `test/fixtures/templates/tool-script.sh.hbs`、context は `tool` |
| IN-6 | 合成した設定。DSL は `test/fixtures/minimal/agent-contracts.yaml`、テンプレートは `test/fixtures/templates/navigation-index.hbs`、context は `navigation_index` |
| IN-7 | 合成した設定。DSL・binding・active_guardrail_policy は IN-1 と同じ、テンプレートは `sample/templates/guardrail-matrix.md.hbs`、context は `system` |
| IN-8 | `test/fixtures/render-baseline/inputs/contexts/`。context 8 種の全体を JSON で出力するテンプレート（`templates/context-dump.hbs`）と、2 つの設定（`config-full.yaml`、`config-sample.yaml`）。`config-full.yaml` の DSL は、スクリプトが `test/fixtures/full/agent-contracts.yaml` から `extends` の行を除いて生成する `dsl-full.yaml`（`extends` が指す `@agent-contracts/base-team` は未インストールのため）。`config-sample.yaml` の DSL は `sample/agent-contracts.yaml` |
| IN-9 | `test/fixtures/render-baseline/inputs/guardrails-builtin/`。`builtin:` の組み込み 5 種を宣言する binding。DSL は `sample/` を `extends` し、`artifacts.spec-doc` に `path_patterns`・`exclude_patterns` を加えた物 |
| IN-10 | `test/fixtures/render-baseline/inputs/guardrails-renders/`。`renders` を宣言する binding（`system`・`navigation_index`・`agent`・`task`。テンプレートのファイルと `inline_template`）。DSL は `sample/agent-contracts.yaml` |
| IN-11 | `test/fixtures/render-baseline/inputs/guardrails-patch/`。`mode: patch` の各方式を宣言する binding と、書き込み先に既に有るファイル（`out/`）。DSL は `sample/agent-contracts.yaml` |
| IN-12 | `test/fixtures/render-baseline/inputs/skip-empty/`。`skip_empty` を宣言する設定と binding、削除される既存のファイル（`out/`）。DSL は `sample/agent-contracts.yaml` |
| IN-13 | `test/fixtures/render-baseline/inputs/special-chars/`。値に HTML の特殊文字（`&`・`<`・`>`・`"`・`'`・`` ` ``・`=`）を含む DSL と、`{{ }}` と `{{{ }}}` で値を出力するテンプレート 2 件、設定。DSL は `sample/` と独立した最小の定義 |
| IN-14 | `scripts/render-baseline.ts` の `formatAuditFixtures` が持つ、固定した監査の結果 5 種（全項目あり・集計のみ・error・data なし・escalation）。`--show-prompt` を付けない監査の出力は model の呼び出しの結果に依存するため、整形の関数だけを固定した入力で基準にする |
| IN-15 | `sample/multi-team/rules-config.yaml`（チーム全体の規則。DSL は共通の基 `rules-base.yaml` を `extends` で継ぐ `ops-team.yaml`・`sec-team.yaml`、テンプレートは `templates/CLAUDE.md.hbs`、renders の出力は `./out/{system.id}/CLAUDE.md`）。描画の実行（R-31）は、出力のファイル名だけを `claude-md.md` に置き換えた設定をスクリプトが合成して使う（リポの中の `CLAUDE.md` の名前のファイルは Claude Code が指示として読み込み、試験を実行するコンテナはその名前のファイルをリポの中に作らせないため） |
| IN-16 | `sample/multi-team/team-renders-config.yaml`（チームごとの renders。`_defaults` の render〔`templates/CLAUDE.md.hbs`、出力 `./out/team-renders/{system.id}/rules.md`〕と、ops の render〔context `navigation_index`、`templates/navigation-index.md.hbs`〕、sec の render〔`templates/rule-index.md.hbs`〕。DSL は IN-15 の `ops-team.yaml`・`sec-team.yaml`） |

合成した設定（IN-5〜IN-7）は、設定を持たないテンプレートを実行するためにスクリプトの中で生成する（既存の試験 `test/cli/cli.test.ts` が設定を合成する方法と同じである）。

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
| R-16 | `contexts-full` | T-1 | IN-8 | `generate templates -c config-full.yaml` | 16 |
| R-17 | `contexts-sample` | T-1 | IN-8 | `generate templates -c config-sample.yaml` | 6 |
| R-18 | `guardrails-builtin` | G-1 | IN-9 | `generate guardrails -c config.yaml` | 5 |
| R-19 | `guardrails-renders` | G-5、G-6 | IN-10 | `generate guardrails -c config.yaml` | 8 |
| R-20 | `guardrails-patch` | G-4（`mode: patch`） | IN-11 | `generate guardrails -c config.yaml` | 8 |
| R-21 | `skip-empty` | T-1、G-3、G-4、G-5、G-6 | IN-12 | `generate -c config.yaml` | 2 |
| R-22 | `check-no-drift` | T-1、T-2 | IN-1 | `generate templates -c agent-contracts.config.yaml`、続けて `generate templates -c agent-contracts.config.yaml --check` | 4 |
| R-23 | `check-drift` | T-2 | IN-1 | `generate templates -c agent-contracts.config.yaml --check` | 0 |
| R-24 | `dry-run-templates` | T-1 | IN-1 | `generate templates -c agent-contracts.config.yaml --dry-run` | 0 |
| R-25 | `dry-run-guardrails` | G-2、G-3、G-4 | IN-1 | `generate guardrails -c agent-contracts.config.yaml --dry-run` | 0 |
| R-26 | `dry-run-interface` | I-1 | IN-2 | `generate interface -c config.yaml --team backend --dry-run --quiet`（標準出力を `__stdout.txt` に保存） | 1 |
| R-27 | `interface-default-output-yaml` | I-1 | 合成した設定（`sample/multi-team/backend-team.yaml` を DSL とし、`interface_output` を持たない） | `generate interface -c synthetic.config.yaml` | 1 |
| R-28 | `interface-default-output-json` | I-1 | R-27 と同じ | `generate interface -c synthetic.config.yaml --format json` | 1 |
| R-29 | `templates-special-chars` | T-1 | IN-13 | `generate templates -c config.yaml` | 2 |
| R-30 | `audit-format` | U-1、U-2（`formatAuditResult`・`formatAuditResults`） | IN-14 | 擬似コマンド `@format-audit`（`scripts/render-baseline.ts` が、固定した 5 種の監査の結果を text・markdown・json に整形し、`out/audit-format/` に書く） | 18 |
| R-31 | `templates-rules` | T-1 | IN-15 | `generate templates -c synthetic.config.yaml`（チームごとに、共通の基とそのチームの規則の段落を order の順に title の後に並べた文書。helper `ruleDocuments`） | 2 |
| R-32 | `interface-rules-yaml` | I-1 | IN-15 | `generate interface -c rules-config.yaml --team ops`（`exposes.rules` の規則の索引） | 1 |
| R-33 | `interface-rules-json` | I-1 | IN-15 | `generate interface -c rules-config.yaml --team ops --format json` | 1 |
| R-34 | `templates-team-renders` | T-1、T-2 | IN-16 | `generate templates -c team-renders-config.yaml`、続けて `check -c team-renders-config.yaml`（チームごとに、`_defaults` の render とそのチームの render だけを描画する。check の終了コードは 0） | 4 |

R-07 の 6 件の内訳は、G-4 の通常の出力（`.cursor/hooks/guardrail-hook.sh`・`.observ/config/guardrail-events.yaml`）、G-4 の `mode: patch` の統合（`.cursor/guardrails/policy.json`。`cursor.yaml` と `observability.yaml` の 2 つの binding が同じファイルに統合する）、G-3 の `group_by`（`scripts/git-hooks/pre-commit`・`scripts/git-hooks/pre-push`）、G-2 の `source` のコピー（`.observ/config/enrich.lua`）である。

監査（R-10〜R-15）は、`--show-prompt` を付けて model を呼ばずにプロンプトを出力する形のみを基準にする。`--show-prompt` を付けない場合は model の呼び出しの結果が出力されるため、基準にしない。

R-21 は、書かれたファイル 2 件（空でない出力）に加えて、削除された既存のファイル 7 件を `manifest.json` の `deleted` に記録する。R-22 の終了コードは `0, 0`、R-23 の終了コードは `1`（ドリフトを検出）である。

### 3.3 件数の照合

次のコマンドで、実行の数とファイルの数を照合する。

```bash
jq '.runs | length' test/fixtures/render-baseline/manifest.json                         # 34
find test/fixtures/render-baseline/runs -mindepth 1 -maxdepth 1 -type d | wc -l        # 31
jq '[.runs[] | select(.files | length > 0)] | length' test/fixtures/render-baseline/manifest.json   # 31
grep -c '^| R-[0-9]' docs/render-migration.md                                           # 34
jq '[.runs[].files | length] | add' test/fixtures/render-baseline/manifest.json          # 105
find test/fixtures/render-baseline/runs -type f | wc -l                                 # 105
grep '^| R-[0-9]' docs/render-migration.md | awk -F'|' '{s+=$7} END{print s}'            # 105
```

### 3.4 実行の決定性

同じコミットで、出力先と作業用のディレクトリを変えて 2 回実行した結果の差分は、次のとおり無かった。

```bash
diff -r <1 回目の出力先> <2 回目の出力先> && echo "差分なし"    # 出力: 差分なし
```

負の対照として、時計の固定を外して（環境変数 `AGC_BASELINE_REAL_CLOCK=1`）2 回実行すると、`interface-multi-team-yaml`・`interface-multi-team-json` の `backend-team-interface.yaml`、`interface-default-output-yaml`・`interface-default-output-json` の `team-interface.yaml`・`team-interface.json`、`interface-rules-yaml`・`interface-rules-json` の `ops-team-interface.yaml` と、`dry-run-interface` の `__stdout.txt` の 7 件に差分が出た（`generated_at` の値）。他の 98 件は時計を固定しない場合も差分が無かった。

## 4. 実行ごとに変わる値

基準の比較で扱う方法は、置き換えの段階で決める。ここでは、値の所在のみを列挙する。

| 経路 | 値 | 所在 | 基準での扱い |
|---|---|---|---|
| I-1 | 現在時刻の ISO 8601 の文字列（`generated_at`） | `src/interface-generator/generator.ts:114`（`new Date().toISOString()`）。出力の `generated_at` の項目（R-08、R-09、R-27、R-28、R-32、R-33 の各 1 件のファイルと、R-26 の標準出力） | スクリプトが時計を `2026-01-01T00:00:00.000Z` に固定する |
| T-1、G-5 | 現在時刻の ISO 8601 の文字列（`generated_at`） | `src/navigation-index/builder.ts:383`。context が `navigation_index` の場合の context の値。基準の入力（IN-6、IN-10）のテンプレートは出力しない | 出力に現れないため、基準のファイルには含まれない |
| I-1、T-1、G-1〜G-6 | 絶対パス | 標準出力の「Wrote <絶対パス>」（`src/cli/commands/generate-interface.ts:31`）と、描画したファイルの一覧（`src/cli/handlers.ts:380`、`src/cli/handlers.ts:428`）。ファイルの内容には含まれない | 標準出力は、R-26 を除いて基準に含めない（R-26 の標準出力に絶対パスは含まれない）。基準のファイルに作業用のディレクトリの絶対パスが含まれないことを、`manifest.json` の `volatileValues`（種別 `work-path`）の検出が 0 件であることで確認した |
| T-1、G-1〜G-6 | 乱数・UUID | `src` に `Math.random`・`randomUUID`・`randomBytes` の使用は無い（`git grep` の出力が 0 件）。基準のファイルに UUID は含まれない（`volatileValues` の種別 `uuid` が 0 件） | 該当なし |
| 全経路 | ファイルのパーミッション | `executable` が真の出力は 0755（`manifest.json` の `mode` に記録した） | 基準の比較の対象に含めるかは、置き換えの段階で決める |
| G-3、G-4 | 既存のファイルの内容（`mode: patch`） | `applyPatch`（`src/guardrail-generator/generator.ts:159`）が、書き込み先に既に有るファイルを読んで統合する。基準の入力には、コミット済みの `sample/.cursor/guardrails/policy.json`（IN-1）と、`inputs/guardrails-patch/out/` の既存のファイル（IN-11）が含まれる | 入力の一部として固定される（実行のたびに作業用のディレクトリを新しくコピーする） |

## 5. 入力の無かった経路・方式の被覆

`sample/` と `test/fixtures/` の入力に含まれない経路・方式のうち、次の 7 項目（36 行）に、`test/fixtures/render-baseline/inputs/` の合成した入力を 1 件以上対応させ、基準に出力（または削除・終了コード）を加えた。

| 列挙の項目 | 内容 | 行の数 |
|---|---|---|
| E-1 | G-1 の `builtin:` の組み込み 5 種（`src/guardrail-generator/generator.ts:278` の表 `BUILTINS` の項目） | 5 |
| E-2 | G-5・G-6 の `binding.renders`（`src/guardrail-generator/generator.ts:559`〜`:602`）: テンプレートのファイル・`inline_template`、`system`・`navigation_index`・実体ごと、`exclude` | 5 |
| E-3 | `mode: patch` の方式（`applyPatch`、`src/guardrail-generator/generator.ts:159`）: `text`・`bash` の追記（`:178`）、`section_append` の置換と追加（`:175`）、書き込み先が無い場合（`:189`）、`array_append`（`:194`）、`deep_merge`（`:205`）。`json` の `deep_merge` は IN-1 が被覆する | 8 |
| E-4 | `skip_empty` による削除の 5 経路（T-1・G-5・G-6 は `generateBindingsOf` の `skipEmpty`〔`src/ssot/config.ts:323`。ssot-contracts の `generate` が削除する〕、G-3・G-4 は `src/guardrail-generator/generator.ts:515`・`:538`） | 5 |
| E-5 | context 12 種のうち、IN-1〜IN-7 が被覆しない 8 種 | 8 |
| E-6 | T-2（`--check`）のドリフト無しと有り | 2 |
| E-7 | `--dry-run`（`generate templates`・`generate guardrails`・`generate interface`） | 3 |

「確認先」の書式は、`file:<パス>`（`test/fixtures/render-baseline/runs/` の下のファイル）、`deleted:<実行の ID>:<パス>`（`manifest.json` の `deleted`）、`exit:<実行の ID>:<終了コード>`（`manifest.json` の `exitCodes`）の 3 種である。

| No | 列挙の項目 | 内容 | 入力 | 確認先 |
|---|---|---|---|---|
| C-01 | E-1 | builtin:event-mapping | `test/fixtures/render-baseline/inputs/guardrails-builtin/binding.yaml` | `file:guardrails-builtin/test/fixtures/render-baseline/inputs/guardrails-builtin/out/event-mapping.json` |
| C-02 | E-1 | builtin:task-patterns | `test/fixtures/render-baseline/inputs/guardrails-builtin/binding.yaml` | `file:guardrails-builtin/test/fixtures/render-baseline/inputs/guardrails-builtin/out/task-patterns.json` |
| C-03 | E-1 | builtin:artifact-lookup | `test/fixtures/render-baseline/inputs/guardrails-builtin/binding.yaml` | `file:guardrails-builtin/test/fixtures/render-baseline/inputs/guardrails-builtin/out/artifact-lookup.json` |
| C-04 | E-1 | builtin:recorder（executable） | `test/fixtures/render-baseline/inputs/guardrails-builtin/binding.yaml` | `file:guardrails-builtin/test/fixtures/render-baseline/inputs/guardrails-builtin/out/recorder.sh` |
| C-05 | E-1 | builtin:git-hook（executable） | `test/fixtures/render-baseline/inputs/guardrails-builtin/binding.yaml` | `file:guardrails-builtin/test/fixtures/render-baseline/inputs/guardrails-builtin/out/git-hook.sh` |
| C-06 | E-2 | renders: system、テンプレートのファイル | `test/fixtures/render-baseline/inputs/guardrails-renders/binding.yaml` | `file:guardrails-renders/test/fixtures/render-baseline/inputs/guardrails-renders/out/system-from-file.md` |
| C-07 | E-2 | renders: system、inline_template | `test/fixtures/render-baseline/inputs/guardrails-renders/binding.yaml` | `file:guardrails-renders/test/fixtures/render-baseline/inputs/guardrails-renders/out/system-inline.md` |
| C-08 | E-2 | renders: navigation_index、inline_template | `test/fixtures/render-baseline/inputs/guardrails-renders/binding.yaml` | `file:guardrails-renders/test/fixtures/render-baseline/inputs/guardrails-renders/out/navigation-index.md` |
| C-09 | E-2 | renders: 実体ごと（agent）、テンプレートのファイル、executable | `test/fixtures/render-baseline/inputs/guardrails-renders/binding.yaml` | `file:guardrails-renders/test/fixtures/render-baseline/inputs/guardrails-renders/out/agents/architect.md` |
| C-10 | E-2 | renders: 実体ごと（task）、exclude | `test/fixtures/render-baseline/inputs/guardrails-renders/binding.yaml` | `file:guardrails-renders/test/fixtures/render-baseline/inputs/guardrails-renders/out/tasks/design-feature.txt` |
| C-11 | E-3 | json の array_append（既存の配列に array_merge_key で統合） | `test/fixtures/render-baseline/inputs/guardrails-patch/binding.yaml` | `file:guardrails-patch/test/fixtures/render-baseline/inputs/guardrails-patch/out/array.json` |
| C-12 | E-3 | yaml の array_append | `test/fixtures/render-baseline/inputs/guardrails-patch/binding.yaml` | `file:guardrails-patch/test/fixtures/render-baseline/inputs/guardrails-patch/out/array.yaml` |
| C-13 | E-3 | yaml の deep_merge（配列は array_merge_key で統合） | `test/fixtures/render-baseline/inputs/guardrails-patch/binding.yaml` | `file:guardrails-patch/test/fixtures/render-baseline/inputs/guardrails-patch/out/merge.yaml` |
| C-14 | E-3 | text の追記（patch_strategy の指定無し） | `test/fixtures/render-baseline/inputs/guardrails-patch/binding.yaml` | `file:guardrails-patch/test/fixtures/render-baseline/inputs/guardrails-patch/out/notes.txt` |
| C-15 | E-3 | bash の追記（patch_strategy の指定無し） | `test/fixtures/render-baseline/inputs/guardrails-patch/binding.yaml` | `file:guardrails-patch/test/fixtures/render-baseline/inputs/guardrails-patch/out/hook.sh` |
| C-16 | E-3 | text の section_append（既存のブロックを置換） | `test/fixtures/render-baseline/inputs/guardrails-patch/binding.yaml` | `file:guardrails-patch/test/fixtures/render-baseline/inputs/guardrails-patch/out/section.txt` |
| C-17 | E-3 | bash の section_append（ブロックが無いため追加） | `test/fixtures/render-baseline/inputs/guardrails-patch/binding.yaml` | `file:guardrails-patch/test/fixtures/render-baseline/inputs/guardrails-patch/out/new-section.sh` |
| C-18 | E-3 | json の deep_merge（書き込み先が無い場合の新規書き込み） | `test/fixtures/render-baseline/inputs/guardrails-patch/binding.yaml` | `file:guardrails-patch/test/fixtures/render-baseline/inputs/guardrails-patch/out/fresh.json` |
| C-19 | E-4 | T-1 の skip_empty（設定の renders。既存のファイルを削除） | `test/fixtures/render-baseline/inputs/skip-empty/config.yaml` | `deleted:skip-empty:test/fixtures/render-baseline/inputs/skip-empty/out/empty-system.md` |
| C-20 | E-4 | G-3 の skip_empty（group_by ごと。既存のファイルを削除） | `test/fixtures/render-baseline/inputs/skip-empty/binding.yaml` | `deleted:skip-empty:test/fixtures/render-baseline/inputs/skip-empty/out/hooks/pre-push` |
| C-21 | E-4 | G-4 の skip_empty（outputs。既存のファイルを削除） | `test/fixtures/render-baseline/inputs/skip-empty/binding.yaml` | `deleted:skip-empty:test/fixtures/render-baseline/inputs/skip-empty/out/empty-output.txt` |
| C-22 | E-4 | G-5 の skip_empty（binding.renders の system。既存のファイルを削除） | `test/fixtures/render-baseline/inputs/skip-empty/binding.yaml` | `deleted:skip-empty:test/fixtures/render-baseline/inputs/skip-empty/out/empty-binding-render.md` |
| C-23 | E-4 | G-6 の skip_empty（binding.renders の実体ごと。既存のファイルを削除） | `test/fixtures/render-baseline/inputs/skip-empty/binding.yaml` | `deleted:skip-empty:test/fixtures/render-baseline/inputs/skip-empty/out/agents/architect.md` |
| C-24 | E-5 | context: task | `test/fixtures/render-baseline/inputs/contexts/config-full.yaml` | `file:contexts-full/test/fixtures/render-baseline/inputs/contexts/out/full/task/implement-feature.json` |
| C-25 | E-5 | context: artifact | `test/fixtures/render-baseline/inputs/contexts/config-full.yaml` | `file:contexts-full/test/fixtures/render-baseline/inputs/contexts/out/full/artifact/codebase.json` |
| C-26 | E-5 | context: validation | `test/fixtures/render-baseline/inputs/contexts/config-full.yaml` | `file:contexts-full/test/fixtures/render-baseline/inputs/contexts/out/full/validation/code-lint.json` |
| C-27 | E-5 | context: handoff_type | `test/fixtures/render-baseline/inputs/contexts/config-full.yaml` | `file:contexts-full/test/fixtures/render-baseline/inputs/contexts/out/full/handoff_type/task-delegation.json` |
| C-28 | E-5 | context: workflow | `test/fixtures/render-baseline/inputs/contexts/config-full.yaml` | `file:contexts-full/test/fixtures/render-baseline/inputs/contexts/out/full/workflow/implement.json` |
| C-29 | E-5 | context: policy | `test/fixtures/render-baseline/inputs/contexts/config-full.yaml` | `file:contexts-full/test/fixtures/render-baseline/inputs/contexts/out/full/policy/code-requires-lint.json` |
| C-30 | E-5 | context: guardrail | `test/fixtures/render-baseline/inputs/contexts/config-sample.yaml` | `file:contexts-sample/test/fixtures/render-baseline/inputs/contexts/out/sample/guardrail/no-force-push.json` |
| C-31 | E-5 | context: guardrail_policy | `test/fixtures/render-baseline/inputs/contexts/config-sample.yaml` | `file:contexts-sample/test/fixtures/render-baseline/inputs/contexts/out/sample/guardrail_policy/default-enforcement.json` |
| C-32 | E-6 | --check、ドリフト無し（生成の直後） | `sample/agent-contracts.config.yaml` | `exit:check-no-drift:0,0` |
| C-33 | E-6 | --check、ドリフト有り（未生成） | `sample/agent-contracts.config.yaml` | `exit:check-drift:1` |
| C-34 | E-7 | --dry-run、generate templates（ファイルを書かない） | `sample/agent-contracts.config.yaml` | `exit:dry-run-templates:0` |
| C-35 | E-7 | --dry-run、generate guardrails（ファイルを書かない） | `sample/agent-contracts.config.yaml` | `exit:dry-run-guardrails:0` |
| C-36 | E-7 | --dry-run、generate interface（標準出力に出力） | `sample/multi-team/config.yaml` | `file:dry-run-interface/__stdout.txt` |

### 5.1 行の数と被覆の照合

列挙の項目ごとの行の数は、ソースから導いた数と一致する。

```bash
# E-1: builtin の数
sed -n '/^const BUILTINS/,/^};/p' src/guardrail-generator/generator.ts | grep -c '^  "[a-z-]*": '              # 5
# E-4: skip_empty による削除の経路の数（generateBindingsOf の 1 箇所を T-1・G-5・G-6 の 3 経路が通る）
echo $(( $(grep -c 'shouldSkipEmpty &&' src/guardrail-generator/generator.ts) + 3 * $(grep -c 'skipEmpty: true' src/ssot/config.ts) ))   # 5
# E-5: context 12 種のうち、IN-1〜IN-7 が被覆する agent・tool・system・navigation_index を除いた数
echo $(( $(sed -n '/CONTEXT_TYPES = \[/,/\] as const/p' src/context-types.ts | grep -c '^  "') - 4 ))     # 8
# 各項目の行の数
for e in E-1 E-2 E-3 E-4 E-5 E-6 E-7; do echo "$e $(grep -c "^| C-[0-9]* | $e |" docs/render-migration.md)"; done
# 5 / 5（E-2 は 5）/ 8 / 5 / 8 / 2 / 3
grep -c '^| C-[0-9]' docs/render-migration.md                                                               # 36
```

各行の入力が存在し、確認先（基準のファイル・削除の記録・終了コード）が存在することを、次のコマンドで照合する。

```bash
M=test/fixtures/render-baseline/manifest.json
grep '^| C-[0-9]' docs/render-migration.md | while IFS='|' read -r _ no _ _ input check _; do
  no=$(echo $no); input=$(echo "$input" | tr -d ' `'); check=$(echo "$check" | tr -d ' `')
  test -e "$input" || echo "入力なし: $no $input"
  case "$check" in
    file:*)    test -f "test/fixtures/render-baseline/runs/${check#file:}" || echo "基準なし: $no $check" ;;
    deleted:*) rest=${check#deleted:}; jq -e --arg r "${rest%%:*}" --arg p "${rest#*:}" \
                 '.runs[] | select(.id == $r) | .deleted | index($p)' $M > /dev/null || echo "削除の記録なし: $no $check" ;;
    exit:*)    rest=${check#exit:}; [ "$(jq -r --arg r "${rest%%:*}" '.runs[] | select(.id == $r) | .exitCodes | join(",")' $M)" = "${rest#*:}" ] \
                 || echo "終了コードの不一致: $no $check" ;;
  esac
done
echo "照合した行: $(grep -c '^| C-[0-9]' docs/render-migration.md)"
```

出力は `照合した行: 36` のみ（不一致の行が有る場合は、その行が表示される）。

context 12 種のそれぞれを使う設定が有ることは、次のコマンドで確認する。

```bash
for t in agent task artifact tool validation handoff_type workflow policy guardrail guardrail_policy system navigation_index; do
  echo "$t $(grep -rlE "context: $t([^_a-z]|$)" sample test/fixtures/minimal test/fixtures/with-bindings test/fixtures/render-baseline/inputs scripts/render-baseline.ts | wc -l)"
done
```

12 種すべてが 1 以上である。

## 6. 基準を作成できない経路・入力

次の入力は、基準を作成できない、または基準にしない。

| 区分 | 内容 | 理由 |
|---|---|---|
| 入力 | `test/fixtures/full/agent-contracts.yaml` をそのまま使う実行 | 未インストールの `@agent-contracts/base-team` を継承するため、解決できない。内容は、`extends` の行を除いた派生の DSL（IN-8）で被覆する |
| 入力 | `test/fixtures/invalid/`、`test/fixtures/circular-extends/` ほか、設定を持たない DSL | 生成の経路の入力にならない（検証・解決の試験の入力） |
| 入力 | 監査（U-1、U-2）の `--show-prompt` を付けない実行 | model の呼び出しの結果は、実行ごとに変わるため（整形の関数は、固定した結果を入力とする R-30 で被覆する） |

## 7. 基準を作成する中で見つけた既存の欠陥と、置き換えの前の修正

基準の作成の中で見つけた既存の欠陥は、置き換えの前に既存のコードで修正し、基準を更新した（置き換えの差分と、修正による出力の変化を区別するため）。修正ごとに commit を分け、基準の更新の差分が、修正の意図した範囲だけであることを `git diff` で確認した。

| 欠陥 | 修正 | 基準の更新の範囲 |
|---|---|---|
| `generate interface`（yaml）の出力の末尾に空行が 1 行ある（issue 200） | `stringify` の結果へ改行を連結しない | `interface-multi-team-yaml` の出力と `dry-run-interface` の標準出力の、末尾の空行 1 行の削除 |
| `generate interface --format json` が、出力先を省略すると拡張子 `.yaml` のファイルに JSON を書く（issue 198） | 既定のファイル名を `defaultInterfaceOutput` の 1 か所に集約し、拡張子を形式に合わせる | 既存の基準は変更なし（出力先を明示していたため）。既定の出力先の実行 2 件（R-27、R-28）を加えた |
| `generate templates` が値に HTML のエスケープを適用する（issue 201） | `noEscape: true` にする | `templates-special-chars`（R-29）の 2 ファイルの特殊文字の表記だけ。他の基準のファイルは変更なし。修正の前の出力を、修正の前の commit で基準に加えてある |
| commit 済みの `sample/.cursor/guardrails/policy.json` が古い形式（issue 199） | 生成器の初回の出力に更新し、`test/sample-generated.test.ts` を加える | `guardrails-sample` の `policy.json` の 2 行。基準の入力に含まれる sample の `policy.json` が更新され、issue 202 の欠陥の影響で統合の結果が変わったため。issue 202 の修正の commit で元の出力に戻る（最終の基準は b4b5286 の出力と同じ） |

修正の中で、`mode: patch` の `array_merge_key` が、同じキーの項目を持つ配列を既存のファイルに統合すると 1 件に畳み、再実行で出力が変わる欠陥を見つけた（issue 202）。DSL の正本（`guardrail_impl.<id>.checks` は検査の配列）では、1 つの guardrail が複数の検査を持つことが仕様のため、生成側は正しく、統合側（`deepMergeArrays`）がキーを一意と仮定していた。同じキーの項目を、そのキーの項目群としてまとめて置き換えるよう修正した。基準の更新は、`guardrails-sample` の `policy.json` の 2 行（欠陥による畳み込みの結果から、初回の生成と同じ出力に戻る）だけである。

その他の所見として、`src/cli/handlers.ts` の `check` は、インターフェースの比較で `generated_at` を除いて比較している（既存の比較の方法）。

## 8. 監査の整形（U-1・U-2）の置き換えの設計

U-1・U-2 の出力のうち、`--show-prompt` を付けない場合の整形（`formatAuditResult`・`formatAuditResults`、`src/auditor/formatter.ts`）は、型の付いたデータ（`AuditRunResult`）を text・markdown・json の表現にする処理であり、render の機能の対象とする。`--show-prompt` の出力（プロンプトの本文）は、プロンプトを組み立てる処理（`src/auditor`）の結果をそのまま書くため、整形の対象外である（Renderer を介さず、R-10〜R-15 の基準で出力の一致を確認する）。

### 8.1 基準

整形の関数は model の呼び出しの結果を入力にするため、CLI の実行では基準を作れない。固定した監査の結果 5 種（全項目あり・集計のみ・error・data なし・escalation）を、3 形式に整形した出力を基準にする（R-30、18 ファイル）。5 種は、整形の分岐（`errorMessage` の有無、`data` の有無、`critical_gaps`・`recommendations` の有無、`?? "?"`・`?? "system"`・`?? 0` の既定値、特殊文字を含む値）を全て通る。

### 8.2 Renderer Contract とテンプレート

| Renderer Contract | Engine | mediaType | テンプレート | 出力 |
|---|---|---|---|---|
| `renderers/audit-report-text.yaml` | handlebars | `text/plain` | `templates/audit-report.text.hbs` | 1 件の text 形式 |
| `renderers/audit-report-markdown.yaml` | handlebars | `text/markdown` | `templates/audit-report.md.hbs` | 1 件の markdown 形式 |
| `renderers/audit-report-json.yaml` | json | `application/json` | なし | 1 件の json 形式（`audit_type`・`task_id`・`status`・`data`・`error`・`follow_ups_used`・`retries_used`） |

複数件（`formatAuditResults`）は、text・markdown は件ごとの出力を `\n\n` で連結し（連結は呼び出し元）、json は配列を json の Renderer に渡す（配列を受け取る Renderer Contract とする）。入力の Schema は、`AuditRunResult` の整形に使う項目（`taskId`・`auditType`・`status`・`errorMessage`・`data`・`followUpsUsed`・`retriesUsed`）を `input` に記述する。

### 8.3 置き換えで一致させる必要がある点

- `?? "?"` と `?? 0` は、null と undefined のときだけ既定値にする。既存の helper `coalesce` は空文字列と false も既定値にするため、そのままでは基準と一致しない。null と undefined だけを既定値にする helper を、helper の一覧に加える
- 整形の関数の戻り値は末尾に改行を持たず、CLI（`handlers.ts` の `formatAuditResult(...) + "\n"`）が改行を加えている。ssot-contracts の json Engine は末尾を LF 1 つにするため、整形の関数の戻り値を基準と一致させるには、Renderer 側（テンプレートの空白制御 `~`、json は Renderer の出力の扱い）で合わせる。出力に後処理を足して合わせることはしない。基準（R-30）と CLI の出力（R-10〜R-15 の `-o` の出力）の両方で確認する
- markdown の表のセルの `|` はエスケープしない（現状の出力の挙動。R-30 の `full` が `Add constraint rendering | table cell` で固定している）
- `{{ }}` の値は、エスケープしない mediaType（`text/plain`・`text/markdown`・`application/json`）を使うため、HTML のエスケープを受けない（R-30 の特殊文字の値で確認する）

## 9. 置き換えの結果

### 9.1 専用の生成の処理が残っていないことの確認

Handlebars の呼び出し・helper の登録は `src/render-runtime/` に集約している。次のコマンドの出力は、Handlebars の語を含むコメント 1 行（`src/render-runtime/index.ts:53`）のみである。入力・Renderer Contract・Engine の設定の JSON Schema の検証は、ssot-contracts の Render Runtime の既定の検証（`ssot-contracts/render` の `validateSchema`）を使い、agent-contracts は JSON Schema の処理系を持たない。

```bash
git grep -n -E "Handlebars|from \"handlebars\"|registerHelper|\.compile\(" -- src ':!src/generated' | grep -v "^src/render-runtime/helpers.ts"
```

置き換えの前（`b4b5286`）は、`src/renderer/renderer.ts` に 30 行、`src/guardrail-generator/generator.ts` に 9 行の Handlebars の記述があった（`git show b4b5286:<ファイル> | grep -c Handlebars`）。

直列化・整形の専用の処理（`stringify`・`JSON.stringify(…, null, 2)`・行の連結による整形）は、`src/interface-generator`・`src/guardrail-generator`・`src/auditor/formatter.ts` に残っていない。残る 1 件は次のとおりで、成果物を直接生成しない。

| 箇所 | 内容 |
|---|---|
| `src/guardrail-generator/generator.ts:274` | シェルの引数の引用符付けの文字列を、`git-hook` の Renderer の入力（`command`）に加える |

`src/interface-generator/generator.ts:133`（`interfaceDiffers`）の `stringify` は、`check`（`src/cli/handlers.ts:199`）が既存のファイルとの相違を比較する前に正規化する処理であり、ファイルを生成しない。

### 9.2 一致の確認

置き換えの後の出力は、基準の全 105 ファイルと `manifest.json` がバイト一致する（`test/render-baseline.test.ts` の 3 件）。基準のファイルは書き換えていない。末尾の改行は、テンプレートの空白制御（`templates/audit-report.md.hbs` の `{{#each}}` の行の内側へ改行を移す）で合わせた。

### 9.3 埋め込みの資産

Contract・`renderers/`・`templates/`・`contracts/ssot.config.yaml` は、単一ファイルのバンドルに含めるため、build の時に埋め込む。`npm run behaviors:compile`（`scripts/compile-behaviors.ts`）は、ssot-contracts の `compileBehaviors`（`documents`・`embed`）で、Contract の Behavior（invariant・operation）の JavaScript と、Contract・`contracts/ssot.config.yaml`・Renderer Contract を解析した値と Contract の解決の結果（`documents.js` の `documents`・`resolutions`）を `src/generated/behaviors/` に生成する。`src/ssot/` と `src/render-runtime/` はこれを mount と `resolutions` に渡し、実行時に YAML を解析せず、Contract を解決し直さず、`typescript` を要しない。生成と実行は同じ `contracts/ssot.config.yaml` を読む。ssot-contracts の CLI `compile-behaviors` は root の `ssot.config.yaml` だけを設定として読むため、script がこのファイルを root の `ssot.config.yaml` に mount して呼ぶ。`npm run behaviors:check` と `test/behaviors.test.ts` が Contract との一致を確認する。

YAML の文書でないファイル（Behavior が `sourceRef` で取り込む `contracts/*.ts` と Leaf、`templates/*.hbs`）は、`compileBehaviors` の `embed` が YAML として解析するため含められず、`npm run generate:embedded-assets` が本文を `src/generated/embedded-assets/index.ts` に埋め込む。`test/embedded-assets.test.ts` が元のファイルとの一致を確認する。

## binding の解決と描画の境界

`resolveChecks` と `resolveBindingTargetPath` は生成された同期の operation を呼び出す。
`contracts/binding-check.contract.yaml` は実装の順に最初の規則の位置を選び、DSL に定義がなければ error、適用する規則がなければ info を返す。
`contracts/binding-path.contract.yaml` は置換結果と、未定義の変数ごとの error を出現順に返す。置換値中の変数は再展開しない。
設定にない変数は `constructor` のような継承プロパティと同名でも未定義として扱う。

| ファイルと関数 | TypeScript に残す処理 | 理由 |
| --- | --- | --- |
| `src/guardrail-generator/resolve-checks.ts` の `resolveChecks` | 元の guardrail、規則、check の参照を選択位置から取得する | (d) 利用者が拡張した値を含む文書の走査。参照を保ったままテンプレートへ渡す |
| `src/guardrail-generator/resolve-paths.ts` の `resolveBindingTargetPath` | 出力先をリテラルと変数名に分割し、設定値を引く | (e) 実行時の文字列に対する正規表現、(d) 設定の走査 |
| `src/interface-generator/generator.ts` の `interfaceDiffers` | YAML の解析と非 mapping の前後の空白除去 | (b) YAML 処理系。mapping は生成日時を除き、生成と同じ Renderer で直列化する |
| `src/navigation-index/builder.ts` の `buildNavigationIndex` | 既存の既定値適用と CLI のスロット取得、検証語の照合、artifact・tool・agent の逆引き、重複排除、時刻取得 | (i) 既定値・導出結果の共有、(e) コマンド文字列の照合、(f) 全リンクの反復走査の回避、(a) 現在時刻 |
| 同ファイルの `sortedOperations` | tool、slot の順に localeCompare でソートする | (g) 文字列の標準順と異なるため |
| 同ファイルの `routeStep` と `selectArtifact` | 経路の対象を artifact または operation に割り当て、選んだ node を元の参照で返す | (g) 異なる要素型の配列の連結、(d) 動的なキーによる選択。編集者配列の共有を保つ |
| `src/interface-generator/generator.ts` の `buildInterfaceDocument` | handoff の重複排除、公開するキーから workflows、schema、states、constraints を元の値で取得 | (f) 集合による重複排除、(d) 拡張項目を含む文書の走査 |
| 同ファイルの `generateInterface` と `defaultInterfaceOutput` | 時刻、出力先、形式に対応する Renderer の選択 | (a) 出力先の決定と時刻取得、(i) CLI と同じ出力先の規約 |
| `src/scorer/scorer.ts` の `hasNonEmpty`、`sectionFacts`、`score` | 動的なセクションの走査、任意項目の値の分類、参照集合と所属の照合 | (d) 異種の値の走査、(f) 規則や手順を参照のたびに走査しないため |
| `src/ssot/index.ts` の `resolveDsl`、`deriveDsl` | ファイルを合成し外部の契約を読み解く | (a) ファイル入力と非同期の関係解決 |
| `src/guardrail-generator/generator.ts` の `generateGuardrails`、`applyPatch` | 読み書き、階層的な patch、実行時の置換 | (a) ファイル入出力、(c) 再帰、(e) 正規表現 |
| `src/artifact-coverage/enumerator.ts` の `enumerateProjectFiles` | プロジェクト内のファイルを列挙 | (a) ファイルシステム |
| `src/auditor/auditor.ts` の `runAudit`、`runAllAudits` | 外部の実行環境を呼ぶ | (a) LLM 呼び出し |

### 計算量と出力順

- `binding-check` は実装数と規則数の積に比例し、最初に一致した位置を使う。チェックの展開は出力件数に比例する。`binding-path` は入力長と出力長の和に比例する。
- `navigation-tool` はコマンドとリンクを順に投影する。`navigation-operation` のキー生成と候補の複製は文字列長と候補数に比例する。tool ごとの読み取り先と書き込み先の組み合わせをたどる回数は、各 tool の読み取り先数と書き込み先数の積の総和に比例する。すべての相手も同じリンクから索引に入るため、既知の artifact かどうかを再走査しない。
- `navigation-artifact` の各配列、操作一覧、`interface-projection` の公開キーは、それぞれ要素数 n について O(n log n) 回比較する。`navigation-routes` は手順と候補の出力長に比例する。再生成経路だけは既に構築した参照元の編集者配列を共有し、YAML のアンカーを保つ。
- `coverage` は入力の項目数と参照数、診断の出力長に比例する。7 次元の順序と重みは契約に置く。参照先の存在は対象セクション自身のプロパティで判定する。
