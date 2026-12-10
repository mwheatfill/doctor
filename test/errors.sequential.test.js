const test = require("node:test");
const assert = require("node:assert/strict");
const { runPublish } = require("./support/harness");

test("concurrency 1 without continueOnError: stops at the failing page, as before", async () => {
  const failing = "artifacts/description.md";
  const run = await runPublish({
    concurrency: 1,
    continueOnError: false,
    failOn: (command, pageRel) => pageRel === failing && / spo file add /.test(command),
  });
  assert.match(String(run.error.message || run.error), /simulated failure/);
  const pagesWithCalls = [...new Set(run.calls.map((c) => c.page).filter(Boolean))];
  assert.deepEqual(pagesWithCalls, ["artifacts/unchanged.md", "artifacts/description.md"]);
});
