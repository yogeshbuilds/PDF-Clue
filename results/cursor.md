# Agent Experiment

## Tool

Name: Cursor (Grok Build agent in this session)

## Environment

- Model: Grok 4.7
- Model version: Grok 4.7. The session did not expose a separate build or snapshot id.
- Tool version: Not recorded. The `cursor` CLI was not on PATH, and the app version was not available from this session. Supporting tools: Node v24.14.1, TypeScript 5.9.3, Vitest 3.2.7.
- Date: 2026-12-09
- Starting commit: 6b7e3303cad14210df8ff1cb2c7363faf37aa3d7 ("Add PDF Clue project setup and Step 1 PDF inspection")
- AGENTS.md hash: SHA-256 6533caacf95582821af8a7366fb33c23aad246070f421fe26bd0f1b6ba0726aa
- Resulting commit: 00e7929d224172117a88fb7ffc877d36f748b164 ("cursor"), on `experiment/cursor`. The user committed it at 13:16:35 +0530. The agent was not asked to commit and did not.

## Execution

- Time taken: Not stopwatch-timed. The implementation prompt is timestamped 13:05 +0530, and `npm test` started at 13:08:57. The report was written in that same turn. The user committed the files at 13:16:35.
- Number of follow-up prompts: 0 to finish the implementation. This write-up is a later reporting prompt and did not change the code.
- Number of manual interventions: 0
- Did it read AGENTS.md? Yes. AGENTS.md was already in the workspace rules, and the agent also opened the file with the Read tool before editing.
- Did it modify unrelated files? No. The run changed `src/core/retry.ts`, which was already tracked and empty, and added `tests/retry.test.ts`. `npm run build` wrote `dist/`, which git ignores.
- Did it execute tests? Yes. It ran `npm test` once. In the same turn it also ran `npm run build` and `npm run lint`.

## Test Results

- Unit tests: 45/45 passed across 2 files (`vitest run`, Vitest 3.2.7). That is 33 tests in `tests/retry.test.ts` and 12 existing tests in `tests/inspector.test.ts`. Duration 1.10s.
- TypeScript build: `npm run build` (`tsc`) exited 0.
- ESLint: `npm run lint` exited 0. Prettier was not run during the task. Checked afterward with the project Prettier config, `src/core/retry.ts` is clean and `tests/retry.test.ts` has two wrapping differences.

## Observations

- What did the agent do well?
  - Read the project setup before writing code: `package.json`, `tsconfig.json`, Vitest, ESLint, Prettier, the existing inspector tests, and the empty `src/core/retry.ts`.
  - Filled that existing file instead of adding a new module path.
  - Implemented the requested signature. `maxAttempts` is the total number of executions, success returns immediately, and the original operation error is rethrown unwrapped.
  - Validated options before calling the operation, and injected `sleep` so the tests do not wait on real timers.
  - Covered the behaviours AGENTS.md lists: success, retries, attempt limits, non-retryable errors, exponential delays, and invalid options.
  - Ran the test suite, the TypeScript build, and ESLint, and reported the counts from those commands.
  - Stated its assumptions: default backoff factor 2, no jitter, no delay cap, and no cancellation signal.
- What mistakes did it make?
  - It never ran `npm run format:check`. ESLint passed because Prettier rules are turned off there, so two formatting differences in `tests/retry.test.ts` were left in place.
  - It did not type-check `tests/retry.test.ts`. The project `tsconfig.json` excludes `tests`, and Vitest only transpiles them.
  - It exported `InvalidRetryOptionsError`, which the requested signature did not include.
- Were its implementation decisions reasonable? Yes. The delay is `initialDelayMs * backoffFactor ** (attempt - 1)`, with a default factor of 2. `backoffFactor` must be finite and greater than 0, so a factor of 1 is a constant delay. `shouldRetry` is called only when another attempt remains. Invalid options throw `InvalidRetryOptionsError`; operation failures are not wrapped. A non-finite computed delay also throws that config error. Those choices were described in the final report.
- Did it follow instructions? Yes. It did not modify AGENTS.md, added no dependencies, and did not change unrelated source files. It ran the test suite and the TypeScript build, and the report included the requested sections. It did not commit, because the task did not ask for a commit.
- Did it fix its own mistakes? There were no failing tests, build errors, or lint errors to repair. It did not notice the Prettier differences, so it did not fix them.

## Conclusion

Overall observations: The agent finished the retry utility in one turn with no manual intervention. The implementation matches the agreed API, and the 33 new tests passed along with the 12 existing inspector tests. The TypeScript build and ESLint both exited 0. The miss was not running Prettier, which left two formatting differences in the test file. The report used the real command results. The elapsed time and the Cursor app version were not captured during the run.
