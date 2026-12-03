# Guardrail Coverage — Development Team

## Guardrail Coverage Matrix

| Guardrail | Severity | Action | Agents | Tasks | Workflows | Tools | Artifacts | Trigger | Override | Escalation |
|-----------|----------|--------|--------|-------|-----------|-------|-----------|---------|----------|------------|
| no-force-push | critical | block | — | — | — | code-editor | — | command_regex | no | — |
| no-rebase | critical | block | — | — | — | code-editor | — | command_regex | no | — |
| english-only-code | warning | warn | — | — | — | — | codebase | content_regex | yes | — |
| test-before-commit | mandatory | warn | — | — | — | test-runner | — | command_regex | no | — |

## Task × Guardrail Matrix

| Task | no-force-push | no-rebase | english-only-code | test-before-commit |
|------|------|------|------|------|
| design-feature | block | block | warn | warn |
| implement-feature | block | block | warn | warn |
| write-tests | block | block | warn | warn |


## Guardrail Definitions

| ID | Description | Tags | Rationale |
|----|-------------|------|-----------|
| no-force-push | Force push to protected branches is forbidden | branch-protection, safety | Force push destroys commit history and breaks collaborator state |
| no-rebase | Rebase is prohibited | branch-protection, safety | Rebase rewrites history; use merge instead |
| english-only-code | Source code must not contain Japanese characters | quality, i18n | English-only development artifacts policy |
| test-before-commit | All tests must pass before committing | quality, testing | Local verification before CI push |
