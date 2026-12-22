# 検査の規則と、移した先の Contract の対応表

agent-contracts の検査の規則（validate の構造・参照・値の検査と lint の規則）は、contracts/ の Contract の Schema・Relation・invariant が判定する。この表は、規則ごとに、判定する Contract の宣言を示す。

- 対象は 145 件の規則である。件数は「診断を出す箇所」の単位で数える（同じ code でも条件が異なる箇所は別の行）。
- 「code」は診断の code（validate）または ruleId（lint）である。
- 「現行の位置」は、置き換えの前のコードの検査の位置である。no 136〜145 は置き換えの後に追加した規則で、「追加:」の後に検査する DSL の位置を記載する。
- 「移した先」は、判定の種類である。Schema（Contract の Schema と `x-ssot-violation` の code）、Relation（未解決の参照）、invariant（Behavior の不変条件）、compose（文書の合成の宣言。contracts/ssot.config.yaml の、その Contract の文書全体の binding の `compose`）のいずれかである。
- 「名前」は、Relation・invariant の名前である。Schema の行は `schema`、compose の行は読み替える member の位置（`from`）と記載する。1 つの規則を複数の宣言が判定する場合は `・` で並べる。
- 1 つの判定を別の code でも出す規則（lint の規則の id で重ねて出す診断）は、判定する宣言の `x-diagnostics` に、その code の項目がある。
- 表と Contract の一致は test/rules-mapping.test.ts が確認する。

