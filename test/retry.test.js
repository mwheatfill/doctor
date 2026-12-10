const test = require("node:test");
const assert = require("node:assert/strict");
const { helpers, setCli } = require("./support/load");
const { RetryHelper, execScript, CliCommand, StatusHelper } = helpers;

const failed = (command, message) =>
  new Error(`Command failed: m365 ${command}\nError: ${message}`);

test("throttling and connection errors are retryable", () => {
  const args = ["spo", "page", "get", "--webUrl", "https://x"];
  for (const message of [
    "Request failed with status code 429",
    "Request failed with status code 503",
    "HTTP 429 Too Many Requests",
    "The request has been throttled",
    "Service Unavailable",
    "The server is too busy",
    "read ECONNRESET",
    "connect ETIMEDOUT 1.2.3.4:443",
    "socket hang up",
    "Request failed with status code 504",
    "getaddrinfo EAI_AGAIN contoso.sharepoint.com",
  ]) {
    assert.equal(RetryHelper.isRetryable(new Error(message), args), true, message);
  }
});

test("other errors are not retried", () => {
  const args = ["spo", "page", "get"];
  for (const message of [
    "File Not Found.",
    "Access denied. You do not have permission to perform this action",
    "Unrecognized key: \"fileUrl\"",
    "Log in to Microsoft 365 first",
    "List item 429 does not exist",
    "Request failed with status code 404",
    "Request failed with status code 500",
  ]) {
    assert.equal(RetryHelper.isRetryable(new Error(message), args), false, message);
  }
});

test("errors thrown as strings are classified too", () => {
  assert.equal(RetryHelper.isRetryable("Error: read ECONNRESET", ["spo", "file", "add"]), true);
  assert.equal(RetryHelper.isRetryable("Error: File Not Found.", ["spo", "file", "add"]), false);
});

test("words in the command line itself do not trigger a retry", () => {
  const args = ["spo", "page", "set", "--description", '"Too many requests are throttled"'];
  const commandText = `m365 ${args.join(" ")}`;
  const error = new Error(`Command failed: ${commandText}\nError: Access denied`);
  assert.equal(RetryHelper.isRetryable(error, args, commandText), false);
});

test("commands that add something are retried for throttling only", () => {
  for (const args of [
    ["spo", "page", "add", "--webUrl", "x"],
    ["spo", "page", "section", "add", "--webUrl", "x"],
    ["spo", "page", "clientsidewebpart", "add", "--webUrl", "x"],
    ["spo", "page", "copy", "--webUrl", "x"],
    ["spo", "navigation", "node", "add", "--webUrl", "x"],
  ]) {
    assert.equal(RetryHelper.isNonIdempotent(args), true, args.join(" "));
    assert.equal(RetryHelper.isRetryable(new Error("read ECONNRESET"), args), false, args.join(" "));
    assert.equal(RetryHelper.isRetryable(new Error("status code 429"), args), true, args.join(" "));
  }
  for (const args of [
    ["spo", "page", "set", "--name", "x"],
    ["spo", "page", "control", "set"],
    ["spo", "listitem", "set"],
    ["spo", "file", "add", "--overwrite"],
    ["spo", "page", "header", "set"],
  ]) {
    assert.equal(RetryHelper.isNonIdempotent(args), false, args.join(" "));
  }
});

test("RetryHelper.run waits 5 s, 15 s, 45 s plus jitter, then gives up", async () => {
  const waits = [];
  let attempts = 0;
  await assert.rejects(
    RetryHelper.run(
      async () => {
        attempts++;
        throw new Error("status code 429");
      },
      {
        isRetryable: () => true,
        settings: { sleep: async (ms) => waits.push(ms), random: () => 0.5 },
      }
    ),
    /429/
  );
  assert.equal(attempts, 4, "first try plus 3 retries");
  assert.deepEqual(waits, [5500, 15500, 45500]);
});

test("RetryHelper.run stops at the first error that is not retryable", async () => {
  let attempts = 0;
  await assert.rejects(
    RetryHelper.run(
      async () => {
        attempts++;
        throw new Error(attempts === 1 ? "ECONNRESET" : "Not found");
      },
      {
        isRetryable: (e) => /ECONNRESET/.test(e.message),
        settings: { sleep: async () => {}, random: () => 0 },
      }
    ),
    /Not found/
  );
  assert.equal(attempts, 2);
});

test("execScript retries a throttled command and counts the retries", async (t) => {
  CliCommand.init({ commandName: "m365", retryWhenFailed: true });
  const saved = RetryHelper.settings;
  const waits = [];
  RetryHelper.settings = { ...saved, sleep: async (ms) => waits.push(ms), random: () => 0 };
  t.after(() => (RetryHelper.settings = saved));

  let attempts = 0;
  setCli(async (command) => {
    attempts++;
    if (attempts <= 2) throw failed("spo page get", "Request failed with status code 429");
    return "ok";
  });
  const before = StatusHelper.getRetries();
  const result = await execScript(["spo", "page", "get", "--name", '"x"'], true);
  assert.equal(result, "ok");
  assert.equal(attempts, 3);
  assert.deepEqual(waits, [5000, 15000]);
  assert.equal(StatusHelper.getRetries() - before, 2);
});

test("execScript does not retry when retryWhenFailed is off, or for other errors", async (t) => {
  const saved = RetryHelper.settings;
  RetryHelper.settings = { ...saved, sleep: async () => {} };
  t.after(() => (RetryHelper.settings = saved));

  let attempts = 0;
  setCli(async () => {
    attempts++;
    throw failed("spo page get", "Request failed with status code 429");
  });
  await assert.rejects(execScript(["spo", "page", "get"], false));
  assert.equal(attempts, 1);

  attempts = 0;
  setCli(async () => {
    attempts++;
    throw failed("spo page get", "File Not Found.");
  });
  await assert.rejects(execScript(["spo", "page", "get"], true));
  assert.equal(attempts, 1);

  attempts = 0;
  setCli(async () => {
    attempts++;
    throw failed("spo page section add", "read ECONNRESET");
  });
  await assert.rejects(execScript(["spo", "page", "section", "add"], true));
  assert.equal(attempts, 1, "no blind retry of an add after a connection error");
});
