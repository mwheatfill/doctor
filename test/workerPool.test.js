const test = require("node:test");
const assert = require("node:assert/strict");
const { helpers } = require("./support/load");
const { runPool } = helpers;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("runs every item once, whatever order they finish in", async () => {
  const items = [30, 5, 20, 1, 15, 10, 25, 2];
  const done = [];
  const failures = await runPool(items, 3, async (ms, index) => {
    await wait(ms);
    done.push(index);
  }, { stopOnError: true });
  assert.deepEqual(failures, []);
  assert.deepEqual([...done].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.notDeepEqual(done, [0, 1, 2, 3, 4, 5, 6, 7], "finish order should differ from start order");
});

test("never runs more than the limit at once, and reaches it", async () => {
  let running = 0;
  let max = 0;
  await runPool(Array.from({ length: 20 }, (_, i) => i), 4, async () => {
    running++;
    max = Math.max(max, running);
    await wait(Math.random() * 5);
    running--;
  }, { stopOnError: false });
  assert.equal(max, 4);
});

test("limit 1 runs items strictly in order", async () => {
  const log = [];
  await runPool([1, 2, 3, 4], 1, async (item) => {
    log.push(`start ${item}`);
    await wait(5 - item);
    log.push(`end ${item}`);
  }, { stopOnError: true });
  assert.deepEqual(log, [
    "start 1", "end 1", "start 2", "end 2", "start 3", "end 3", "start 4", "end 4",
  ]);
});

test("stopOnError: no new items after a failure, running items finish", async () => {
  const started = [];
  const finished = [];
  const failures = await runPool([0, 1, 2, 3, 4, 5], 3, async (item) => {
    started.push(item);
    if (item === 1) {
      await wait(1);
      throw new Error("boom");
    }
    await wait(20);
    finished.push(item);
  }, { stopOnError: true });

  assert.equal(failures.length, 1);
  assert.equal(failures[0].index, 1);
  assert.equal(failures[0].error.message, "boom");
  assert.deepEqual(started.sort(), [0, 1, 2], "nothing started after the failure");
  assert.deepEqual(finished.sort(), [0, 2], "items in flight were allowed to finish");
});

test("without stopOnError every item runs and all failures are returned", async () => {
  const started = [];
  const failures = await runPool([0, 1, 2, 3, 4, 5], 2, async (item) => {
    started.push(item);
    await wait(2);
    if (item % 2 === 1) throw `string error ${item}`;
  }, { stopOnError: false });
  assert.deepEqual(started.sort(), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(failures.map((f) => f.index).sort(), [1, 3, 5]);
  assert.equal(failures[0].error, "string error 1");
});

test("empty list resolves right away", async () => {
  assert.deepEqual(await runPool([], 4, async () => {}, { stopOnError: true }), []);
});
