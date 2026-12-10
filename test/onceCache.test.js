const test = require("node:test");
const assert = require("node:assert/strict");
const { helpers } = require("./support/load");

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("concurrent callers with the same key run the task once", async () => {
  const cache = new helpers.OnceCache();
  let runs = 0;
  await Promise.all(Array.from({ length: 5 }, () => cache.run("a", async () => {
    runs++;
    await wait(5);
  })));
  assert.equal(runs, 1);
  await cache.run("a", async () => { runs++; });
  assert.equal(runs, 1, "done keys are not run again");
});

test("a failed task is not remembered; a waiting caller tries again", async () => {
  const cache = new helpers.OnceCache();
  let runs = 0;
  const first = cache.run("k", async () => {
    runs++;
    await wait(5);
    throw new Error("first fails");
  });
  const second = cache.run("k", async () => {
    runs++;
  });
  await assert.rejects(first, /first fails/);
  await second;
  assert.equal(runs, 2);
  assert.equal(cache.has("k"), true);
});
