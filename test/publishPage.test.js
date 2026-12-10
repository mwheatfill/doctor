const test = require("node:test");
const assert = require("node:assert/strict");
const { helpers, setCli } = require("./support/load");
const { PagesHelper, CliCommand } = helpers;

const WEB = "https://contoso.sharepoint.com/sites/test";

function record(handler) {
  const calls = [];
  setCli(async (command) => {
    calls.push(command.replace(/ --webUrl "[^"]+"/, ""));
    return handler(command, calls.length);
  });
  return calls;
}

test.beforeEach(() => CliCommand.init({ commandName: "m365", retryWhenFailed: false }));

test("publish runs without a check-in first", async () => {
  const calls = record(() => "");
  await PagesHelper.publishPageIfNeeded(WEB, "artifacts/a.aspx");
  assert.deepEqual(calls, ['m365 spo page set --name "artifacts/a.aspx" --publish']);
});

test("a check-out error runs the check-in and publishes again", async () => {
  const calls = record((command, n) => {
    if (n === 1) throw new Error(`Command failed: ${command}\nError: The file "SitePages/artifacts/a.aspx" is checked out for editing by i:0#.f|membership|someone`);
    return "";
  });
  await PagesHelper.publishPageIfNeeded(WEB, "artifacts/a.aspx");
  assert.deepEqual(calls, [
    'm365 spo page set --name "artifacts/a.aspx" --publish',
    'm365 spo file checkin --fileUrl "/sites/test/sitepages/artifacts/a.aspx"',
    'm365 spo page set --name "artifacts/a.aspx" --publish',
  ]);
});

test("other publish errors fail without a check-in", async () => {
  const calls = record((command) => {
    throw new Error(`Command failed: ${command}\nError: Access denied`);
  });
  await assert.rejects(PagesHelper.publishPageIfNeeded(WEB, "artifacts/a.aspx"), /Access denied/);
  assert.equal(calls.length, 1);
});

test("hasDescription compares the exact description", () => {
  const page = { ListItemAllFields: { Description: "Hello & welcome" } };
  assert.equal(PagesHelper.hasDescription(page, "Hello & welcome"), true);
  assert.equal(PagesHelper.hasDescription(page, "Hello &amp; welcome"), false);
  assert.equal(PagesHelper.hasDescription({ ListItemAllFields: {} }, "x"), false);
  assert.equal(PagesHelper.hasDescription({ ListItemAllFields: { Description: null } }, "x"), false);
  assert.equal(PagesHelper.hasDescription(null, "x"), false);
});
