# PDF Clue

PDF Clue is a local CLI utility concept for helping users
recover access to their own password-protected PDF files
using remembered password clues.

## AI Agent Comparison Exercise

This repository is used to compare four AI coding agents:

- GitHub Copilot
- Cursor
- OpenCode
- Claude Code

## Assessment Task

Implement a generic retry-with-backoff utility in TypeScript
with comprehensive Vitest tests.

## Technology Stack

- Node.js
- TypeScript
- Vitest
- ESLint
- Prettier

## Retry Utility

`src/core/retry.ts` exports `retryWithBackoff`, a generic helper for retrying
asynchronous operations. `maxAttempts` is the total number of executions.
Failures are retried by default, with delays starting at `initialDelayMs` and
doubling on each retry; `backoffFactor` can customize the multiplier. Provide
`shouldRetry` to stop on selected errors, and inject `sleep` to control delays
in tests.

## Development

Install dependencies:

npm install

Run tests:

npm test

Build:

npm run build

Run lint:

npm run lint

# PDF-Clue
