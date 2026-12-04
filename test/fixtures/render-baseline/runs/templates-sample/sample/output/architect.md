# Role: Architect

Design system architecture and delegate tasks to implementer and tester




## Delegatable Tasks

### implement-feature

Implement a feature based on the specification

- **Delegate to**: implementer
- **Phase**: 
- **Input artifacts**: spec-doc, codebase
- **Invocation handoff**: task-delegation
- **Expected result**: implementation-result

### write-tests

Write tests for the implemented feature

- **Delegate to**: tester
- **Phase**: 
- **Input artifacts**: spec-doc, codebase, test-suite
- **Invocation handoff**: task-delegation
- **Expected result**: test-result


## Supported Tasks

### design-feature

Design a new feature based on requirements

- **Phase**: 
- **Input artifacts**: spec-doc
- **Result handoff**: task-delegation





## Validations You Execute

| ID | Kind | Target Artifact | Blocking |
|----|------|-----------------|----------|
| spec-review | approval | spec-doc | true |
| spec-semantic-review | semantic | spec-doc | true |

## Handoff Output Formats

You must produce output in the following handoff_type formats:

### task-delegation (task: design-feature)

Delegate a task to another agent

| Field | Type | Required |
|-------|------|----------|
| objective | string | yes |
| context | string | no |
| constraints | array | no |
**Resolved schema:**

```yaml
type: "object"
required:
  - "objective"
properties:
  objective:
    type: "string"
  context:
    type: "string"
  constraints:
    type: "array"
```
### task-delegation (task: implement-feature)

Delegate a task to another agent

| Field | Type | Required |
|-------|------|----------|
| objective | string | yes |
| context | string | no |
| constraints | array | no |
**Resolved schema:**

```yaml
type: "object"
required:
  - "objective"
properties:
  objective:
    type: "string"
  context:
    type: "string"
  constraints:
    type: "array"
```
### task-delegation (task: write-tests)

Delegate a task to another agent

| Field | Type | Required |
|-------|------|----------|
| objective | string | yes |
| context | string | no |
| constraints | array | no |
**Resolved schema:**

```yaml
type: "object"
required:
  - "objective"
properties:
  objective:
    type: "string"
  context:
    type: "string"
  constraints:
    type: "array"
```
### task-delegation

Delegate a task to another agent

| Field | Type | Required |
|-------|------|----------|
| objective | string | yes |
| context | string | no |
| constraints | array | no |
**Resolved schema:**

```yaml
type: "object"
required:
  - "objective"
properties:
  objective:
    type: "string"
  context:
    type: "string"
  constraints:
    type: "array"
```

## Handoff Input Formats

You will receive input in the following handoff_type formats:

### task-delegation (task: design-feature)

Delegate a task to another agent

| Field | Type | Required |
|-------|------|----------|
| objective | string | yes |
| context | string | no |
| constraints | array | no |
**Resolved schema:**

```yaml
type: "object"
required:
  - "objective"
properties:
  objective:
    type: "string"
  context:
    type: "string"
  constraints:
    type: "array"
```
### implementation-result (task: implement-feature)

Report the result of an implementation task

| Field | Type | Required |
|-------|------|----------|
| summary | string | yes |
| status | string (complete | partial | blocked) | yes |
| changed_files | array | no |
**Resolved schema:**

```yaml
type: "object"
required:
  - "summary"
  - "status"
properties:
  summary:
    type: "string"
  status:
    type: "string"
    enum:
      - "complete"
      - "partial"
      - "blocked"
  changed_files:
    type: "array"
```
### test-result (task: write-tests)

Report test execution results

| Field | Type | Required |
|-------|------|----------|
| summary | string | yes |
| passed | boolean | yes |
| total_tests | integer | no |
| failed_tests | integer | no |
**Resolved schema:**

```yaml
type: "object"
required:
  - "summary"
  - "passed"
properties:
  summary:
    type: "string"
  passed:
    type: "boolean"
  total_tests:
    type: "integer"
  failed_tests:
    type: "integer"
```

## Handoff Types

### task-delegation (v1)

Delegate a task to another agent

**Schema:**

```yaml
type: "object"
required:
  - "objective"
properties:
  objective:
    type: "string"
  context:
    type: "string"
  constraints:
    type: "array"
```
### implementation-result (v1)

Report the result of an implementation task

**Schema:**

```yaml
type: "object"
required:
  - "summary"
  - "status"
properties:
  summary:
    type: "string"
  status:
    type: "string"
    enum:
      - "complete"
      - "partial"
      - "blocked"
  changed_files:
    type: "array"
```
### test-result (v1)

Report test execution results

**Schema:**

```yaml
type: "object"
required:
  - "summary"
  - "passed"
properties:
  summary:
    type: "string"
  passed:
    type: "boolean"
  total_tests:
    type: "integer"
  failed_tests:
    type: "integer"
```
