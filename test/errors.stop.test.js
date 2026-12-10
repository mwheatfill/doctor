const test = require("node:test");
const assert = require("node:assert/strict");
const { runPublish } = require("./support/harness");

// Without continueOnError and concurrency 3: the failing page stops new
// pages from starting; the pages already running finish; then the step
// fails with the first error.
test("concurrency 3 without continueOnError: in-flight pages finish, no new pages start", async () => {
  const failing = "artifacts/description.md"; // second file in the list
  const run = await runPublish({
    concurrency: 3,
    continueOnError: false,
    // the failing page is fast, the others are slow, so the failure
    // happens while pages 1 and 3 are still running
    delayFor: (command, p) => (p && p.rel === failing ? 1 : 25),
    failOn: (command, pageRel) => pageRel === failing && / spo file add /.test(command),
  });

  assert.ok(run.error, "the step failed");
  assert.match(String(run.error.message || run.error), /simulated failure/);

  const pagesWithCalls = new Set(run.calls.map((c) => c.page).filter(Boolean));
  assert.deepEqual(
    [...pagesWithCalls].sort(),
    ["artifacts/description.md", "artifacts/header.md", "artifacts/unchanged.md"],
    "only the first three pages were started"
  );

  // The two pages that were running were allowed to finish
  for (const rel of ["artifacts/unchanged.md", "artifacts/header.md"]) {
    assert.ok(
      run.calls.some((c) => c.page === rel && /--Description/.test(c.command)),
      `${rel} finished`
    );
  }
  // The failing page stopped at the failed call
  assert.ok(!run.calls.some((c) => c.page === failing && / spo page control set /.test(c.command)));
});
