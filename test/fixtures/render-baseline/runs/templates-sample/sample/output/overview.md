# Development Team

## Phases

1. **design**
1. **implement**

## Agent Roster

| Agent | Role | Purpose |
|-------|------|---------|
| architect | Architect | Design system architecture and delegate tasks to implementer and tester |
| implementer | Implementer | Implement features based on specifications |
| tester | Tester | Write and run tests to verify implementation correctness |

## Artifacts

| ID | Type | Owner | Description |
|----|------|-------|-------------|
| spec-doc | document |  | Feature specification document |
| codebase | code |  | Application source code |
| test-suite | code |  | Test code and test results |

## Tools

| ID | Kind | Description |
|----|------|-------------|
| code-editor | editor | Code editing and file manipulation tool |
| test-runner | cli | Test execution framework |

## Handoff Types

| Kind | Version | Description |
|------|---------|-------------|
| task-delegation | v1 | Delegate a task to another agent |
| implementation-result | v1 | Report the result of an implementation task |
| test-result | v1 | Report test execution results |
