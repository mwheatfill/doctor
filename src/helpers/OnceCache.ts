/**
 * Runs a task once per key. Concurrent callers with the same key wait for
 * the running task instead of starting a second one. A failed task is not
 * remembered, so the next caller (or a waiting caller) tries again, which
 * matches the old check-then-add list behaviour when pages run one by one.
 */
export class OnceCache {
  private done = new Set<string>();
  private running = new Map<string, Promise<void>>();

  public has(key: string): boolean {
    return this.done.has(key);
  }

  public async run(key: string, task: () => Promise<void>): Promise<void> {
    while (!this.done.has(key)) {
      const pending = this.running.get(key);
      if (!pending) {
        break;
      }
      try {
        await pending;
      } catch {
        // The owner failed; loop and try it ourselves
      }
    }

    if (this.done.has(key)) {
      return;
    }

    const promise = task();
    this.running.set(key, promise);
    try {
      await promise;
      this.done.add(key);
    } finally {
      this.running.delete(key);
    }
  }
}
