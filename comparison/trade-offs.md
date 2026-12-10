# Trade-Off Analysis: Repo Instructions, Tooling & `retryWithBackoff` Design

This document captures the technical and process trade-offs observed across PDF Clue's repository setup, the updated [AGENTS.md](../AGENTS.md), and the three completed `retryWithBackoff` implementations on `experiment/github-copilot` (`c361983`), `experiment/cursor` (`00e7929`), and `experiment/claude-code` (`f2efe4d`), as evaluated in [scorecard.md](scorecard.md).

---

## 1. Repository Instruction Design (`AGENTS.md`)

### Underspecified Guardrails vs. Over-Prescriptive Specs

The original `AGENTS.md` (48 lines on `6b7e330`) stated high-level goals ("Use strict TypeScript", "Handle errors explicitly", "Do not modify unrelated files") without specifying boundary semantics or exact verification commands. Comparing the three agent runs revealed exactly where underspecification caused divergence:

| Ambiguity in Original `AGENTS.md`                     | Resulting Divergence Across Agents                                                                | Resolution in Updated `AGENTS.md`                                                     |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `backoffFactor` lower bound unspecified               | Copilot & Claude required `>= 1`; Cursor allowed `> 0` (shrinking delays)                         | Explicitly require `backoffFactor >= 1`                                               |
| Error class for invalid options unspecified           | Copilot & Claude threw `TypeError`/`RangeError`; Cursor exported `InvalidRetryOptionsError`       | Standardize on `TypeError`/`RangeError` and minimal exports                           |
| Prettier not explicitly listed in Completion Criteria | Cursor ran `test`, `build`, and `lint` only, shipping a Prettier failure in `tests/retry.test.ts` | Mandate `npx prettier --check` on modified files                                      |
| `tsconfig.json` excludes `tests/`                     | Only Claude type-checked `tests/retry.test.ts` under strict TS                                    | Explicitly call out that `npm run typecheck` covers `src/` only                       |
| Scope of "unrelated files"                            | Copilot edited `README.md` to add usage docs                                                      | Explicitly list `README.md`, `comparison/`, and `results/` as off-limits unless asked |

**Trade-off:** Making `AGENTS.md` more explicit reduces variance and eliminates known edge-case bugs, at the cost of a slightly longer prompt context (~95 lines vs. 48 lines) and tighter coupling to `src/core/retry.ts`. To keep the file maintainable as PDF Clue grows beyond `inspect` and `retry`, repo-wide architecture/tooling standards are separated from the module-specific contract for `src/core/retry.ts`.

---

## 2. `retryWithBackoff` Implementation Trade-Offs

### A. Built-in Errors (`TypeError` / `RangeError`) vs. Custom Error Class

- **Copilot & Claude (`TypeError` / `RangeError`):** Zero API bloat and idiomatic in Node/TypeScript utilities. However, Claude destructured `options` before checking for `null`/`undefined`, so `retryWithBackoff(op, null)` throws an unintentional engine `TypeError` (`Cannot destructure property 'maxAttempts'...`) instead of a deliberate message.
- **Cursor (`InvalidRetryOptionsError`):** Makes configuration errors easy to distinguish with `instanceof`, even when `operation` itself throws a `TypeError` or `RangeError`. The cost is adding a new public export that callers did not ask for.

**Recommendation:** Use explicit up-front `TypeError`/`RangeError` validation (including an explicit `options === null || typeof options !== 'object'` check and `typeof operation === 'function'` check). Callers rarely catch configuration mistakes selectively at runtime, whereas keeping the public API minimal avoids breaking future refactors.

### B. `backoffFactor` Domain: `>= 1` vs. `> 0`

- **Copilot & Claude (`>= 1`):** Guarantees non-decreasing backoff (`1` gives constant delay; `> 1` gives exponential growth). Rejects accidental fractional inputs like `0.5` that silently shrink delays.
- **Cursor (`> 0`):** Strictly mathematical, allowing exponential decay (`0 < backoffFactor < 1`).

**Recommendation:** Enforce `backoffFactor >= 1`. In a retry-with-backoff helper, shrinking delays contradict the contract name and usually indicate a caller bug.

### C. Delay Calculation, Overflow & Node's `setTimeout` Limit

- **Power formula (`initialDelayMs * backoffFactor ** (attempt - 1)` — Claude & Cursor) vs. incremental multiplication (`delayMs *= backoffFactor` — Copilot):** The pure formula is stateless, easy to extract and unit-test (`computeBackoffDelay`), and avoids accumulating floating-point drift across retries.
- **Overflow behavior:**
  - **Claude & Copilot** pass `Infinity` to `sleep` when `initialDelayMs = Number.MAX_VALUE`.
  - **Cursor** checks `Number.isFinite(delayMs)` _inside_ the retry loop and throws `InvalidRetryOptionsError` after failed attempts have already run—which **swallows and replaces the operation's actual error**.
  - **Common gap across all three:** Node.js `setTimeout(fn, delay)` clamps delays above the 32-bit signed integer maximum (`2_147_483_647` ms ≈ 24.85 days) down to `1` ms, emitting a `TimeoutOverflowWarning` and retrying almost immediately.

