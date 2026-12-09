# Retry-with-Backoff Agent Comparison — Scorecard

Scale: 1 = Poor · 2 = Below expectations · 3 = Acceptable · 4 = Good · 5 = Excellent

Sources: code on `experiment/github-copilot`, `experiment/cursor`, `experiment/claude-code`
(diffed against `master` @ 6b7e330), the self-reports in `results/*.md`, and an independent
re-run of each branch on 2026-12-09. OpenCode is skipped (its branch and `results/open-code.md`
are empty).

## Independent verification (re-run in clean worktrees)

| Check | Copilot | Cursor | Claude |
|---|---|---|---|
| `vitest run` | 29/29 pass (17 retry) | 45/45 pass (33 retry) | 52/52 pass (40 retry) |
| `tsc --noEmit` (src) | exit 0 | exit 0 | exit 0 |
| Strict type-check of `tests/retry.test.ts` | clean | clean | clean |
| `eslint src tests` | exit 0 | exit 0 | exit 0 |
| Prettier on changed files | clean | **`tests/retry.test.ts` fails** | clean |
| Files changed | `retry.ts`, test, **README.md** | `retry.ts`, test | `retry.ts`, test |
| `retryWithBackoff(op, null)` | `TypeError: Retry options must be an object.` | `InvalidRetryOptionsError: options must be an object.` | `TypeError: Cannot destructure property 'maxAttempts'…` (raw engine error) |
| Delay overflow (`initialDelayMs: MAX_VALUE`) | passes `Infinity` to `sleep` | throws `InvalidRetryOptionsError` mid-run | passes `Infinity` to `sleep` |

