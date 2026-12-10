# AGENTS.md

## Project Context

PDF Clue is a local TypeScript CLI utility (`pdf-clue`) for inspecting local password-protected PDFs, validating remembered password clues, estimating search space, and managing bounded recovery sessions.

### Repository Layout

- `src/cli/index.ts` — Commander CLI entrypoint (`pdf-clue inspect`)
- `src/cli/commands.ts` — CLI output formatting and exit-code handling with injectable `CliIo` and `PdfAdapter`
- `src/core/inspector.ts` — PDF inspection orchestration (`inspectPdf`)
- `src/core/retry.ts` — Reusable exponential-backoff retry helper (`retryWithBackoff`)
- `src/pdf/adapter.ts` — `PdfJsAdapter` implementing `PdfAdapter` via `pdfjs-dist`
- `src/types.ts` — Shared domain interfaces and error/status unions
- `tests/` — Vitest unit and integration tests (with `pdfkit` fixture helpers in `tests/helpers/pdf-fixtures.ts`)
- `examples/clues.example.json` — Sample clue configuration
- `comparison/` and `results/` — Agent evaluation artifacts; do not modify unless explicitly requested

## Technology & Toolchain

- **Runtime:** Node.js `>=20.0.0`, ESM (`"type": "module"`)
- **Language:** TypeScript (`module: "NodeNext"`, `moduleResolution: "NodeNext"`)
- **Testing:** Vitest (`vitest run`)
- **Linting & Formatting:** ESLint (`typescript-eslint` + `eslint-config-prettier`) and Prettier

### TypeScript & ESM Rules

- Enable and satisfy all strict compiler flags in `tsconfig.json` (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitReturns`, `noFallthroughCasesInSwitch`).
- Use explicit `.js` extensions on all relative imports in `src/` and `tests/` (required by `NodeNext`).
- Note that `tsconfig.json` excludes `tests/`. Verify test files against strict TypeScript rules as well rather than relying solely on Vitest's transpiler.

## Coding & Error-Handling Standards

- Never use `any`; type unknown catch values and external payloads as `unknown` and narrow explicitly.
- Do not add runtime or dev dependencies unless explicitly requested.
- Use `async/await` and release external resources (such as `pdfDoc.destroy()` and `loadingTask.destroy()`) in `finally` blocks.
- Keep `src/core/` modules pure and testable via dependency injection (`PdfAdapter`, `CliIo`, `sleep`).
- Validate public function arguments and options objects up front before executing side-effecting operations—including explicit `null`/`undefined` checks and callback type checks—so callers receive intentional `TypeError` or `RangeError` errors rather than raw destructuring failures.
- Preserve domain/operation errors unwrapped when propagating failures; do not replace an operation failure with a configuration error mid-run.
- Keep public API surfaces minimal; avoid exporting internal helpers or custom error classes unless required by the contract.
- Do not modify unrelated files (including `README.md`, existing fixtures, or `comparison/`/`results/`).

## Module Contract: `src/core/retry.ts`

When implementing or refactoring `retryWithBackoff`:

- Keep the agreed generic signature `retryWithBackoff<T>(operation: () => Promise<T>, options: RetryOptions): Promise<T>`.
- `maxAttempts` must be an integer `>= 1` and counts **total** executions of `operation` (initial attempt + retries).
- `initialDelayMs` must be a finite number `>= 0`.
- `backoffFactor` defaults to `2` and must be a finite number `>= 1` (disallowing shrinking delays).
- For retry `n` (1-based after failure `n`), compute `initialDelayMs * backoffFactor ** (n - 1)`.
- Do not invoke `shouldRetry` when no attempts remain, and do not sleep after the final attempt or when `shouldRetry(error)` returns `false`.
- Handle non-finite or overflowing delays (including Node `setTimeout`'s 32-bit signed limit of `2_147_483_647` ms) explicitly up front or via an explicit cap rather than silently passing `Infinity` to `setTimeout` (which fires after ~1 ms).
- Allow `sleep` to be injected for deterministic testing.

## Testing Guidelines

- Use Vitest (`npm test`).
- Never introduce real timer waits in unit tests; inject a `sleep` stub or use `vi.useFakeTimers()` when verifying the default timer path.
- Cover all core behaviors and edge cases:
  - Immediate success without sleeping or calling `shouldRetry`
  - Retry sequence and ordering (verifying `sleep` is awaited before the next attempt)
  - Exponential delay calculations (default and custom `backoffFactor`, `initialDelayMs: 0`)
  - Maximum attempt exhaustion propagating the final error unwrapped
  - Non-retryable errors (`shouldRetry` returning `false`, including after earlier retries, and skipping `shouldRetry` on the final attempt)
  - Invalid configurations (`null`/`undefined` options, non-function `operation`/`shouldRetry`/`sleep`, invalid `maxAttempts`/`initialDelayMs`/`backoffFactor`), asserting both error type/message and that `operation` never executed
  - Delay overflow / timer-limit edge cases and errors thrown by `shouldRetry` or `sleep`
- Clean up temporary fixture directories in `afterAll` (follow `tests/helpers/pdf-fixtures.ts`).

## Verification & Completion Criteria

Before reporting completion, run all checks after your final edit:

1. `npm test`
2. `npm run typecheck` and `npm run build`
3. `npm run lint`
4. `npx prettier --check` on every modified/added file (and `npm run format:check` to check repo-wide status)

Do not claim any check passed unless you ran it after your final edit. Summarize modified files, exact test/command outcomes, design choices, and any known limitations.
