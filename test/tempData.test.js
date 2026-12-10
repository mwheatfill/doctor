const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { helpers } = require("./support/load");
const { TempDataHelper, CliCommand } = helpers;

test.beforeEach(() => {
  process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "doctor-temp-")));
  CliCommand.init({ commandName: "m365", debug: false });
});

test("every web part data file is unique and keeps its own content", async () => {
  const names = Array.from({ length: 25 }, (_, i) => `page-${i % 5}.md`);
  const paths = await Promise.all(
    names.map((name, i) => TempDataHelper.create({ page: i }, name))
  );
  assert.equal(new Set(paths).size, paths.length);
  paths.forEach((file, i) => {
    assert.equal(path.dirname(file), path.join(process.cwd(), "temp"));
    assert.match(path.basename(file), new RegExp(`^wpData-page-${i % 5}\\.md-[0-9a-f]{12}\\.json$`));
    assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { page: i });
  });
});

test("the name hint is made safe for a file name", () => {
  const name = TempDataHelper.uniqueName("wpData", "a b/c:d?.md", ".json");
  assert.match(name, /^wpData-a_b_c_d_\.md-[0-9a-f]{12}\.json$/);
  assert.match(TempDataHelper.uniqueName("wpData", undefined, ".json"), /^wpData-[0-9a-f]{12}\.json$/);
});

test("temp folders are unique, so equal file names do not collide", async () => {
  const [a, b] = await Promise.all([
    TempDataHelper.createFolder("same.md"),
    TempDataHelper.createFolder("same.md"),
  ]);
  assert.notEqual(a, b);
  fs.writeFileSync(path.join(a, "same.md"), "A");
  fs.writeFileSync(path.join(b, "same.md"), "B");
  assert.equal(fs.readFileSync(path.join(a, "same.md"), "utf8"), "A");
  assert.equal(fs.readFileSync(path.join(b, "same.md"), "utf8"), "B");
});

test("remove deletes the file, but keeps it on debug runs", async () => {
  const file = await TempDataHelper.create({ x: 1 }, "x.md");
  CliCommand.init({ commandName: "m365", debug: true });
  await TempDataHelper.remove(file);
  assert.ok(fs.existsSync(file), "kept on debug runs");
  CliCommand.init({ commandName: "m365", debug: false });
  await TempDataHelper.remove(file);
  assert.ok(!fs.existsSync(file));
});

test("clear() still removes the temp folder at the end of the run", async () => {
  await TempDataHelper.create({ x: 1 }, "x.md");
  await TempDataHelper.clear();
  assert.ok(!fs.existsSync(path.join(process.cwd(), "temp")));
});