| no | 現行の位置 | code | 移した先 | Contract | 名前 |
| ---: | --- | --- | --- | --- | --- |
| 1 | schema-validator.ts: validateSchema の DslSchema.safeParse | schema-validation | Schema | foo.log.contracts.agent.dsl | schema |
| 2 | schema-validator.ts: checkCustomPropsRecursive | unknown-property | Schema | foo.log.contracts.agent.dsl | schema |
| 3 | schema-validator.ts: checkExtensionsKeys | x-extension-key-prefix | Schema | foo.log.contracts.agent.dsl | schema |
| 4 | schema-validator.ts: checkToolContractExclusivity | tool-contract-mutual-exclusion | invariant | foo.log.contracts.agent.tool | oneContractReference |
| 5 | schema-validator.ts: checkDecisionStepRoutingKey | decision-missing-routing-key | Schema | foo.log.contracts.agent.workflow-step | schema |
| 6 | schema-validator.ts: validateSchema（x-extensions） | deprecated-property | compose | foo.log.contracts.agent.dsl | /x-extensions |
| 7 | schema-validator.ts: validateSchema（x-extensions-strict） | deprecated-property | compose | foo.log.contracts.agent.dsl | /x-extensions-strict |
| 8 | schema-validator.ts: validateDeclaredExtension（宣言の無い拡張） | undeclared-extension | Relation | foo.log.contracts.agent.extension-usage | undeclaredStrict・undeclaredLoose |
| 9 | schema-validator.ts: validateDeclaredExtension（scope の外） | extension-scope-mismatch | invariant | foo.log.contracts.agent.extension-usage | inScope |
| 10 | schema-validator.ts: validateDeclaredExtension（値の不適合） | extension-schema-violation | invariant | foo.log.contracts.agent.extension-usage | matchesDeclaredSchema |
| 11 | schema-validator.ts: validateDeclaredExtension（宣言の Schema の誤り） | extension-schema-violation | invariant | foo.log.contracts.agent.extension-usage | matchesDeclaredSchema |
| 12 | schema-validator.ts: checkExtensionValidation | extension-required-missing | invariant | foo.log.contracts.agent.dsl | requiredExtensionsPresent |
| 13 | reference-resolver.ts: agents.<id>.own_artifacts | reference-not-found | Relation | foo.log.contracts.agent.agent | ownArtifacts |
| 14 | reference-resolver.ts: agents.<id>.can_read_artifacts | reference-not-found | Relation | foo.log.contracts.agent.agent | canReadArtifacts |
| 15 | reference-resolver.ts: agents.<id>.can_write_artifacts | reference-not-found | Relation | foo.log.contracts.agent.agent | canWriteArtifacts |
| 16 | reference-resolver.ts: agents.<id>.can_execute_tools | reference-not-found | Relation | foo.log.contracts.agent.agent | canExecuteTools |
| 17 | reference-resolver.ts: agents.<id>.can_perform_validations | reference-not-found | Relation | foo.log.contracts.agent.agent | canPerformValidations |
| 18 | reference-resolver.ts: agents.<id>.can_invoke_agents | reference-not-found | Relation | foo.log.contracts.agent.agent | canInvokeAgents |
| 19 | reference-resolver.ts: agents.<id>.can_return_handoffs | reference-not-found | Relation | foo.log.contracts.agent.agent | canReturnHandoffs |
| 20 | reference-resolver.ts: artifacts.<id>.owner | reference-not-found | Relation | foo.log.contracts.agent.artifact | owner |
| 21 | reference-resolver.ts: artifacts.<id>.producers | reference-not-found | Relation | foo.log.contracts.agent.artifact | producers |
| 22 | reference-resolver.ts: artifacts.<id>.editors | reference-not-found | Relation | foo.log.contracts.agent.artifact | editors |
| 23 | reference-resolver.ts: artifacts.<id>.consumers | reference-not-found | Relation | foo.log.contracts.agent.artifact | consumers |
| 24 | reference-resolver.ts: artifacts.<id>.required_validations | reference-not-found | Relation | foo.log.contracts.agent.artifact | requiredValidations |
| 25 | reference-resolver.ts: tools.<id>.extends | tool-extends-not-found | Relation | foo.log.contracts.agent.tool | extends |
| 26 | reference-resolver.ts: tools.<id>.invokable_by | reference-not-found | Relation | foo.log.contracts.agent.tool | invokableBy |
| 27 | reference-resolver.ts: tools.<id>.artifact_bindings (each value) | reference-not-found | Relation | foo.log.contracts.agent.tool | artifactBindings |
| 28 | reference-resolver.ts: validations.<id>.target_artifact | reference-not-found | Relation | foo.log.contracts.agent.validation | targetArtifact |
| 29 | reference-resolver.ts: validations.<id>.executor (executor_type tool) | reference-not-found | Relation | foo.log.contracts.agent.validation | executorTool |
| 30 | reference-resolver.ts: validations.<id>.executor (executor_type agent) | reference-not-found | Relation | foo.log.contracts.agent.validation | executorAgent |
| 31 | reference-resolver.ts: tasks.<id>.target_agent | reference-not-found | Relation | foo.log.contracts.agent.task | targetAgent |
| 32 | reference-resolver.ts: tasks.<id>.allowed_from_agents | reference-not-found | Relation | foo.log.contracts.agent.task | allowedFromAgents |
| 33 | reference-resolver.ts: tasks.<id>.workflow | reference-not-found | Relation | foo.log.contracts.agent.task | workflow |
| 34 | reference-resolver.ts: tasks.<id>.invocation_handoff | reference-not-found | Relation | foo.log.contracts.agent.task | invocationHandoff |
| 35 | reference-resolver.ts: tasks.<id>.result_handoff | reference-not-found | Relation | foo.log.contracts.agent.task | resultHandoff |
| 36 | reference-resolver.ts: tasks.<id>.input_artifacts | reference-not-found | Relation | foo.log.contracts.agent.task | inputArtifacts |
| 37 | reference-resolver.ts: tasks.<id>.validations | reference-not-found | Relation | foo.log.contracts.agent.task | validations |
| 38 | reference-resolver.ts: workflow.<id> (the key is in system.default_workflow_order) | reference-not-found | Relation | foo.log.contracts.agent.workflow | registered |
| 39 | reference-resolver.ts: workflow.<id>.steps[n].task (delegate) | reference-not-found | Relation | foo.log.contracts.agent.workflow-step | delegateTask |
| 40 | reference-resolver.ts: workflow.<id>.steps[n].from_agent (delegate) | reference-not-found | Relation | foo.log.contracts.agent.workflow-step | delegateFromAgent |
| 41 | reference-resolver.ts: workflow.<id>.steps[n].gate_kind (gate) | reference-not-found | Relation | foo.log.contracts.agent.workflow-step | gateKind |
| 42 | reference-resolver.ts: workflow.<id>.steps[n].handoff_kind (handoff) | reference-not-found | Relation | foo.log.contracts.agent.workflow-step | handoffKind |
| 43 | reference-resolver.ts: workflow.<id>.steps[n].task (handoff) | reference-not-found | Relation | foo.log.contracts.agent.workflow-step | handoffTask |
| 44 | reference-resolver.ts: workflow.<id>.steps[n].from_agent (handoff) | reference-not-found | Relation | foo.log.contracts.agent.workflow-step | handoffFromAgent |
| 45 | reference-resolver.ts: workflow.<id>.steps[n].validation (validation) | reference-not-found | Relation | foo.log.contracts.agent.workflow-step | validation |
| 46 | reference-resolver.ts: workflow.<id>.steps[n].to_team (team_task; the document has imports) | team-import-not-found・team-task-missing-imports | Relation | foo.log.contracts.agent.workflow-step | toTeam・toTeamWithoutImports |
| 47 | reference-resolver.ts: workflow.<id>.steps[n].handoff (team_task) | reference-not-found | Relation | foo.log.contracts.agent.workflow-step | teamTaskHandoff |
| 48 | reference-resolver.ts: workflow.<id>.steps[n].expects (team_task) | reference-not-found | Relation | foo.log.contracts.agent.workflow-step | teamTaskExpects |
| 49 | reference-resolver.ts: agents.<id>.guardrails | entity-guardrail-ref-not-found | Relation | foo.log.contracts.agent.agent | guardrails |
| 50 | reference-resolver.ts: tasks.<id>.guardrails | entity-guardrail-ref-not-found | Relation | foo.log.contracts.agent.task | guardrails |
| 51 | reference-resolver.ts: tools.<id>.guardrails | entity-guardrail-ref-not-found | Relation | foo.log.contracts.agent.tool | guardrails |
| 52 | reference-resolver.ts: artifacts.<id>.guardrails | entity-guardrail-ref-not-found | Relation | foo.log.contracts.agent.artifact | guardrails |
| 53 | reference-resolver.ts: guardrails.<id>.scope.agents | guardrail-scope-ref-not-found | Relation | foo.log.contracts.agent.guardrail | scopeAgents |
| 54 | reference-resolver.ts: guardrails.<id>.scope.tasks | guardrail-scope-ref-not-found | Relation | foo.log.contracts.agent.guardrail | scopeTasks |
| 55 | reference-resolver.ts: guardrails.<id>.scope.tools | guardrail-scope-ref-not-found | Relation | foo.log.contracts.agent.guardrail | scopeTools |
| 56 | reference-resolver.ts: guardrails.<id>.scope.artifacts | guardrail-scope-ref-not-found | Relation | foo.log.contracts.agent.guardrail | scopeArtifacts |
| 57 | reference-resolver.ts: guardrails.<id>.scope.workflows | guardrail-scope-ref-not-found | Relation | foo.log.contracts.agent.guardrail | scopeWorkflows |
| 58 | reference-resolver.ts: guardrail_policies.<id>.rules[n].guardrail | guardrail-policy-ref-not-found | Relation | foo.log.contracts.agent.guardrail-policy | ruleGuardrails |
| 59 | reference-resolver.ts: team_interface.accepts.workflows.<key>.internal_workflow (written) | team-interface-workflow-not-found | Relation | foo.log.contracts.agent.team-workflow | internalWorkflow・workflowOfTheKey |
| 60 | reference-resolver.ts: team_interface.accepts.workflows.<key>.input_handoff | team-interface-handoff-not-found | Relation | foo.log.contracts.agent.team-workflow | inputHandoff |
| 61 | reference-resolver.ts: team_interface.accepts.workflows.<key>.output_handoff | team-interface-handoff-not-found | Relation | foo.log.contracts.agent.team-workflow | outputHandoff |
| 62 | reference-resolver.ts: team_interface.exposes.artifacts[n] | team-interface-artifact-not-found | Relation | foo.log.contracts.agent.dsl | exposedArtifacts |
| 63 | reference-resolver.ts: owner が artifact を読めない | artifact-owner-no-read | invariant | foo.log.contracts.agent.artifact | ownerCanRead |
| 64 | reference-resolver.ts: validation の executor の tool を誰も呼べない | validation-executor-unreachable | invariant | foo.log.contracts.agent.artifact | requiredValidationsAreReachable |
| 65 | reference-resolver.ts: result_handoff を target が返せない | result-handoff-not-returnable | invariant | foo.log.contracts.agent.task | resultHandoffIsReturnable |
| 66 | reference-resolver.ts: input_artifacts を target が読めない | input-artifact-not-readable | invariant | foo.log.contracts.agent.task | inputArtifactsAreReadable |
| 67 | reference-resolver.ts: read-only の agent が書く | readonly-agent-has-writes | invariant | foo.log.contracts.agent.agent | readonlyAgentHasNoWrites |
| 68 | reference-resolver.ts: prerequisite の target を読めない | prerequisite-not-readable | invariant | foo.log.contracts.agent.prerequisite | targetIsReadable |
| 69 | reference-resolver.ts: handoff の schema の required が properties に無い | schema-required-not-in-properties | invariant | foo.log.contracts.agent.handoff-type | requiredNamesAreProperties |
| 70 | reference-resolver.ts: handoff の schema の空の enum | schema-empty-enum | invariant | foo.log.contracts.agent.handoff-type | noEmptyEnum |
| 71 | handoff-schema-validator.ts: handoff の schema が JSON Schema でない | invalid-handoff-schema | invariant | foo.log.contracts.agent.handoff-type | schemaIsValid |
| 72 | linter: artifact-dataflow（作る agent・tool が無い） | artifact-dataflow | invariant | foo.log.contracts.agent.artifact | hasProducer |
| 73 | linter: artifact-dataflow（使う agent・tool が無い） | artifact-dataflow | invariant | foo.log.contracts.agent.artifact | hasConsumer |
| 74 | linter: artifact-dataflow（derived_from の参照先が無い） | artifact-dataflow | Relation | foo.log.contracts.agent.artifact | derivedFromOne・derivedFromMany |
| 75 | linter: artifact-dataflow（consumer が読めない） | artifact-dataflow | invariant | foo.log.contracts.agent.artifact | consumersCanRead |
| 76 | linter: artifact-dataflow（agent の effects の上書き） | artifact-dataflow | invariant | foo.log.contracts.agent.agent | effectsNarrowDerived |
| 77 | linter: artifact-dataflow（task の effects の上書き） | artifact-dataflow | invariant | foo.log.contracts.agent.task | effectsNarrowDerived |
| 78 | linter: artifact-ownership-consistency（own_artifacts を読めない） | artifact-ownership-consistency | invariant | foo.log.contracts.agent.agent | ownedArtifactsAreReadable |
| 79 | linter: artifact-ownership-consistency（旧の owner が own_artifacts に持たない） | artifact-ownership-consistency | invariant | foo.log.contracts.agent.artifact | ownerListsIt |
| 80 | linter: artifact-ownership（step の produces） | artifact-ownership | invariant | foo.log.contracts.agent.task | stepsProducingAreWritableByTarget |
| 81 | linter: artifact-ownership（step の reads） | artifact-ownership | invariant | foo.log.contracts.agent.task | stepsReadingAreReadableByTarget |
| 82 | linter: artifact-required-validation-wiring（validation が無い） | artifact-required-validation-wiring | Relation | foo.log.contracts.agent.artifact | requiredValidations |
| 83 | linter: artifact-required-validation-wiring（target_artifact が異なる） | artifact-required-validation-wiring | invariant | foo.log.contracts.agent.artifact | requiredValidationsTargetThis |
| 84 | linter: artifact-required-validation-wiring（workflow・task から参照されない） | artifact-required-validation-wiring | invariant | foo.log.contracts.agent.dsl | requiredValidationsAreReferenced |
| 85 | linter: binding-completeness | binding-completeness | invariant | foo.log.contracts.agent.tool | commandSlotsAreBound |
| 86 | linter: binding-direction-match | binding-direction-match | invariant | foo.log.contracts.agent.tool | writeSlotsAreWritableByInvokers |
| 87 | linter: component-contract-binding | component-contract-binding | invariant | foo.log.contracts.agent.tool | componentSlotsAreBound |
| 88 | linter: config-path-consistency | config-path-consistency | invariant | foo.log.contracts.agent.tool | controlArtifactsHavePathPatterns |
| 89 | linter: deprecated-ownership-fields | deprecated-ownership-fields | invariant | foo.log.contracts.agent.artifact | deprecatedOwnershipFields |
| 90 | linter: artifact-editors-not-empty | artifact-editors-not-empty | invariant | foo.log.contracts.agent.artifact | editorsNotEmpty |
| 91 | linter: entity-guardrail-undefined（agent の guardrails） | entity-guardrail-undefined | Relation | foo.log.contracts.agent.agent | guardrails |
| 92 | linter: entity-no-guardrails | entity-no-guardrails | invariant | foo.log.contracts.agent.dsl | entitiesHaveGuardrails |
| 93 | linter: guardrail-orphaned | guardrail-orphaned | invariant | foo.log.contracts.agent.guardrail | isBound |
| 94 | linter: extension-declared-unused | extension-declared-unused | invariant | foo.log.contracts.agent.extension | isUsed |
| 95 | linter: extension-scope-mismatch | extension-scope-mismatch | invariant | foo.log.contracts.agent.extension-usage | inScope |
| 96 | linter: extension-undeclared-usage | extension-undeclared-usage | Relation | foo.log.contracts.agent.extension-usage | undeclaredInfo |
| 97 | linter: guardrail-policy-action-state-undefined | guardrail-policy-action-state-undefined | Relation | foo.log.contracts.agent.guardrail-policy | actionStates |
| 98 | linter: system-states-unused | system-states-unused | invariant | foo.log.contracts.agent.state | isReferenced |
| 99 | linter: guardrail-no-policy-rule | guardrail-no-policy-rule | invariant | foo.log.contracts.agent.guardrail | hasPolicyRule |
| 100 | linter: agent-key-casing | agent-key-casing | invariant | foo.log.contracts.agent.dsl | keysAreKebabCase |
| 101 | linter: task-key-casing | task-key-casing | invariant | foo.log.contracts.agent.dsl | keysAreKebabCase |
| 102 | linter: artifact-key-casing | artifact-key-casing | invariant | foo.log.contracts.agent.dsl | keysAreKebabCase |
| 103 | linter: tool-key-casing | tool-key-casing | invariant | foo.log.contracts.agent.dsl | keysAreKebabCase |
| 104 | linter: validation-key-casing | validation-key-casing | invariant | foo.log.contracts.agent.dsl | keysAreKebabCase |
| 105 | linter: handoff-type-key-casing | handoff-type-key-casing | invariant | foo.log.contracts.agent.dsl | keysAreKebabCase |
| 106 | linter: policy-key-casing | policy-key-casing | invariant | foo.log.contracts.agent.dsl | keysAreKebabCase |
| 107 | linter: memory-consistency（resumable で emits_memory_ref が無い） | memory-consistency | invariant | foo.log.contracts.agent.agent | resumableAgentEmitsMemoryRef |
| 108 | linter: memory-consistency（ref_required で resumable が無い） | memory-consistency | invariant | foo.log.contracts.agent.agent | memoryRefRequiresResumable |
| 109 | linter: merge-integrity | merge-integrity | invariant | foo.log.contracts.agent.dsl | workflowOrderHasNoDuplicates |
| 110 | linter: semantic-validation-phase-coverage | semantic-validation-phase-coverage | invariant | foo.log.contracts.agent.dsl | semanticValidationsInEarlyPhases |
| 111 | linter: slot-declaration-exists | slot-declaration-exists | invariant | foo.log.contracts.agent.tool | boundSlotsAreDeclared |
| 112 | linter: task-agent-binding（allowed_from の agent が invoke できない） | task-agent-binding | invariant | foo.log.contracts.agent.task | allowedFromAgentsCanInvokeTarget |
| 113 | linter: task-agent-binding（agent に task が無い） | task-agent-binding | invariant | foo.log.contracts.agent.agent | hasTask |
| 114 | linter: task-agent-binding（input_artifact を読めない） | task-agent-binding | invariant | foo.log.contracts.agent.task | inputArtifactsAreReadable |
| 115 | linter: task-agent-binding（result_handoff を返せない） | task-agent-binding | invariant | foo.log.contracts.agent.task | resultHandoffIsReturnable |
| 116 | linter: task-agent-binding（step の uses_tool を実行できない） | task-agent-binding | invariant | foo.log.contracts.agent.task | stepsToolsAreExecutableByTarget |
| 117 | linter: task-agent-binding（tool の invokable_by に target が無い） | task-agent-binding | invariant | foo.log.contracts.agent.task | stepsToolsAllowTarget |
| 118 | linter: task-agent-binding（step の produces を書けない） | task-agent-binding | invariant | foo.log.contracts.agent.task | stepsProduceWritableByTarget |
| 119 | linter: task-agent-binding（step の reads を読めない） | task-agent-binding | invariant | foo.log.contracts.agent.task | stepsReadReadableByTarget |
| 120 | linter: task-output-validation-completeness | task-output-validation-completeness | invariant | foo.log.contracts.agent.task | producedArtifactsAreValidated |
| 121 | linter: tool-commands（reads の artifact が無い） | tool-commands | Relation | foo.log.contracts.agent.tool-command | reads |
| 122 | linter: tool-commands（writes の artifact が無い） | tool-commands | Relation | foo.log.contracts.agent.tool-command | writes |
| 123 | linter: tool-commands（writes が output_artifacts に無い） | tool-commands | invariant | foo.log.contracts.agent.tool-command | writesAreOutputs |
| 124 | linter: tool-execution（tool の invokable_by に agent が無い） | tool-execution | invariant | foo.log.contracts.agent.agent | executableToolsAllowInvocation |
| 125 | linter: tool-execution（invokable_by の agent が実行できない） | tool-execution | invariant | foo.log.contracts.agent.tool | invokersCanExecute |
| 126 | linter: tool-execution（step の uses_tool を実行できない） | tool-execution | invariant | foo.log.contracts.agent.task | stepsToolsAreExecutableByTarget |
| 127 | linter: tool-execution（validation の tool を誰も実行できない） | tool-execution | invariant | foo.log.contracts.agent.validation | executorToolIsExecutable |
| 128 | linter: validation-coverage（artifact に validation が無い） | validation-coverage | invariant | foo.log.contracts.agent.artifact | hasValidation |
| 129 | linter: validation-coverage（code・config・schema に mechanical・schema の validation が無い） | validation-coverage | invariant | foo.log.contracts.agent.artifact | strictTypeHasMechanicalValidation |
| 130 | linter: validation-coverage（required_validations が空） | validation-coverage | invariant | foo.log.contracts.agent.artifact | requiredValidationsNotEmpty |
| 131 | linter: validation-coverage（blocking の validation が参照されない） | validation-coverage | invariant | foo.log.contracts.agent.validation | blockingIsReferenced |
| 132 | linter: validation-executor-no-context（can_perform_validations に無い） | validation-executor-no-context | invariant | foo.log.contracts.agent.agent | performedValidationsAreListed |
| 133 | linter: validation-executor-no-context（executor の tool が無い） | validation-executor-no-context | Relation | foo.log.contracts.agent.validation | executorToolDefined |
| 134 | linter: yaml-reserved-key-safety（on に routing_key が無い） | yaml-reserved-key-safety | invariant | foo.log.contracts.agent.workflow-step | decisionOnHasRoutingKey |
| 135 | linter: yaml-reserved-key-safety（branches の key が YAML 1.1 の予約語） | yaml-reserved-key-safety | invariant | foo.log.contracts.agent.workflow-step | branchKeysAreNotYamlBooleans |
| 136 | 追加: rules.<id>.paragraphs.<id>.target | reference-not-found | Relation | foo.log.contracts.agent.rule-paragraph | target |
| 137 | 追加: team_interface.exposes.rules[n] | reference-not-found | Relation | foo.log.contracts.agent.dsl | exposedRules |
| 138 | 追加: runtimes の無い DSL の agents.<id>.runtimes・規則と文書と段落の applies_to・rule_documents.<id>.names・段落の segments | runtime-undeclared | invariant | foo.log.contracts.agent.dsl | runtimeUndeclared |
| 139 | 追加: runtimes の有る DSL の agents.<id>（runtimes）・規則と文書と段落（applies_to） | runtime-missing | invariant | foo.log.contracts.agent.dsl | runtimeMissing |
| 140 | 追加: agents.<id>.runtimes[n]・規則と文書と段落の applies_to・rule_documents.<id>.names.<runtime> | runtime-unknown | invariant | foo.log.contracts.agent.dsl | runtimeUnknown |
| 141 | 追加: rules.<id>.paragraphs.<id>.applies_to・agents.<id>.rules[n].applies_to・tasks.<id>.rules[n].applies_to | runtime-scope-widened | invariant | foo.log.contracts.agent.dsl | runtimeScopeWidened |
| 142 | 追加: 同じ規則・target・order の段落の組（rules.<id>.paragraphs.<id>） | runtime-choice-missing | invariant | foo.log.contracts.agent.dsl | runtimeChoiceMissing |
| 143 | 追加: 同じ規則・target・order の段落の組（rules.<id>.paragraphs.<id>.applies_to） | runtime-choice-duplicate | invariant | foo.log.contracts.agent.dsl | runtimeChoiceDuplicate |
| 144 | 追加: 同じ規則・target・order の段落の組（rules.<id>.paragraphs.<id>.applies_to） | runtime-choice-mixed | invariant | foo.log.contracts.agent.dsl | runtimeChoiceMixed |
| 145 | 追加: rules.<id>.paragraphs.<id>.segments[n].document・segments[n].choice | runtime-reference-out-of-scope | invariant | foo.log.contracts.agent.dsl | runtimeReferenceOutOfScope |

## 移した先の集計

| 移した先 | 件数 |
| --- | ---: |
| Schema | 4 |
| Relation | 61 |
| invariant | 78 |
| compose | 2 |
| 計 | 145 |

- compose の 2 件（no 6・7。旧い名前 `x-extensions`・`x-extensions-strict` の読み替えと警告）は、contracts/ssot.config.yaml の foo.log.contracts.agent.dsl の binding の `compose.rename` が宣言する（「名前」は旧い名前の位置 `from`）。旧い名前は、合成した文書を検査する時に新しい名前として読み、読み替えた member ごとに warning を報告する（位置は文書に書かれた旧い名前の位置）。
- 1 つの判定を別の code でも出す規則（no 82・91・95・114・115・126）は、判定する宣言の `x-diagnostics` に、その code の項目がある。
