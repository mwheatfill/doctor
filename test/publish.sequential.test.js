const test = require("node:test");
const assert = require("node:assert/strict");
const { runPublish, callsByPage } = require("./support/harness");
const expected = require("./support/expected");
const { helpers } = require("./support/load");

test("concurrency 1: pages run one after the other with the expected calls", async () => {
  const run = await runPublish({ concurrency: 1 });
  assert.equal(run.error, null);

  // One call at a time
  assert.equal(run.maxInFlight, 1);

  // Each page's calls are contiguous (no interleaving between pages)
  const order = run.calls.map((c) => c.page).filter(Boolean);
  const seen = new Set();
  let previous = null;
  for (const pageRel of order) {
    if (pageRel !== previous) {
      assert.ok(!seen.has(pageRel), `calls for ${pageRel} are not contiguous`);
      seen.add(pageRel);
      previous = pageRel;
    }
  }

  const byPage = callsByPage(run.calls);
  for (const [pageRel, calls] of Object.entries(expected)) {
    assert.deepEqual(byPage[pageRel], calls, pageRel);
  }
  assert.equal(byPage["artifacts/skipped.md"], undefined, "hash match makes no calls");

  // Log format unchanged: no page prefix
  assert.ok(run.progress.length > 0);
  assert.ok(run.progress.every((line) => !line.startsWith("[")));
  assert.ok(run.progress.includes("Skipped (unchanged): skipped.md"));

  assert.equal(helpers.StatusHelper.getPages(), 6);
  assert.equal(helpers.StatusHelper.getRetries(), 0);

  // cleanEnd would only remove the page that has no source file
  assert.deepEqual(helpers.PagesHelper.getUntouchedPages(), ["artifacts/orphan.aspx"]);

  // Per-page temp files are removed after use
  assert.deepEqual(run.tempLeft, []);
});
