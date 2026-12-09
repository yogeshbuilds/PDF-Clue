import { describe, expect, it, vi } from 'vitest';
import { retryWithBackoff } from '../src/core/retry.js';

describe('retryWithBackoff', () => {
  it('returns immediately when the operation succeeds', async () => {
    const operation = vi.fn(async () => 'result');
    const sleep = vi.fn(async () => undefined);

    await expect(
      retryWithBackoff(operation, {
        maxAttempts: 3,
        initialDelayMs: 100,
        sleep,
      }),
    ).resolves.toBe('result');

    expect(operation).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('retries failures with exponential delays using the default factor', async () => {
    const operation = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('first failure'))
      .mockRejectedValueOnce(new Error('second failure'))
      .mockResolvedValue('result');
    const sleep = vi.fn(async () => undefined);

    await expect(
      retryWithBackoff(operation, {
        maxAttempts: 3,
        initialDelayMs: 25,
        sleep,
      }),
    ).resolves.toBe('result');

    expect(operation).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls).toEqual([[25], [50]]);
  });

  it('uses the configured backoff factor', async () => {
    const operation = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error('first failure'))
      .mockRejectedValueOnce(new Error('second failure'))
      .mockRejectedValueOnce(new Error('third failure'))
      .mockResolvedValue(undefined);
    const sleep = vi.fn(async () => undefined);

    await retryWithBackoff(operation, {
      maxAttempts: 4,
      initialDelayMs: 10,
      backoffFactor: 3,
      sleep,
    });

    expect(sleep.mock.calls).toEqual([[10], [30], [90]]);
  });

  it('treats maxAttempts as the total number of operation executions', async () => {
    const finalError = new Error('final failure');
    const operation = vi.fn<() => Promise<void>>().mockRejectedValue(finalError);
    const sleep = vi.fn(async () => undefined);

    await expect(
      retryWithBackoff(operation, {
        maxAttempts: 2,
        initialDelayMs: 5,
        sleep,
      }),
    ).rejects.toBe(finalError);

    expect(operation).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it('does not sleep or retry when there is only one attempt', async () => {
    const error = new Error('failure');
    const operation = vi.fn<() => Promise<void>>().mockRejectedValue(error);
    const sleep = vi.fn(async () => undefined);

    await expect(
      retryWithBackoff(operation, {
        maxAttempts: 1,
        initialDelayMs: 5,
        sleep,
      }),
    ).rejects.toBe(error);

    expect(operation).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('stops immediately when shouldRetry rejects an error', async () => {
    const error = new Error('do not retry');
    const operation = vi.fn<() => Promise<void>>().mockRejectedValue(error);
    const shouldRetry = vi.fn(() => false);
    const sleep = vi.fn(async () => undefined);

    await expect(
      retryWithBackoff(operation, {
        maxAttempts: 4,
        initialDelayMs: 5,
        shouldRetry,
        sleep,
      }),
    ).rejects.toBe(error);

    expect(operation).toHaveBeenCalledTimes(1);
    expect(shouldRetry).toHaveBeenCalledExactlyOnceWith(error);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('passes unknown error values to shouldRetry', async () => {
    const rejection = 'failure value';
    const operation = vi.fn<() => Promise<void>>().mockRejectedValue(rejection);
    const shouldRetry = vi.fn(() => false);

    await expect(
      retryWithBackoff(operation, {
        maxAttempts: 2,
        initialDelayMs: 0,
        shouldRetry,
        sleep: async () => undefined,
      }),
    ).rejects.toBe(rejection);

    expect(shouldRetry).toHaveBeenCalledWith(rejection);
  });

  it.each([
    ['zero maxAttempts', { maxAttempts: 0, initialDelayMs: 1 }],
    ['negative maxAttempts', { maxAttempts: -1, initialDelayMs: 1 }],
    ['fractional maxAttempts', { maxAttempts: 1.5, initialDelayMs: 1 }],
    ['unsafe maxAttempts', { maxAttempts: Number.MAX_SAFE_INTEGER + 1, initialDelayMs: 1 }],
    ['negative delay', { maxAttempts: 1, initialDelayMs: -1 }],
    ['NaN delay', { maxAttempts: 1, initialDelayMs: Number.NaN }],
    ['infinite delay', { maxAttempts: 1, initialDelayMs: Number.POSITIVE_INFINITY }],
    ['factor below one', { maxAttempts: 1, initialDelayMs: 1, backoffFactor: 0.5 }],
    ['NaN factor', { maxAttempts: 1, initialDelayMs: 1, backoffFactor: Number.NaN }],
    [
      'infinite factor',
      { maxAttempts: 1, initialDelayMs: 1, backoffFactor: Number.POSITIVE_INFINITY },
    ],
  ])('rejects invalid options: %s', async (_description, options) => {
    await expect(retryWithBackoff(async () => 'result', options)).rejects.toThrow();
  });
});