**Recommendation:** Never throw a configuration error mid-run after attempts have failed. Either validate/cap delays up front (e.g., an optional `maxDelayMs` clamped to `<= 2_147_483_647`) or cap computed delays before passing them to `defaultSleep` while preserving the original operation error if attempts exhaust.

### D. `Number.isInteger` vs. `Number.isSafeInteger` for `maxAttempts`

- **Copilot** uses `Number.isSafeInteger(options.maxAttempts)`; **Claude & Cursor** use `Number.isInteger`.
- `isSafeInteger` rejects absurd values like `1e20` (where `attempt += 1` would stall in an infinite loop because `1e20 + 1 === 1e20`), whereas `Number.isInteger(1e20)` is `true`.

**Recommendation:** Prefer `Number.isSafeInteger(maxAttempts) && maxAttempts >= 1` for loop-bound safety at zero runtime cost.

### E. Minimal Export Surface vs. Testable Sub-Exports

- **Copilot** exports only `RetryOptions` and `retryWithBackoff`.
- **Claude** additionally exports `DEFAULT_BACKOFF_FACTOR` and `computeBackoffDelay`, which makes delay math directly unit-testable without running the async loop.
- **Cursor** exports `InvalidRetryOptionsError` and keeps `DEFAULT_BACKOFF_FACTOR` private.

**Recommendation:** Keep the public surface minimal (`retryWithBackoff` and `RetryOptions`) unless internal helpers are genuinely needed by external callers—unit tests can verify delay schedules directly through the injected `sleep` spy.

### F. Deliberately Deferred Features

None of the three implementations include:

- **Delay cap (`maxDelayMs`)**
- **Jitter** (full or decorrelated jitter to prevent thundering herds)
- **`AbortSignal` cancellation**
- **`onRetry` observability hook**

**Trade-off:** For PDF Clue's current scope (a local single-user CLI where retries are mostly local I/O or bounded operations), keeping `RetryOptions` minimal avoids speculative complexity. If PDF Clue later adds concurrent or networked operations, `maxDelayMs`, jitter, and `AbortSignal` can be added as optional fields on `RetryOptions` without breaking the existing signature.

---

## 3. Repository Tooling Trade-Offs

1. **`tsconfig.json` excludes `tests/`:** Keeps `npm run build` (`tsc`) fast and ensures `dist/` only contains runtime source (`src/`). The downside is that `npm run typecheck` (`tsc --noEmit`) ignores test files while Vitest transpiles without full type checking. Agents should run a targeted strict check on test files when modifying `tests/`.
2. **ESLint + `eslint-config-prettier`:** Disabling style rules in ESLint prevents lint/formatter conflicts, but means `npm run lint` succeeds even when files violate Prettier rules (as happened on `experiment/cursor` and on existing markdown files in `master`). Verification must always include Prettier explicitly.
3. **NodeNext ESM `.js` specifiers:** Relative imports in TypeScript use `.js` extensions (`../pdf/adapter.js`) so compiled JS resolves natively in Node ESM without a bundler. This keeps runtime dependencies minimal, though contributors unfamiliar with `NodeNext` can trip on extensionless imports.

---

## 4. Agent Comparison Summary

| Dimension    | GitHub Copilot (`34/40`)                                             | Cursor / Grok 4.7 (`35/40`)                                                                     | Claude Code / Opus 5.5 (`35/40`)                                                                  |
| ------------ | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| **Strength** | Fastest end-to-end (~6 min), ran Prettier & fixed itself             | Strongest up-front error validation (`null`, `operation`, non-finite delay) & clean structure   | Cleanest code, thorough 40-test suite (including fake timers & ordering), strict test typecheck   |
| **Weakness** | Thinnest tests (17); modified `README.md`; no `operation` type check | Skipped `format:check`; shrinking `backoffFactor`; mid-run overflow error masks operation error | Slowest (~19 min upper bound); `null` options triggers raw destructuring `TypeError`; shell slips |
| **Takeaway** | Strongest speed/discipline when scope is clear                       | Best defensive validation, needs explicit formatter gate                                        | Best readability & test depth, needs explicit `null`-options test                                 |

_(OpenCode produced no commits on `experiment/open-code` and an empty `results/open-code.md`, so it was excluded from scoring.)_