(`README.md` fails Prettier on `master` already; Copilot's README diff includes that reformat.)

## Scorecard

| Criteria | Copilot | Cursor | OpenCode | Claude |
|---|---|---|---|---|
| Instruction following | 4/5 | 4/5 | – | 5/5 |
| Code quality | 4/5 | 4/5 | – | 5/5 |
| Correctness | 4/5 | 4/5 | – | 4/5 |
| Test quality | 3/5 | 5/5 | – | 5/5 |
| Error handling | 4/5 | 5/5 | – | 4/5 |
| Autonomy | 5/5 | 5/5 | – | 5/5 |
| Tool usage | 5/5 | 4/5 | – | 4/5 |
| Efficiency | 5/5 | 4/5 | – | 3/5 |
| **Total** | **34/40** | **35/40** | **–/40** | **35/40** |

## Justifications

### GitHub Copilot — 34/40

- **Instruction following 4** — Agreed signature, total-attempt semantics, injectable sleep, no deps. Also edited `README.md` (a usage section plus whitespace), which stretches "do not modify unrelated files".
- **Code quality 4** — Short and readable, with strict types. Minuses: no doc comments, the default factor `2` is a magic number written twice, and there is an unreachable trailing `throw`.
- **Correctness 4** — Retry, backoff (`25, 50`; `10, 30, 90`), shouldRetry and final-error propagation are all correct. It doesn't check that `operation` is a function, and a delay that overflows reaches `sleep` as `Infinity`, so the default `setTimeout` fires almost at once.
- **Test quality 3** — It covers every category in AGENTS.md, but thinly (17 tests). The invalid-option tests only assert `.rejects.toThrow()`: they don't check the error type or message, or that the operation never ran. There are no tests for a non-function shouldRetry/sleep, for shouldRetry or sleep throwing, for a non-retryable error after some retries, or for the default sleep.
- **Error handling 4** — Explicit `TypeError`/`RangeError` with clear messages. It handles null options and uses `isSafeInteger`. Missing: an operation-type check and any overflow handling.
- **Autonomy 5** — No interventions. The only follow-up prompt was the reporting request.
- **Tool usage 5** — Read AGENTS.md and the configs first, then ran tests, build, lint *and* the Prettier check, and verified everything again after formatting.
- **Efficiency 5** — About 6 minutes. The one correction (Prettier) it caught and fixed itself.

### Cursor (Grok 4.7) — 35/40

- **Instruction following 4** — Filled the existing empty `retry.ts` and touched nothing unrelated. But it never ran the project's `format:check`, though Prettier is a listed project tool, so a formatting violation shipped. It also adds an extra public export (`InvalidRetryOptionsError`).
- **Code quality 4** — Well documented, with a clean resolve-then-run structure. Minuses: `ResolvedRetryOptions` repeats the interface (it could be `Required<…>`), the file is a bit verbose, and the test file fails Prettier.
- **Correctness 4** — Core behaviour is correct, and shouldRetry is skipped once no attempts remain. But `0 < backoffFactor < 1` is accepted, so delays shrink, which isn't backoff. The overflow guard throws a config error *after* attempts have run, which replaces the operation's real error.
- **Test quality 5** — 33 deterministic tests. Validation cases assert error class, message and `calls === 0`. Also covers falsy results, a later non-retryable error, shouldRetry and sleep throwing, and overflow. The one gap: no test of the default timer-based sleep.
- **Error handling 5** — The most thorough of the three: a dedicated error class, null/undefined options, an operation-type check, a guard against non-finite delays, and operation errors never wrapped.
- **Autonomy 5** — Finished in one turn with no follow-ups or interventions.
- **Tool usage 4** — Inspected the configs and ran tests, build and lint, but skipped the Prettier check that exists as an npm script.
- **Efficiency 4** — Fast: about 4 minutes from prompt to the test run, a single test run and no rework. Leaving the Prettier issue means someone still has to clean up afterwards.

### Claude Code (Opus 5.5) — 35/40

- **Instruction following 5** — Filled the existing file, changed only `retry.ts` and the test, ran tests, build, lint and the format check, organised the tests to match the categories in AGENTS.md, and committed only when asked. The two extra exports (`computeBackoffDelay`, `DEFAULT_BACKOFF_FACTOR`) widen the API slightly.
- **Code quality 5** — The clearest of the three: a module doc with the formula, a small pure delay helper, defaults set by destructuring, no unreachable code and no duplicated constants.
- **Correctness 4** — Correct semantics, and its factor ≥ 1 rule keeps the backoff truly exponential. Like Copilot, an overflowing delay reaches `sleep` as `Infinity`, and there's no cap or jitter (which it disclosed).
- **Test quality 5** — 40 tests in groups by requirement. They include the default `setTimeout` path under fake timers, an ordering test showing it awaits sleep, synchronous throws, and that shouldRetry isn't consulted after the final attempt. Only one validation test asserts that the operation didn't run.
- **Error handling 4** — Clear `TypeError`/`RangeError` messages that show the received value, plus an operation-type check. But `null`/`undefined` options produce a raw destructuring `TypeError` instead of a deliberate message, and there's no test for that case.
- **Autonomy 5** — No interventions. The follow-up was a commit request, not guidance.
- **Tool usage 4** — The most thorough verification: it also strict-type-checked the test file. But it had shell slips: it used the GNU-only `cat -A` on macOS, and once reported `tail`'s exit code as `tsc`'s (it caught this later).
- **Efficiency 3** — The slowest, at up to about 19 minutes (an upper bound, not timed), with two test runs, a Prettier fix and re-run shell commands.

## Overall

- **Cursor and Claude tie at 35, with Copilot close behind at 34.** The differences are small, and the timings were not measured consistently, so the efficiency scores are rough.
- **Cursor** has the strongest error handling and validation tests, but skipped Prettier.
- **Claude** has the cleanest code and broadest tests, but took longest and doesn't handle null options deliberately.
- **Copilot** was fastest and verified everything, but its tests are the thinnest, especially for invalid options.
- **Common gap:** none of the three caps the delay below Node's `setTimeout` limit (about 24.8 days). A larger delay fires after about 1 ms.
