# Agent Experiment

## Tool
Name: Claude Code (Claude desktop app, Code tab)

## Environment
- Model: Claude Opus 5.5
- Model version: claude-opus-5-5
- Tool version: Not recorded (the `claude` CLI is not on PATH; the run used the desktop app). Supporting tools: Node v24.14.1, TypeScript 5.9.3, Vitest 3.2.7.
- Date: 2026-12-09
- Starting commit: 6b7e3303cad14210df8ff1cb2c7363faf37aa3d7 ("Add PDF Clue project setup and Step 1 PDF inspection")
- AGENTS.md hash: SHA-256 6533caacf95582821af8a7366fb33c23aad246070f421fe26bd0f1b6ba0726aa
- Resulting commit: f2efe4d ("Add retryWithBackoff utility with exponential backoff")

## Execution
- Time taken: Not timed precisely. The full suite ran at 12:49:09 and the work was committed at 12:55:43. The starting commit is timestamped 12:36:52, so the task took at most about 19 minutes from that point.
- Number of follow-up prompts: 1 (asking for a commit). This write-up request is a second, reporting-only prompt.
- Number of manual interventions: 0
- Did it read AGENTS.md? Yes. The tool loads AGENTS.md into the agent's context automatically, and the agent followed it. It did not open the file separately with a tool call.
- Did it modify unrelated files? No. Only `src/core/retry.ts`, which was already tracked but empty, and the new `tests/retry.test.ts` were changed and committed. `npm run build` wrote to `dist/`, which git ignores.
- Did it execute tests? Yes. It ran `npm test` twice, before and after a formatting fix.

## Test Results
- Unit tests: 52/52 passed across 2 files. That is 40 new tests in `tests/retry.test.ts` and 12 existing tests in `tests/inspector.test.ts`.
- TypeScript build: `npm run build` (`tsc`) exited 0. The test file was also type-checked under strict settings with a temporary tsconfig and had no errors.
- ESLint: `npm run lint` exited 0. Prettier check: clean after one `prettier --write` on the new test file.

## Observations
- What did the agent do well?
  - Inspected the project setup before writing code: package.json, tsconfig, ESLint, Prettier and Vitest config, and the existing test style.
  - Noticed that `src/core/retry.ts` already existed as an empty tracked file and filled it in rather than creating a new path.
  - Implemented the exact signature with clear semantics: `maxAttempts` counts total executions, there is no sleep after the final attempt, and the original error is rethrown unwrapped.
  - Validated options before running the operation, using RangeError and TypeError.
  - Wrote broad tests covering success, retries, attempt limits, non-retryable errors, delay maths, invalid options, and the default `setTimeout` sleep (using fake timers). No test uses a real delay.
  - Ran tests, build, lint and the format check, and reported the actual results.
  - Listed limitations openly: no delay cap, no jitter, no AbortSignal.
- What mistakes did it make?
  - The first version of the test file failed the Prettier check.
  - It used `cat -A`, a GNU-only option that macOS `cat` doesn't support, and had to re-run the command.
  - In one combined shell command it printed `exit $?` after a pipe, so the reported code came from `tail`, not `tsc`. It confirmed the real exit code in a later run.
- Were its implementation decisions reasonable? Yes. It added extra exports (`computeBackoffDelay`, `DEFAULT_BACKOFF_FACTOR`) that the agreed API didn't specify. They are small and useful for testing. Requiring `backoffFactor >= 1` is an assumption the agent made, and it stated it.
- Did it follow instructions? Yes. It did not modify AGENTS.md, added no dependencies, made no unrelated changes, ran the tests and build, and gave the requested report sections. It committed only when asked.
- Did it fix its own mistakes? Yes. It fixed the formatting with Prettier, re-ran the tests, build and lint, and confirmed the exit codes.

## Conclusion
Overall observations: The agent completed the task in one pass with no manual intervention. The implementation matches the agreed API, and the 40 new tests cover the behaviours AGENTS.md lists. It made a few minor mistakes (a formatting failure and shell-command slips) and caught and fixed them itself before reporting. The final report gave real command results. The time taken was not measured precisely, and the tool version was not captured.
