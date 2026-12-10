const test = require("node:test");
const assert = require("node:assert/strict");
const { runPublish } = require("./support/harness");
const { helpers } = require("./support/load");

test("concurrency 3 with continueOnError: every page runs, the step fails at the end", async () => {
  const failing = "artifacts/description.md";
  const run = await runPublish({
    concurrency: 3,
    continueOnError: true,
    failOn: (command, pageRel) => pageRel === failing && / spo file add /.test(command),
  });

  assert.ok(run.error instanceof Error);
  assert.match(run.error.message, /^1 of 7 page\(s\) failed to publish:/);
  assert.match(run.error.message, /\ndescription\.md: Error: simulated failure$/);

  // All other pages were published
  for (const p of run.pages.filter((pg) => !pg.skip && pg.rel !== failing)) {
    assert.ok(
      run.calls.some((c) => c.page === p.rel && / spo page set .*--publish/.test(c.command)),
      `${p.rel} was published`
    );
  }
  assert.equal(helpers.StatusHelper.getPages(), 5);
  // processedPages still has every page that was seen
  assert.deepEqual(helpers.PagesHelper.getUntouchedPages(), ["artifacts/orphan.aspx"]);
});
