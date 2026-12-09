# AGENTS.md

## Project Context
PDF Clue is a local TypeScript CLI utility.
This assessment focuses on a reusable retry-with-backoff
utility that may be used by future asynchronous operations.

## Technology
- Node.js
- TypeScript
- Vitest
- ESLint
- Prettier

## Coding Standards
- Use strict TypeScript.
- Prefer readable and maintainable code.
- Avoid unnecessary dependencies.
- Avoid the any type.
- Use async/await.
- Handle errors explicitly.
- Keep the implementation generic and reusable.

## Implementation Guidelines
- Follow the existing project structure.
- Implement the agreed function signature.
- maxAttempts represents total operation executions.
- Use exponential backoff for eligible failures.
- Allow the delay mechanism to be injected for testing.
- Do not retry errors rejected by shouldRetry.
- Do not modify unrelated files.

## Testing Guidelines
- Use Vitest.
- Test successful execution.
- Test retry behavior.
- Test maximum attempt limits.
- Test non-retryable errors.
- Test exponential delay calculations.
- Test invalid configurations.
- Avoid real delays in unit tests.

## Completion Criteria
- Implementation must be complete.
- Tests must cover important behavior and edge cases.
- Run the test suite.
- Do not claim tests passed unless actually executed.
- Summarize modified files and test results.
