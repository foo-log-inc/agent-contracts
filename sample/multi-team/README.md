# Multi-Team Example

This example demonstrates both **multi-team DSL features** (`team_interface`, `imports`, `team_task`) and **multi-team configuration** (`teams`, `_defaults`).

## Files

- `config.yaml` — Multi-team configuration with `_defaults` and per-team DSL paths
- `backend-team.yaml` — Backend team DSL with a `team_interface` section
- `qa-consumer.yaml` — QA team DSL that imports the backend team's interface

## Usage

1. Generate the backend team's public interface:

```bash
agent-contracts generate interface -c config.yaml --team backend
```

2. Validate all teams:

```bash
agent-contracts validate -c config.yaml
```

3. Run full checks (including cross-team import verification):

```bash
agent-contracts check -c config.yaml
```

## How it works

1. The **backend team** declares a `team_interface` with accepted workflows and exposed artifacts
2. `generate interface --team backend` produces `backend-team-interface.yaml` containing only the public surface
3. The **QA team** imports the backend interface and uses `team_task` steps to delegate work
4. `check` verifies that all imported interface files exist on disk

## Rules of the teams

`rules-config.yaml` is a second configuration of this directory: the rules of the teams (top-level `rules` and `rule_documents`) and the document of each team's rules.

- `rules-config.yaml` — The teams `ops` and `sec`, and one render target that writes `out/<system id>/CLAUDE.md` for each team (`skip_empty`)
- `rules-base.yaml` — The common base: the document `claude-md` (`rule_documents`) and the rules that every team follows
- `ops-team.yaml` — Extends the base, adds a paragraph to the base rule `RULE-BASE-01` (only `paragraphs` under the same rule ID), adds its own rule, and exposes two rules in its `team_interface`
- `sec-team.yaml` — Extends the base and adds its own rule
- `templates/CLAUDE.md.hbs` — Selects the document `claude-md` with the helper `ruleDocuments` and writes its title and its paragraphs

```bash
agent-contracts generate templates -c rules-config.yaml              # out/ops-team/CLAUDE.md and out/sec-team/CLAUDE.md
agent-contracts generate templates -c rules-config.yaml --team ops   # out/ops-team/CLAUDE.md only
agent-contracts generate interface -c rules-config.yaml --team ops   # ops-team-interface.yaml with exposes.rules
```

Each team's document holds the title, then the paragraphs of the base and of the team in the ascending order of `order`. The output of `--team ops` is rendered from the DSL of ops and its `extends` only, so it holds no text of the rules of sec.

## Render targets of each team

`team-renders-config.yaml` gives each team its own render targets (`teams.<id>.renders`), with the DSLs of `rules-config.yaml`:

- `_defaults` renders the document of the rules of each team to `out/team-renders/<system id>/rules.md` (`templates/CLAUDE.md.hbs`)
- `ops` adds the navigation index of its DSL (`context: navigation_index`, `templates/navigation-index.md.hbs`)
- `sec` adds the list of its rules (`templates/rule-index.md.hbs`)

```bash
agent-contracts generate templates -c team-renders-config.yaml              # the renders of _defaults and of each team
agent-contracts generate templates -c team-renders-config.yaml --team ops   # the renders of _defaults and of ops only
agent-contracts check -c team-renders-config.yaml                           # no drift after the generation
```

A render target of ops is not rendered for sec, and the reverse. The top-level `renders` would be rendered only for a team that has no render targets (neither its own nor of `_defaults`).
