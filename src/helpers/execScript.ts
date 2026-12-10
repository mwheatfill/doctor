import { CliCommand } from "./CliCommand";
import { spawn } from "cross-spawn";
import { Logger } from "./logger";
import { StatusHelper } from "./StatusHelper";
import { RetryHelper } from "./RetryHelper";
import { execAsync } from "@utils";

// Catch all the errors coming from command execution
process.on("unhandledRejection", (reason, promise) => {
  Logger.debug(`Unhandled Rejection at: ${reason}`);
});

/**
 * Execute script with retry logic.
 *
 * When shouldRetry is true (the retryWhenFailed option), a command that
 * fails with a throttling or connection error is retried up to 3 times,
 * after about 5 s, 15 s and 45 s. Other errors fail right away. Commands
 * that add something (page add, section add, web part add, ...) are only
 * retried for throttling, because after a connection error it is not known
 * whether the first attempt was applied.
 * @param args
 * @param shouldRetry
 * @param shouldSpawn
 * @param toMask
 */
export const execScript = async <T>(
  args: string[] = [],
  shouldRetry: boolean = false,
  shouldSpawn: boolean = false,
  toMask: string[] = []
): Promise<T | any> => {
  const run = () => promiseExecScript<T>(args, shouldSpawn, toMask);
  if (!shouldRetry) {
    return run();
  }

  const commandText = `${CliCommand.getName()} ${args.join(" ")}`;
  return RetryHelper.run(run, {
    isRetryable: (error) => RetryHelper.isRetryable(error, args, commandText),
    onRetry: (retry, delayMs, error) => {
      StatusHelper.addRetry();
      const reason = Logger.mask(
        RetryHelper.errorText(error, commandText).trim().split("\n").pop(),
        toMask
      );
      Logger.debug(
        `Doctor will retry the command in ${Math.round(
          delayMs / 1000
        )} s (retry ${retry} of ${RetryHelper.settings.delaysMs.length}). Reason: ${reason}`
      );
    },
  });
};

const promiseExecScript = async <T>(
  args: string[] = [],
  shouldSpawn: boolean = false,
  toMask: string[] = []
): Promise<T> => {
  return new Promise<T>(async (resolve, reject) => {
    Logger.debug(``);
    const cmdToExec = Logger.mask(
      `${CliCommand.getName()} ${args.join(" ")}`,
      toMask
    );
    Logger.debug(`Command: ${cmdToExec}`);

    if (shouldSpawn) {
      const execution = spawn(CliCommand.getName(), [...args]);

      execution.stdout.on("data", (data) => {
        console.log(`${data}`);
      });

      execution.stdout.on("close", (data: any) => {
        resolve(data);
      });

      execution.stderr.on("data", async (error) => {
        error = Logger.mask(error, toMask);
        reject(new Error(error));
      });
    } else {
      try {
        const { stdout, stderr } = await execAsync(
          `${CliCommand.getName()} ${args.join(" ")}`
        );
        if (stderr) {
          const error = Logger.mask(stderr, toMask);
          reject(new Error(error));
          return;
        }

        resolve(stdout as any as T);
      } catch (e) {
        reject(e.message);
      }
    }
  });
};
