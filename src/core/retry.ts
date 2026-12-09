/**
 * Thrown when `retryWithBackoff` is called with options that cannot be applied.
 * Operation failures are rethrown as-is and are never wrapped in this error.
 */
export class InvalidRetryOptionsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidRetryOptionsError';
  }
}

export interface RetryOptions {
  /** Total operation executions, including the first attempt. */
  maxAttempts: number;
  /** Delay in milliseconds before the first retry. Later delays grow exponentially. */
  initialDelayMs: number;
  /** Multiplier applied after each retried failure. Defaults to 2. */
  backoffFactor?: number;
  /**
   * Return true to retry this error. When omitted, every error is retried.
   * Called only when another attempt is still available.
   */
  shouldRetry?: (error: unknown) => boolean;
  /** Injected delay used between attempts. Defaults to a timer-based sleep. */
  sleep?: (ms: number) => Promise<void>;
}

const DEFAULT_BACKOFF_FACTOR = 2;

interface ResolvedRetryOptions {
  maxAttempts: number;
  initialDelayMs: number;
  backoffFactor: number;
  shouldRetry: (error: unknown) => boolean;
  sleep: (ms: number) => Promise<void>;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function readRetryOptions(options: RetryOptions): ResolvedRetryOptions {
  if (options === null || options === undefined || typeof options !== 'object') {
    throw new InvalidRetryOptionsError('options must be an object.');
  }

  const { maxAttempts, initialDelayMs, backoffFactor, shouldRetry, sleep } = options;

  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new InvalidRetryOptionsError(
      'maxAttempts must be an integer greater than or equal to 1.',
    );
  }

  if (!Number.isFinite(initialDelayMs) || initialDelayMs < 0) {
    throw new InvalidRetryOptionsError(
      'initialDelayMs must be a finite number greater than or equal to 0.',
    );
  }

  if (backoffFactor !== undefined && (!Number.isFinite(backoffFactor) || backoffFactor <= 0)) {
    throw new InvalidRetryOptionsError('backoffFactor must be a finite number greater than 0.');
  }

  if (shouldRetry !== undefined && typeof shouldRetry !== 'function') {
    throw new InvalidRetryOptionsError('shouldRetry must be a function.');
  }

  if (sleep !== undefined && typeof sleep !== 'function') {
    throw new InvalidRetryOptionsError('sleep must be a function.');
  }

  return {
    maxAttempts,
    initialDelayMs,
    backoffFactor: backoffFactor ?? DEFAULT_BACKOFF_FACTOR,
    shouldRetry: shouldRetry ?? (() => true),
    sleep: sleep ?? defaultSleep,
  };
}

/**
 * Runs `operation` until it succeeds, a failure is not retryable, or `maxAttempts` is exhausted.
 *
 * After a retryable failure, and only when another attempt remains, waits
 * `initialDelayMs * backoffFactor ** (failuresSoFar - 1)` milliseconds.
 * The first retry waits `initialDelayMs`, the second waits `initialDelayMs * backoffFactor`, and so on.
 */
export async function retryWithBackoff<T>(
  operation: () => Promise<T>,
  options: RetryOptions,
): Promise<T> {
  if (typeof operation !== 'function') {
    throw new InvalidRetryOptionsError('operation must be a function.');
  }

  const { maxAttempts, initialDelayMs, backoffFactor, shouldRetry, sleep } =
    readRetryOptions(options);

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await operation();
    } catch (error: unknown) {
      const attemptsRemaining = attempt < maxAttempts;
      if (!attemptsRemaining || !shouldRetry(error)) {
        throw error;
      }

      const delayMs = initialDelayMs * backoffFactor ** (attempt - 1);
      if (!Number.isFinite(delayMs)) {
        throw new InvalidRetryOptionsError(
          `Computed backoff delay is not finite after attempt ${String(attempt)}.`,
        );
      }

      await sleep(delayMs);
    }
  }

  throw new Error('retryWithBackoff ended without returning or throwing an operation error.');
}
