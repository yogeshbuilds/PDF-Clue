export interface RetryOptions {
  maxAttempts: number;
  initialDelayMs: number;
  backoffFactor?: number;
  shouldRetry?: (error: unknown) => boolean;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

function validateOptions(options: RetryOptions): void {
  if (typeof options !== 'object' || options === null) {
    throw new TypeError('Retry options must be an object.');
  }
  if (!Number.isSafeInteger(options.maxAttempts) || options.maxAttempts < 1) {
    throw new RangeError('maxAttempts must be a positive safe integer.');
  }
  if (!Number.isFinite(options.initialDelayMs) || options.initialDelayMs < 0) {
    throw new RangeError('initialDelayMs must be a finite non-negative number.');
  }

  const backoffFactor = options.backoffFactor ?? 2;
  if (!Number.isFinite(backoffFactor) || backoffFactor < 1) {
    throw new RangeError('backoffFactor must be a finite number greater than or equal to 1.');
  }
  if (options.shouldRetry !== undefined && typeof options.shouldRetry !== 'function') {
    throw new TypeError('shouldRetry must be a function.');
  }
  if (options.sleep !== undefined && typeof options.sleep !== 'function') {
    throw new TypeError('sleep must be a function.');
  }
}

export async function retryWithBackoff<T>(
  operation: () => Promise<T>,
  options: RetryOptions,
): Promise<T> {
  validateOptions(options);

  const backoffFactor = options.backoffFactor ?? 2;
  const shouldRetry = options.shouldRetry ?? (() => true);
  const sleep = options.sleep ?? defaultSleep;
  let delayMs = options.initialDelayMs;

  for (let attempt = 1; attempt <= options.maxAttempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (attempt === options.maxAttempts || !shouldRetry(error)) {
        throw error;
      }

      await sleep(delayMs);
      delayMs *= backoffFactor;
    }
  }

  throw new Error('Retry operation ended unexpectedly.');
}
