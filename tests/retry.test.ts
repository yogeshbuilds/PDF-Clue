import { describe, expect, it } from 'vitest';
import {
  InvalidRetryOptionsError,
  retryWithBackoff,
  type RetryOptions,
} from '../src/core/retry.js';

function createSleepRecorder(): {
  sleep: (ms: number) => Promise<void>;
  delays: number[];
} {
  const delays: number[] = [];
  return {
    delays,
    sleep: async (ms: number) => {
      delays.push(ms);
    },
  };
}

describe('retryWithBackoff', () => {
  it('returns a successful result without retrying or sleeping', async () => {
    const value = { status: 'ok' };
    let calls = 0;
    const { sleep, delays } = createSleepRecorder();
    let predicateCalls = 0;

    const result = await retryWithBackoff(
      async () => {
        calls += 1;
        return value;
      },
      {
        maxAttempts: 4,
        initialDelayMs: 25,
        shouldRetry: () => {
          predicateCalls += 1;
          return true;
        },
        sleep,
      },
    );

    expect(result).toBe(value);
    expect(calls).toBe(1);
    expect(delays).toEqual([]);
    expect(predicateCalls).toBe(0);
  });

  it('returns a falsy successful result', async () => {
    const { sleep } = createSleepRecorder();
    await expect(
      retryWithBackoff(async () => 0, {
        maxAttempts: 2,
        initialDelayMs: 5,
        sleep,
      }),
    ).resolves.toBe(0);
  });

  it('retries eligible failures and returns the later success', async () => {
    const events: string[] = [];
    const { sleep: recordSleep, delays } = createSleepRecorder();

    const result = await retryWithBackoff(
      async () => {
        events.push('attempt');
        if (events.filter((event) => event === 'attempt').length < 3) {
          throw new Error('transient');
        }
        return 'done';
      },
      {
        maxAttempts: 5,
        initialDelayMs: 100,
        backoffFactor: 2,
        sleep: async (ms: number) => {
          events.push(`sleep:${String(ms)}`);
          await recordSleep(ms);
        },
      },
    );

    expect(result).toBe('done');
    expect(events).toEqual(['attempt', 'sleep:100', 'attempt', 'sleep:200', 'attempt']);
    expect(delays).toEqual([100, 200]);
  });

  it('uses a backoff factor of 2 when backoffFactor is omitted', async () => {
    let calls = 0;
    const { sleep, delays } = createSleepRecorder();

    await retryWithBackoff(
      async () => {
        calls += 1;
        if (calls < 4) {
          throw new Error('again');
        }
        return calls;
      },
      {
        maxAttempts: 4,
        initialDelayMs: 5,
        sleep,
      },
    );

    expect(delays).toEqual([5, 10, 20]);
  });

  it('applies a custom backoff factor', async () => {
    let calls = 0;
    const { sleep, delays } = createSleepRecorder();

    await retryWithBackoff(
      async () => {
        calls += 1;
        if (calls < 4) {
          throw new Error('again');
        }
        return 'ok';
      },
      {
        maxAttempts: 4,
        initialDelayMs: 10,
        backoffFactor: 3,
        sleep,
      },
    );

    expect(delays).toEqual([10, 30, 90]);
  });

  it('keeps a constant delay when the backoff factor is 1', async () => {
    let calls = 0;
    const { sleep, delays } = createSleepRecorder();

    await retryWithBackoff(
      async () => {
        calls += 1;
        if (calls < 4) {
          throw new Error('again');
        }
        return 'ok';
      },
      {
        maxAttempts: 4,
        initialDelayMs: 7,
        backoffFactor: 1,
        sleep,
      },
    );

    expect(delays).toEqual([7, 7, 7]);
  });

  it('passes fractional delays through to sleep', async () => {
    let calls = 0;
    const { sleep, delays } = createSleepRecorder();

    await retryWithBackoff(
      async () => {
        calls += 1;
        if (calls < 3) {
          throw new Error('again');
        }
        return 'ok';
      },
      {
        maxAttempts: 3,
        initialDelayMs: 0.5,
        backoffFactor: 2,
        sleep,
      },
    );

    expect(delays).toEqual([0.5, 1]);
  });

  it('allows a zero initial delay', async () => {
    let calls = 0;
    const { sleep, delays } = createSleepRecorder();

    await retryWithBackoff(
      async () => {
        calls += 1;
        if (calls < 3) {
          throw new Error('again');
        }
        return 'ok';
      },
      {
        maxAttempts: 3,
        initialDelayMs: 0,
        sleep,
      },
    );

    expect(delays).toEqual([0, 0]);
  });

  it('throws the error from the final attempt when attempts are exhausted', async () => {
    const first = new Error('first');
    const second = new Error('second');
    const third = new Error('third');
    const errors = [first, second, third];
    let index = 0;
    let predicateCalls = 0;
    const { sleep, delays } = createSleepRecorder();

    await expect(
      retryWithBackoff(
        async () => {
          const error = errors[index];
          index += 1;
          if (error === undefined) {
            throw new Error('unexpected extra attempt');
          }
          throw error;
        },
        {
          maxAttempts: 3,
          initialDelayMs: 10,
          backoffFactor: 2,
          shouldRetry: (error) => {
            predicateCalls += 1;
            expect(error).toBe(errors[predicateCalls - 1]);
            return true;
          },
          sleep,
        },
      ),
    ).rejects.toBe(third);

    expect(index).toBe(3);
    expect(predicateCalls).toBe(2);
    expect(delays).toEqual([10, 20]);
  });

  it('does not sleep or retry when maxAttempts is 1', async () => {
    const error = new Error('only');
    let calls = 0;
    let predicateCalls = 0;
    const { sleep, delays } = createSleepRecorder();

    await expect(
      retryWithBackoff(
        async () => {
          calls += 1;
          throw error;
        },
        {
          maxAttempts: 1,
          initialDelayMs: 50,
          shouldRetry: () => {
            predicateCalls += 1;
            return true;
          },
          sleep,
        },
      ),
    ).rejects.toBe(error);

    expect(calls).toBe(1);
    expect(predicateCalls).toBe(0);
    expect(delays).toEqual([]);
  });

  it('rethrows a non-Error rejection unchanged', async () => {
    const payload = { code: 'EAGAIN' };
    const { sleep, delays } = createSleepRecorder();

    await expect(
      retryWithBackoff(
        async () => {
          throw payload;
        },
        {
          maxAttempts: 2,
          initialDelayMs: 5,
          shouldRetry: () => false,
          sleep,
        },
      ),
    ).rejects.toBe(payload);

    expect(delays).toEqual([]);
  });

  it('stops immediately when shouldRetry rejects the error', async () => {
    const error = new Error('fatal');
    let calls = 0;
    const seen: unknown[] = [];
    const { sleep, delays } = createSleepRecorder();

    await expect(
      retryWithBackoff(
        async () => {
          calls += 1;
          throw error;
        },
        {
          maxAttempts: 5,
          initialDelayMs: 100,
          shouldRetry: (received) => {
            seen.push(received);
            return false;
          },
          sleep,
        },
      ),
    ).rejects.toBe(error);

    expect(calls).toBe(1);
    expect(seen).toEqual([error]);
    expect(delays).toEqual([]);
  });

  it('stops on a later non-retryable error and keeps earlier delays', async () => {
    const retryable = new Error('retryable');
    const fatal = new Error('fatal');
    const errors = [retryable, fatal];
    let index = 0;
    const { sleep, delays } = createSleepRecorder();

    await expect(
      retryWithBackoff(
        async () => {
          const error = errors[index];
          index += 1;
          if (error === undefined) {
            throw new Error('unexpected extra attempt');
          }
          throw error;
        },
        {
          maxAttempts: 5,
          initialDelayMs: 40,
          backoffFactor: 2,
          shouldRetry: (error) => error !== fatal,
          sleep,
        },
      ),
    ).rejects.toBe(fatal);

    expect(index).toBe(2);
    expect(delays).toEqual([40]);
  });

  it('retries every error when shouldRetry is omitted', async () => {
    let calls = 0;
    const { sleep, delays } = createSleepRecorder();

    await expect(
      retryWithBackoff(
        async () => {
          calls += 1;
          throw new Error(`failure ${String(calls)}`);
        },
        {
          maxAttempts: 3,
          initialDelayMs: 8,
          sleep,
        },
      ),
    ).rejects.toThrow('failure 3');

    expect(calls).toBe(3);
    expect(delays).toEqual([8, 16]);
  });

  it('propagates a shouldRetry exception and does not continue', async () => {
    const predicateError = new Error('predicate failed');
    let calls = 0;
    const { sleep, delays } = createSleepRecorder();

    await expect(
      retryWithBackoff(
        async () => {
          calls += 1;
          throw new Error('operation failed');
        },
        {
          maxAttempts: 4,
          initialDelayMs: 5,
          shouldRetry: () => {
            throw predicateError;
          },
          sleep,
        },
      ),
    ).rejects.toBe(predicateError);

    expect(calls).toBe(1);
    expect(delays).toEqual([]);
  });

  it('propagates a sleep failure and does not attempt again', async () => {
    const sleepError = new Error('timer failed');
    let calls = 0;

    await expect(
      retryWithBackoff(
        async () => {
          calls += 1;
          throw new Error('operation failed');
        },
        {
          maxAttempts: 4,
          initialDelayMs: 5,
          sleep: async () => {
            throw sleepError;
          },
        },
      ),
    ).rejects.toBe(sleepError);

    expect(calls).toBe(1);
  });

  it('throws when the computed delay is not finite', async () => {
    let calls = 0;
    const { sleep, delays } = createSleepRecorder();

    await expect(
      retryWithBackoff(
        async () => {
          calls += 1;
          throw new Error('still failing');
        },
        {
          maxAttempts: 3,
          initialDelayMs: Number.MAX_VALUE,
          backoffFactor: 2,
          sleep,
        },
      ),
    ).rejects.toThrow(/Computed backoff delay is not finite after attempt 2/);

    expect(calls).toBe(2);
    expect(delays).toEqual([Number.MAX_VALUE]);
  });
});

