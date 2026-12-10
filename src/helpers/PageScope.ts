import { AsyncLocalStorage } from "async_hooks";
import { Subscriber } from "rxjs";

export interface PageScopeState {
  /**
   * Label used to prefix log lines (the page file name). Null keeps the
   * existing log format.
   */
  label: string | null;
  /**
   * Work that must run in file order once all pages are done (navigation
   * hierarchy updates). Null runs the work immediately.
   */
  deferred: Array<() => void> | null;
}

const storage = new AsyncLocalStorage<PageScopeState>();

/**
 * Per-page context that follows the async calls made while one page is
 * processed. Only used when pages are processed concurrently; with
 * concurrency 1 there is no scope and everything behaves as before.
 */
export class PageScope {
  public static run<T>(state: PageScopeState, fn: () => Promise<T>): Promise<T> {
    return storage.run(state, fn);
  }

  public static current(): PageScopeState | undefined {
    return storage.getStore();
  }

  /**
   * Prefix a log line with the current page label, if there is one
   */
  public static prefix(message: string): string {
    const state = storage.getStore();
    return state && state.label ? `[${state.label}] ${message}` : message;
  }

  /**
   * Run the callback now, or queue it on the current page when the page
   * scope collects deferred work
   */
  public static defer(fn: () => void) {
    const state = storage.getStore();
    if (state && state.deferred) {
      state.deferred.push(fn);
    } else {
      fn();
    }
  }

  /**
   * Wrap a Listr observer so that progress lines carry the page label
   */
  public static observer(observer: Subscriber<string>): Subscriber<string> {
    const wrapped = Object.create(observer) as Subscriber<string>;
    wrapped.next = (value: string) => observer.next(PageScope.prefix(value));
    return wrapped;
  }
}
