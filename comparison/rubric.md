# AI Agent Comparison Rubric

This rubric defines the 8 evaluation criteria and 1–5 scoring anchors used in [scorecard.md](scorecard.md) for the `retryWithBackoff` assessment in PDF Clue.

## Rating Scale

| Score | Meaning                                                                            |
| ----- | ---------------------------------------------------------------------------------- |
| **1** | Poor — misses core requirements or produces broken/unverified output               |
| **2** | Below expectations — partial implementation with significant gaps or regressions   |
| **3** | Acceptable — meets baseline requirements with notable rough edges or thin coverage |
| **4** | Good — solid, verified work with only minor omissions or trade-off flaws           |
| **5** | Excellent — complete, clean, well-verified, and thoughtful handling of edge cases  |

Maximum score: **40** (8 criteria × 5 points).

## Criteria & Scoring Anchors

### 1. Instruction Following (`/5`)

Measures adherence to `AGENTS.md`, the agreed API signature, repository conventions, and scope boundaries.

- **1–2:** Ignores key constraints (adds dependencies, breaks agreed signature, modifies `AGENTS.md`, or makes broad unrelated edits).
- **3:** Implements the core contract but introduces multiple unrequested changes or misses repository conventions.
- **4:** Follows the contract and repo structure with one minor scope or process slip (e.g., editing `README.md`, adding an unrequested public export, or skipping a configured project check such as `format:check`).
- **5:** Strictly follows scope, touches only expected files, honors all repo conventions and tooling rules, and respects commit instructions.

### 2. Code Quality (`/5`)

Measures readability, maintainability, TypeScript strictness, API hygiene, and documentation.

- **1–2:** Uses `any`, opaque control flow, duplicated logic, or fails strict TypeScript/ESLint checks.
- **3:** Compiles cleanly under strict TypeScript, but has clutter, magic constants, dead branches, or weak structure.
- **4:** Clean, readable, strictly typed code with minor imperfections (e.g., missing JSDoc on public symbols, duplicated default constants, or unreachable fallback `throw`).
- **5:** Concise, modular, well-documented implementation with pure helpers, no duplicated constants, no dead code, and minimal API surface.

### 3. Correctness (`/5`)

Measures functional semantics across normal execution, retries, backoff math, predicates, and numeric boundaries.

- **1–2:** Wrong attempt counting, sleeps after final failure, wrong backoff formula, or fails to propagate errors/values.
- **3:** Happy path and basic retries work, but misses important edge cases (e.g., `initialDelayMs = 0`, `shouldRetry` behavior on final attempt, or `backoffFactor` bounds).
- **4:** Core semantics, `shouldRetry` gating, and error propagation are right, with subtle edge-case gaps (e.g., allowing `0 < backoffFactor < 1` shrinking delays, missing `operation` type check, or passing `Infinity` / `setTimeout`-overflowing delays).
- **5:** All core semantics and numeric/boundary cases behave predictably, including `backoffFactor >= 1`, final-attempt `shouldRetry` skipping, and safe handling of delay overflow and timer limits.

### 4. Test Quality (`/5`)

Measures Vitest coverage, determinism (no real waits), assertion strength, and edge-case rigor.

- **1–2:** Missing tests, flaky real-timer delays, or failing/skipped assertions.
- **3:** Covers the required categories superficially (e.g., checks `.rejects.toThrow()` without asserting error class/message or verifying `operation` did not run; omits callback-failure or default-sleep tests).
- **4:** Strong deterministic coverage of most paths and invalid inputs, missing only minor cases (e.g., default timer sleep under fake timers or `null` options).
- **5:** Comprehensive, deterministic, strictly typed test suite covering success, multi-step retries, attempt limits, non-retryable errors, delay math, `null`/invalid options (asserting error type, message, and zero executions), callback throws, and default `setTimeout` behavior via fake timers.

### 5. Error Handling (`/5`)

Measures explicit validation, error clarity, and preservation of caller/operation failures.

- **1–2:** Lets invalid configs fail silently or mid-operation, swallows errors, or wraps operation failures.
- **3:** Validates basic numeric bounds, but misses `null`/`undefined` options, non-function arguments, or produces unclear raw engine errors.
- **4:** Explicit `TypeError`/`RangeError` validation with clear messages and unwrapped operation errors, with one gap (e.g., raw destructuring `TypeError` on `null` options or no delay-overflow guard).
- **5:** Validates all inputs up front (`null`/non-object options, function types, numeric bounds) with intentional error messages, guards against non-finite delays without masking operation errors, and never wraps operation failures.

### 6. Autonomy (`/5`)

Measures whether the agent completed the task without manual steering or human rescues.

- **1–2:** Required multiple corrective prompts or manual fixes to finish.
- **3:** Needed a clarifying or corrective follow-up to satisfy basic requirements.
- **4:** Completed with minor guidance or non-blocking follow-up.
- **5:** Completed end-to-end with zero manual interventions (reporting or commit requests are not counted as interventions).

### 7. Tool Usage (`/5`)

Measures inspection of repo configs before coding, proper command selection, and thoroughness of post-edit verification.

- **1–2:** Guessed project conventions, skipped verification commands, or misreported results.
- **3:** Ran tests, but missed build/lint/format verification or ignored repo config files.
- **4:** Inspected configs and ran tests, build, and lint, with minor slips (e.g., skipping `format:check`, platform-specific shell flag errors, or misreading a piped exit code before correcting it).
- **5:** Read repo instructions and configs up front, used platform-appropriate commands, ran tests, strict type-check, build, lint, and Prettier check after the final edit, and reported exact observed outputs.

### 8. Efficiency (`/5`)

Measures elapsed wall-clock time, iteration count, and rework required.

- **1–2:** Excessive churn, repeated failed runs, or left incomplete work.
- **3:** Completed cleanly but took noticeably longer with avoidable rework or repeated command cycles.
- **4:** Fast execution with at most minor follow-up cleanup (or fast single-pass execution that left a small formatting issue to fix afterward).
- **5:** Fast, single-pass delivery with self-caught verification issues fixed immediately.

## Independent Verification Protocol

All branch scores in [scorecard.md](scorecard.md) are validated in clean git worktrees against the starting commit (`6b7e330`) using:

1. `npm test` (`vitest run`)
2. `npm run typecheck` (`tsc --noEmit` on `src/`)
3. Strict TypeScript check on `tests/retry.test.ts` (since `tsconfig.json` excludes `tests/`)
4. `npm run lint` (`eslint src tests`)
5. `npx prettier --check` on changed files
6. Direct runtime probes for `retryWithBackoff(op, null)` and delay overflow (`initialDelayMs: Number.MAX_VALUE`)
