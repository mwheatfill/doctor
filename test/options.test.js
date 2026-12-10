const test = require("node:test");
const assert = require("node:assert/strict");
const { helpers } = require("./support/load");
const { OptionsHelper } = helpers;

test("concurrency defaults to 1", () => {
  assert.equal(OptionsHelper.normalizeConcurrency(undefined), 1);
  assert.equal(OptionsHelper.normalizeConcurrency(null), 1);
  assert.equal(OptionsHelper.parseArguments({}, ["node", "doctor", "publish"]).concurrency, 1);
});

test("concurrency comes from the flag, else from doctor.json", () => {
  assert.equal(OptionsHelper.parseArguments({}, ["node", "doctor", "publish", "--concurrency", "4"]).concurrency, 4);
  assert.equal(OptionsHelper.parseArguments({ concurrency: 3 }, ["node", "doctor", "publish"]).concurrency, 3);
  assert.equal(OptionsHelper.parseArguments({ concurrency: 3 }, ["node", "doctor", "publish", "--concurrency", "2"]).concurrency, 2);
});

test("concurrency must be a whole number of 1 or more, capped at 8", () => {
  assert.equal(OptionsHelper.normalizeConcurrency(4), 4);
  assert.equal(OptionsHelper.normalizeConcurrency("6"), 6);
  assert.equal(OptionsHelper.normalizeConcurrency(8), 8);
  assert.equal(OptionsHelper.normalizeConcurrency(20), 8);
  for (const bad of [0, -1, 2.5, NaN, "abc", "4x"]) {
    assert.throws(() => OptionsHelper.normalizeConcurrency(bad), /whole number of 1 or more/, String(bad));
  }
  const parsed = OptionsHelper.parseArguments({}, ["node", "doctor", "publish", "--concurrency", "abc"]).concurrency;
  assert.throws(() => OptionsHelper.normalizeConcurrency(parsed));
});
