export interface PoolFailure<T> {
  item: T;
  index: number;
  error: any;
}

export interface PoolOptions {
  /**
   * When true, no new items are started after the first failure. Items that
   * are already running are always allowed to finish.
   */
  stopOnError: boolean;
}

/**
 * Run the worker over the items with at most `limit` items in flight.
 * Items are started in order. The returned promise never rejects: it
 * resolves once every started item has settled, with the failures in the
 * order they happened.
 */
export async function runPool<T>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<void>,
  options: PoolOptions
): Promise<PoolFailure<T>[]> {
  const failures: PoolFailure<T>[] = [];
  let next = 0;
  let stopped = false;

  const lane = async () => {
    while (!stopped && next < items.length) {
      const index = next++;
      try {
        await worker(items[index], index);
      } catch (error) {
        failures.push({ item: items[index], index, error });
        if (options.stopOnError) {
          stopped = true;
        }
      }
    }
  };

  const lanes = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: lanes }, () => lane()));
  return failures;
}
