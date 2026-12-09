import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_BACKOFF_FACTOR,
  computeBackoffDelay,
  retryWithBackoff,
  type RetryOptions,
} from '../src/core/retry.js';

class RetryableError extends Error {}
class FatalError extends Error {}

/** A sleep stub that records requested delays and resolves immediately. */
function createSleep(): { sleep: (ms: number) => Promise<void>; delays: number[] } {
  const delays: number[] = [];
  return {
    delays,
    sleep: async (ms: number) => {
      delays.push(ms);
    },
  };
}

/** An operation that fails `failures` times with the given errors, then resolves `value`. */
function failThenSucceed<T>(errors: unknown[], value: T): () => Promise<T> {
  let call = 0;
  return vi.fn(async () => {
    const error = errors[call++];
    if (error !== undefined) {
      throw error;
    }
    return value;
  });
}

describe('retryWithBackoff', () => {
  describe('successful execution', () => {
    it('returns the result immediately when the first attempt succeeds', async () => {
      const { sleep, delays } = createSleep();
      const operation = vi.fn(async () => 'ok');

      await expect(
        retryWithBackoff(operation, { maxAttempts: 3, initialDelayMs: 100, sleep }),
      ).resolves.toBe('ok');

      expect(operation).toHaveBeenCalledTimes(1);
      expect(delays).toEqual([]);
    });

    it('preserves the resolved value type and identity', async () => {
      const { sleep } = createSleep();
      const payload = { id: 1, tags: ['a'] };

      const result = await retryWithBackoff(async () => payload, {
        maxAttempts: 1,
        initialDelayMs: 0,
        sleep,
      });

      expect(result).toBe(payload);
    });

    it('works with maxAttempts = 1 on success', async () => {
      const { sleep } = createSleep();
      await expect(
        retryWithBackoff(async () => 42, { maxAttempts: 1, initialDelayMs: 10, sleep }),
      ).resolves.toBe(42);
    });
  });

  describe('retry behavior', () => {
    it('retries eligible failures and returns the eventual success', async () => {
      const { sleep, delays } = createSleep();
      const operation = failThenSucceed([new Error('a'), new Error('b')], 'done');

      await expect(
        retryWithBackoff(operation, { maxAttempts: 5, initialDelayMs: 10, sleep }),
      ).resolves.toBe('done');

      expect(operation).toHaveBeenCalledTimes(3);
      expect(delays).toEqual([10, 20]);
    });

    it('succeeds on the very last allowed attempt', async () => {
      const { sleep } = createSleep();
      const operation = failThenSucceed([new Error('1'), new Error('2')], 'last');

      await expect(
        retryWithBackoff(operation, { maxAttempts: 3, initialDelayMs: 1, sleep }),
      ).resolves.toBe('last');
      expect(operation).toHaveBeenCalledTimes(3);
    });

    it('retries non-Error rejection values', async () => {
      const { sleep } = createSleep();
      const operation = failThenSucceed(['string failure', { code: 503 }], 'ok');

      await expect(
        retryWithBackoff(operation, { maxAttempts: 3, initialDelayMs: 1, sleep }),
      ).resolves.toBe('ok');
    });

    it('retries synchronous throws from the operation', async () => {
      const { sleep } = createSleep();
      let calls = 0;
      const operation = (): Promise<string> => {
        calls++;
        if (calls === 1) {
          throw new Error('sync');
        }
        return Promise.resolve('ok');
      };

      await expect(
        retryWithBackoff(operation, { maxAttempts: 2, initialDelayMs: 1, sleep }),
      ).resolves.toBe('ok');
      expect(calls).toBe(2);
    });

    it('waits for sleep to finish before the next attempt', async () => {
      const events: string[] = [];
      let release: () => void = () => undefined;
      const sleep = (ms: number): Promise<void> => {
        events.push(`sleep:${ms}`);
        return new Promise((resolve) => {
          release = resolve;
        });
      };
      const operation = vi.fn(async () => {
        events.push('attempt');
        if (operation.mock.calls.length === 1) {
          throw new Error('first');
        }
        return 'ok';
      });

      const promise = retryWithBackoff(operation, { maxAttempts: 2, initialDelayMs: 5, sleep });
      await vi.waitFor(() => expect(events).toEqual(['attempt', 'sleep:5']));
      expect(operation).toHaveBeenCalledTimes(1);

      release();
      await expect(promise).resolves.toBe('ok');
      expect(events).toEqual(['attempt', 'sleep:5', 'attempt']);
    });
  });

  describe('maximum attempt limits', () => {
    it('executes the operation exactly maxAttempts times and throws the final error', async () => {
      const { sleep, delays } = createSleep();
      const errors = [new Error('e1'), new Error('e2'), new Error('e3')];
      const operation = failThenSucceed(errors, 'never');

      const rejection = retryWithBackoff(operation, { maxAttempts: 3, initialDelayMs: 10, sleep });

      await expect(rejection).rejects.toBe(errors[2]);
      expect(operation).toHaveBeenCalledTimes(3);
      // No sleep after the final attempt.
      expect(delays).toEqual([10, 20]);
    });

    it('does not retry at all when maxAttempts = 1', async () => {
      const { sleep, delays } = createSleep();
      const error = new Error('only');
      const operation = vi.fn(async () => {
        throw error;
      });

      await expect(
        retryWithBackoff(operation, { maxAttempts: 1, initialDelayMs: 10, sleep }),
      ).rejects.toBe(error);
      expect(operation).toHaveBeenCalledTimes(1);
      expect(delays).toEqual([]);
    });

    it('rethrows the final non-Error rejection value unchanged', async () => {
      const { sleep } = createSleep();
      const operation = failThenSucceed(['first', 'final'], 'never');

      await expect(
        retryWithBackoff(operation, { maxAttempts: 2, initialDelayMs: 0, sleep }),
      ).rejects.toBe('final');
    });
  });

  describe('non-retryable errors', () => {
    it('stops immediately when shouldRetry returns false', async () => {
      const { sleep, delays } = createSleep();
      const fatal = new FatalError('fatal');
      const operation = failThenSucceed([fatal], 'never');
      const shouldRetry = vi.fn((error: unknown) => !(error instanceof FatalError));

      await expect(
        retryWithBackoff(operation, { maxAttempts: 5, initialDelayMs: 10, shouldRetry, sleep }),
      ).rejects.toBe(fatal);

      expect(operation).toHaveBeenCalledTimes(1);
      expect(shouldRetry).toHaveBeenCalledWith(fatal);
      expect(delays).toEqual([]);
    });

    it('retries retryable errors then stops on a non-retryable one', async () => {
      const { sleep, delays } = createSleep();
      const fatal = new FatalError('fatal');
      const operation = failThenSucceed(
        [new RetryableError('r1'), new RetryableError('r2'), fatal],
        'never',
      );

      await expect(
        retryWithBackoff(operation, {
          maxAttempts: 10,
          initialDelayMs: 10,
          shouldRetry: (error) => error instanceof RetryableError,
          sleep,
        }),
      ).rejects.toBe(fatal);

      expect(operation).toHaveBeenCalledTimes(3);
      expect(delays).toEqual([10, 20]);
    });

    it('does not consult shouldRetry after the final attempt', async () => {
      const { sleep } = createSleep();
      const shouldRetry = vi.fn(() => true);
      const operation = failThenSucceed([new Error('1'), new Error('2')], 'never');

      await expect(
        retryWithBackoff(operation, { maxAttempts: 2, initialDelayMs: 0, shouldRetry, sleep }),
      ).rejects.toThrow('2');
      expect(shouldRetry).toHaveBeenCalledTimes(1);
    });

    it('propagates errors thrown by shouldRetry', async () => {
      const { sleep } = createSleep();
      const predicateError = new Error('predicate broke');
      const operation = failThenSucceed([new Error('op')], 'never');

      await expect(
        retryWithBackoff(operation, {
          maxAttempts: 3,
          initialDelayMs: 0,
          shouldRetry: () => {
            throw predicateError;
          },
          sleep,
        }),
      ).rejects.toBe(predicateError);
      expect(operation).toHaveBeenCalledTimes(1);
    });

    it('propagates errors thrown by sleep', async () => {
      const sleepError = new Error('sleep aborted');
      const operation = failThenSucceed([new Error('op')], 'never');

      await expect(
        retryWithBackoff(operation, {
          maxAttempts: 3,
          initialDelayMs: 1,
          sleep: async () => {
            throw sleepError;
          },
        }),
      ).rejects.toBe(sleepError);
      expect(operation).toHaveBeenCalledTimes(1);
    });
  });

  describe('exponential delay calculations', () => {
    it('defaults the backoff factor to 2', async () => {
      const { sleep, delays } = createSleep();
      const operation = failThenSucceed(
        Array.from({ length: 4 }, () => new Error('x')),
        'ok',
      );

      await retryWithBackoff(operation, { maxAttempts: 5, initialDelayMs: 100, sleep });

      expect(DEFAULT_BACKOFF_FACTOR).toBe(2);
      expect(delays).toEqual([100, 200, 400, 800]);
    });

    it('applies a custom backoff factor', async () => {
      const { sleep, delays } = createSleep();
      const operation = failThenSucceed(
        Array.from({ length: 3 }, () => new Error('x')),
        'ok',
      );

      await retryWithBackoff(operation, {
        maxAttempts: 4,
        initialDelayMs: 50,
        backoffFactor: 3,
        sleep,
      });

      expect(delays).toEqual([50, 150, 450]);
    });

    it('supports fractional backoff factors', async () => {
      const { sleep, delays } = createSleep();
      const operation = failThenSucceed([new Error('x'), new Error('y')], 'ok');

      await retryWithBackoff(operation, {
        maxAttempts: 3,
        initialDelayMs: 100,
        backoffFactor: 1.5,
        sleep,
      });

      expect(delays).toEqual([100, 150]);
    });

    it('uses a constant delay when backoffFactor = 1', async () => {
      const { sleep, delays } = createSleep();
      const operation = failThenSucceed([new Error('x'), new Error('y'), new Error('z')], 'ok');

      await retryWithBackoff(operation, {
        maxAttempts: 4,
        initialDelayMs: 25,
        backoffFactor: 1,
        sleep,
      });

      expect(delays).toEqual([25, 25, 25]);
    });

    it('allows a zero initial delay', async () => {
      const { sleep, delays } = createSleep();
      const operation = failThenSucceed([new Error('x'), new Error('y')], 'ok');

      await retryWithBackoff(operation, { maxAttempts: 3, initialDelayMs: 0, sleep });

      expect(delays).toEqual([0, 0]);
    });

    it('computeBackoffDelay follows initialDelayMs * factor^(retry - 1)', () => {
      expect(computeBackoffDelay(1, 100)).toBe(100);
      expect(computeBackoffDelay(2, 100)).toBe(200);
      expect(computeBackoffDelay(5, 100)).toBe(1600);
      expect(computeBackoffDelay(3, 10, 10)).toBe(1000);
      expect(computeBackoffDelay(4, 7, 1)).toBe(7);
    });
  });

  describe('default sleep', () => {
    it('uses setTimeout when no sleep is injected', async () => {
      vi.useFakeTimers();
      try {
        const operation = failThenSucceed([new Error('x')], 'ok');
        const promise = retryWithBackoff(operation, { maxAttempts: 2, initialDelayMs: 1000 });

        await vi.advanceTimersByTimeAsync(999);
        expect(operation).toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(1);
        await expect(promise).resolves.toBe('ok');
        expect(operation).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('invalid configurations', () => {
    const okOperation = (): Promise<string> => Promise.resolve('ok');
    const base: RetryOptions = { maxAttempts: 3, initialDelayMs: 10 };

    it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
      'rejects maxAttempts = %s',
      async (maxAttempts) => {
        await expect(retryWithBackoff(okOperation, { ...base, maxAttempts })).rejects.toThrow(
          RangeError,
        );
      },
    );

    it.each([-1, Number.NaN, Number.POSITIVE_INFINITY])(
      'rejects initialDelayMs = %s',
      async (initialDelayMs) => {
        await expect(retryWithBackoff(okOperation, { ...base, initialDelayMs })).rejects.toThrow(
          RangeError,
        );
      },
    );

    it.each([0, 0.5, -2, Number.NaN, Number.POSITIVE_INFINITY])(
      'rejects backoffFactor = %s',
      async (backoffFactor) => {
        await expect(retryWithBackoff(okOperation, { ...base, backoffFactor })).rejects.toThrow(
          RangeError,
        );
      },
    );

    it('rejects a non-function shouldRetry', async () => {
      const options = { ...base, shouldRetry: true } as unknown as RetryOptions;
      await expect(retryWithBackoff(okOperation, options)).rejects.toThrow(TypeError);
    });

    it('rejects a non-function sleep', async () => {
      const options = { ...base, sleep: 100 } as unknown as RetryOptions;
      await expect(retryWithBackoff(okOperation, options)).rejects.toThrow(TypeError);
    });

    it('rejects a non-function operation', async () => {
      const operation = 'not a function' as unknown as () => Promise<string>;
      await expect(retryWithBackoff(operation, base)).rejects.toThrow(TypeError);
    });

    it('does not execute the operation when options are invalid', async () => {
      const operation = vi.fn(okOperation);
      await expect(retryWithBackoff(operation, { ...base, maxAttempts: 0 })).rejects.toThrow(
        /maxAttempts/,
      );
      expect(operation).not.toHaveBeenCalled();
    });
  });
});
