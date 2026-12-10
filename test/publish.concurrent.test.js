const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { runPublish, callsByPage } = require("./support/harness");
const expected = require("./support/expected");
const { helpers } = require("./support/load");

test("concurrency 3: same calls per page, pages overlap, data never mixed up", async () => {
  const run = await runPublish({ concurrency: 3 });
  assert.equal(run.error, null);

  // Pages really ran at the same time, never more than 3 calls at once,
  // and the calls of one page never overlapped
  assert.ok(run.maxInFlight > 1, `max in flight was ${run.maxInFlight}`);
  assert.ok(run.maxInFlight <= 3, `max in flight was ${run.maxInFlight}`);
  assert.equal(run.overlapInPage, false);

  // Same calls per page as with concurrency 1
  const byPage = callsByPage(run.calls);
  for (const [pageRel, calls] of Object.entries(expected)) {
    assert.deepEqual(byPage[pageRel], calls, pageRel);
  }

  // Shared folder checks ran once each, even with pages racing for them
  const folderGets = run.calls
    .filter((c) => / spo folder get /.test(c.command))
    .map((c) => /--folderUrl "([^"]+)"/.exec(c.command)[1])
    .sort();
  assert.deepEqual(folderGets, ["/PublishedContent/artifacts", "/sitepages/artifacts"]);

  // Every web part update used that page's own data file
  for (const p of run.pages.filter((pg) => !pg.skip)) {
    const wpCalls = run.calls.filter(
      (c) => c.webPartData && c.page === p.rel
    );
    assert.equal(wpCalls.length, 1, p.rel);
    const data = wpCalls[0].webPartData;
    assert.ok(
      data.serverProcessedContent.searchablePlainTexts.searchableContent.includes(p.marker),
      `${p.rel} got another page's web part data`
    );
    assert.equal(
      data.properties.fileUrl,
      `/sites/test/PublishedContent/artifacts/${path.basename(p.rel)}`
    );
  }

  // Every markdown upload had that page's own content and file name, even
  // for the two pages called same.md
  for (const p of run.pages.filter((pg) => !pg.skip)) {
    const uploads = run.calls.filter((c) => c.uploadContent && c.page === p.rel);
    assert.equal(uploads.length, 1, p.rel);
    assert.equal(uploads[0].uploadName, path.basename(p.rel));
  }

  // Progress lines carry the page name
  assert.ok(run.progress.length > 0);
  for (const line of run.progress) {
    assert.match(line, /^\[[^\]]+\.md\] /);
  }
  assert.ok(run.progress.includes("[skipped.md] Skipped (unchanged): skipped.md"));

  // Stats and cleanEnd input are complete
  assert.equal(helpers.StatusHelper.getPages(), 6);
  assert.equal(helpers.StatusHelper.getRetries(), 0);
  assert.deepEqual(helpers.PagesHelper.getUntouchedPages(), ["artifacts/orphan.aspx"]);

  assert.deepEqual(run.tempLeft, []);
});
