/**
 * Generic retry-with-exponential-backoff utility.
 *
 * The operation is executed up to `maxAttempts` times in total. After each
 * retryable failure (except the last), the utility waits before trying again.
 * The wait before retry `n` (1-based) is:
 *
 *   initialDelayMs * backoffFactor ^ (n - 1)
 *
 * e.g. initialDelayMs = 100, backoffFactor = 2 → 100ms, 200ms, 400ms, ...
 */

export interface RetryOptions {
  /** Total number of times the operation may be executed. Must be an integer >= 1. */
  maxAttempts: number;
  /** Delay before the first retry, in milliseconds. Must be a finite number >= 0. */
  initialDelayMs: number;
  /** Multiplier applied to the delay after each retry. Must be a finite number >= 1. Defaults to 2. */
  backoffFactor?: number;
  /** Decides whether a failure is eligible for retry. Defaults to retrying every error. */
  shouldRetry?: (error: unknown) => boolean;
  /** Delay mechanism. Injectable so tests can avoid real timers. Defaults to setTimeout. */
  sleep?: (ms: number) => Promise<void>;
}

export const DEFAULT_BACKOFF_FACTOR = 2;

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const retryAll = (): boolean => true;

function validateOptions(operation: unknown, options: RetryOptions): void {
  if (typeof operation !== 'function') {
    throw new TypeError('operation must be a function');
  }

  const { maxAttempts, initialDelayMs, backoffFactor, shouldRetry, sleep } = options;

  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new RangeError(`maxAttempts must be an integer >= 1 (received ${String(maxAttempts)})`);
  }

  if (!Number.isFinite(initialDelayMs) || initialDelayMs < 0) {
    throw new RangeError(
      `initialDelayMs must be a finite number >= 0 (received ${String(initialDelayMs)})`,
    );
  }

  if (backoffFactor !== undefined && (!Number.isFinite(backoffFactor) || backoffFactor < 1)) {
    throw new RangeError(
      `backoffFactor must be a finite number >= 1 (received ${String(backoffFactor)})`,
    );
  }

  if (shouldRetry !== undefined && typeof shouldRetry !== 'function') {
    throw new TypeError('shouldRetry must be a function when provided');
  }

  if (sleep !== undefined && typeof sleep !== 'function') {
    throw new TypeError('sleep must be a function when provided');
  }
}

/**
 * Computes the delay (ms) to wait before the given retry.
 * @param retryNumber 1-based retry index (1 = the wait after the first failed attempt).
 */
export function computeBackoffDelay(
  retryNumber: number,
  initialDelayMs: number,
  backoffFactor: number = DEFAULT_BACKOFF_FACTOR,
): number {
  return initialDelayMs * backoffFactor ** (retryNumber - 1);
}

/**
 * Executes `operation`, retrying eligible failures with exponential backoff.
 *
 * - Resolves with the first successful result.
 * - Rejects immediately (without waiting) when `shouldRetry` returns false.
 * - Rejects with the last operation error once `maxAttempts` executions have failed.
 * - Rejects with a TypeError/RangeError, without running the operation, for invalid options.
 * - Errors thrown by `shouldRetry` or `sleep` propagate unchanged.
 */
export async function retryWithBackoff<T>(
  operation: () => Promise<T>,
  options: RetryOptions,
): Promise<T> {
  validateOptions(operation, options);

  const {
    maxAttempts,
    initialDelayMs,
    backoffFactor = DEFAULT_BACKOFF_FACTOR,
    shouldRetry = retryAll,
    sleep = defaultSleep,
  } = options;

  for (let attempt = 1; ; attempt++) {
    try {
      return await operation();
    } catch (error: unknown) {
      if (attempt >= maxAttempts || !shouldRetry(error)) {
        throw error;
      }
      await sleep(computeBackoffDelay(attempt, initialDelayMs, backoffFactor));
    }
  }
}
