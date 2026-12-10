export interface RetrySettings {
  /** Wait before each retry; the length is the maximum number of retries */
  delaysMs: number[];
  /** Random extra wait (0 to jitterMs) added to each delay */
  jitterMs: number;
  sleep: (ms: number) => Promise<void>;
  random: () => number;
}

export interface RetryOptions {
  isRetryable: (error: any) => boolean;
  onRetry?: (retry: number, delayMs: number, error: any) => void;
  settings?: Partial<RetrySettings>;
}

// Throttling: the server rejected the request, so it was not applied
const THROTTLE_PATTERNS: RegExp[] = [
  /\b(?:status\s*code|statuscode|http(?:\s*status)?|status)\s*:?\s*(?:429|503)\b/i,
  /\b(?:429|503)\s*[-:(]?\s*(?:too many requests|service unavailable)/i,
  /throttl/i,
  /too many requests/i,
  /service unavailable/i,
  /server (?:is )?too busy/i,
];

// Connection problems: the request may or may not have been applied
const NETWORK_PATTERNS: RegExp[] = [
  /ECONNRESET/,
  /ETIMEDOUT/,
  /ESOCKETTIMEDOUT/,
  /ECONNABORTED/,
  /EAI_AGAIN/,
  /EPIPE/,
  /socket hang up/i,
  /\b(?:status\s*code|statuscode|http(?:\s*status)?|status)\s*:?\s*(?:502|504)\b/i,
  /bad gateway/i,
  /gateway time-?out/i,
];

// Commands that add something. Repeating one after a connection error
// could add it twice (a second section or web part), so these are only
// retried for throttling.
const NON_IDEMPOTENT_COMMANDS: string[] = [
  "spo page add",
  "spo page copy",
  "spo page section add",
  "spo page clientsidewebpart add",
  "spo page text add",
  "spo navigation node add",
  "spo list add",
  "spo field add",
];

export class RetryHelper {
  /**
   * Defaults: 3 retries after 5 s, 15 s and 45 s, plus up to 1 s of jitter.
   * Tests replace sleep to run without waiting.
   */
  public static settings: RetrySettings = {
    delaysMs: [5000, 15000, 45000],
    jitterMs: 1000,
    sleep: (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
    random: Math.random,
  };

  /**
   * Run the task and retry it while the error is retryable, up to the
   * number of configured delays.
   * @param task
   * @param options
   */
  public static async run<T>(
    task: () => Promise<T>,
    options: RetryOptions
  ): Promise<T> {
    const settings: RetrySettings = {
      ...RetryHelper.settings,
      ...(options.settings || {}),
    };

    for (let attempt = 0; ; attempt++) {
      try {
        return await task();
      } catch (error) {
        if (
          attempt >= settings.delaysMs.length ||
          !options.isRetryable(error)
        ) {
          throw error;
        }

        const delay =
          settings.delaysMs[attempt] +
          Math.floor(settings.random() * settings.jitterMs);
        if (options.onRetry) {
          options.onRetry(attempt + 1, delay, error);
        }
        await settings.sleep(delay);
      }
    }
  }

  /**
   * Text of an error, without the command line itself (it can contain page
   * titles or descriptions that would otherwise match the patterns)
   * @param error
   * @param commandText
   */
  public static errorText(error: any, commandText: string = ""): string {
    let text: string;
    if (typeof error === "string") {
      text = error;
    } else if (error && typeof error.message === "string") {
      text = error.message;
    } else {
      text = String(error);
    }
    if (commandText) {
      text = text.split(commandText).join(" ");
    }
    return text;
  }

  public static isThrottlingError(text: string): boolean {
    return THROTTLE_PATTERNS.some((pattern) => pattern.test(text));
  }

  public static isNetworkError(text: string): boolean {
    return NETWORK_PATTERNS.some((pattern) => pattern.test(text));
  }

  /**
   * True when the command adds something and should not be repeated blindly
   * @param args CLI arguments, e.g. ["spo", "page", "add", ...]
   */
  public static isNonIdempotent(args: string[]): boolean {
    const command = (args || [])
      .slice(0, 4)
      .join(" ")
      .toLowerCase();
    return NON_IDEMPOTENT_COMMANDS.some(
      (prefix) => command === prefix || command.startsWith(`${prefix} `)
    );
  }

  /**
   * Decide whether a failed CLI command is worth another try
   * @param error
   * @param args
   * @param commandText the full command line, removed from the error text
   */
  public static isRetryable(
    error: any,
    args: string[],
    commandText: string = ""
  ): boolean {
    const text = RetryHelper.errorText(error, commandText);
    if (RetryHelper.isThrottlingError(text)) {
      return true;
    }
    if (RetryHelper.isNetworkError(text)) {
      return !RetryHelper.isNonIdempotent(args);
    }
    return false;
  }
}
