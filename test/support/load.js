// Loads the compiled helpers (run `npm run build` first) with two stubs:
// - telemetry is replaced by a no-op module, so nothing is ever sent
// - every CLI call goes to a function the test provides, so no process is
//   started and nothing reaches Microsoft 365
const path = require("path");

const dist = path.join(__dirname, "..", "..", "dist");

const appInsightsPath = require.resolve(path.join(dist, "helpers", "AppInsights.js"));
require.cache[appInsightsPath] = {
  id: appInsightsPath,
  filename: appInsightsPath,
  loaded: true,
  exports: {
    __esModule: true,
    default: {
      trackEvent() {},
      trackException() {},
      flush() {},
    },
  },
};

const execAsyncModule = require(path.join(dist, "utils", "execAsync.js"));

let handler = async (command) => {
  throw new Error(`No CLI stub set for: ${command}`);
};

// execScript calls execAsync(command) and reads { stdout, stderr }
execAsyncModule.execAsync = (command) => handler(command);

const helpers = require(path.join(dist, "helpers"));

module.exports = {
  helpers,
  /**
   * Set the function that answers CLI calls. It gets the full command line
   * and returns the stdout string (or throws like a failed process).
   */
  setCli(fn) {
    handler = async (command) => ({ stdout: await fn(command), stderr: "" });
  },
};