describe('retryWithBackoff option validation', () => {
  const invalidCases: Array<{ options: RetryOptions; message: RegExp }> = [
    { options: { maxAttempts: 0, initialDelayMs: 1 }, message: /maxAttempts/ },
    { options: { maxAttempts: -3, initialDelayMs: 1 }, message: /maxAttempts/ },
    { options: { maxAttempts: 1.5, initialDelayMs: 1 }, message: /maxAttempts/ },
    { options: { maxAttempts: Number.NaN, initialDelayMs: 1 }, message: /maxAttempts/ },
    {
      options: { maxAttempts: Number.POSITIVE_INFINITY, initialDelayMs: 1 },
      message: /maxAttempts/,
    },
    { options: { maxAttempts: 2, initialDelayMs: -1 }, message: /initialDelayMs/ },
    { options: { maxAttempts: 2, initialDelayMs: Number.NaN }, message: /initialDelayMs/ },
    {
      options: { maxAttempts: 2, initialDelayMs: Number.POSITIVE_INFINITY },
      message: /initialDelayMs/,
    },
    {
      options: { maxAttempts: 2, initialDelayMs: 1, backoffFactor: 0 },
      message: /backoffFactor/,
    },
    {
      options: { maxAttempts: 2, initialDelayMs: 1, backoffFactor: -2 },
      message: /backoffFactor/,
    },
    {
      options: { maxAttempts: 2, initialDelayMs: 1, backoffFactor: Number.NaN },
      message: /backoffFactor/,
    },
    {
      options: { maxAttempts: 2, initialDelayMs: 1, backoffFactor: Number.POSITIVE_INFINITY },
      message: /backoffFactor/,
    },
  ];

  it.each(invalidCases)('rejects $options', async ({ options, message }) => {
    let calls = 0;

    try {
      await retryWithBackoff(async () => {
        calls += 1;
        return 'should not run';
      }, options);
      expect.fail('expected invalid options to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidRetryOptionsError);
      expect((error as Error).message).toMatch(message);
    }

    expect(calls).toBe(0);
  });

  it('rejects a missing options object before running the operation', async () => {
    let calls = 0;

    await expect(
      retryWithBackoff(async () => {
        calls += 1;
        return 1;
      }, undefined as unknown as RetryOptions),
    ).rejects.toThrow(/options must be an object/);

    expect(calls).toBe(0);
  });

  it('rejects a non-function operation', async () => {
    await expect(
      retryWithBackoff(
        undefined as unknown as () => Promise<void>,
        { maxAttempts: 1, initialDelayMs: 0 },
      ),
    ).rejects.toThrow(/operation must be a function/);
  });

  it('rejects a non-function shouldRetry', async () => {
    const options = {
      maxAttempts: 2,
      initialDelayMs: 1,
      shouldRetry: true,
    } as unknown as RetryOptions;

    await expect(retryWithBackoff(async () => 'ok', options)).rejects.toThrow(
      /shouldRetry must be a function/,
    );
  });

  it('rejects a non-function sleep', async () => {
    const options = {
      maxAttempts: 2,
      initialDelayMs: 1,
      sleep: 15,
    } as unknown as RetryOptions;

    await expect(retryWithBackoff(async () => 'ok', options)).rejects.toThrow(
      /sleep must be a function/,
    );
  });
});
