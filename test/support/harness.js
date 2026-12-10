// Runs DoctorTranspiler.processMDFiles against a fake site. The fake CLI
// records every call, keeps a small page/file state, and checks that the
// calls of one page never overlap.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createHash } = require("crypto");
const { helpers, setCli } = require("./load");

const WEB_URL = "https://contoso.sharepoint.com/sites/test";
const REL_WEB = "/sites/test";
const TITLE_AREA_ID = "cbe7b0a9-3504-44dd-a3a3-0e5cacd07788";

function titleArea(props) {
  return JSON.stringify([
    {
      id: TITLE_AREA_ID,
      properties: {
        imageSourceType: 4,
        layoutType: "FullWidthImage",
        textAlignment: "Left",
        showTopicHeader: false,
        topicHeader: "",
        showPublishDate: false,
        ...props,
      },
    },
  ]);
}

function page(rel, title, description, extra = {}) {
  return {
    rel,
    title,
    description,
    marker: `marker-${rel.replace(/[^a-z0-9]/gi, "-")}`,
    ...extra,
  };
}

/**
 * The default source pages:
 * - unchanged: same description and header as on the site
 * - description: description differs
 * - header: topic header differs
 * - new: not on the site yet
 * - a/same.md and b/same.md: same file name in two folders
 * - skipped: SourceHash matches, no CLI calls
 */
function defaultPages() {
  return [
    page("artifacts/unchanged.md", "Unchanged page", "Same description"),
    page("artifacts/description.md", "Description page", "New description", {
      siteDescription: "Old description",
    }),
    page("artifacts/header.md", "Header page", "Header description", {
      siteTopicHeader: "Old type",
    }),
    page("artifacts/new.md", "New page", "Brand new", { isNew: true }),
    page("artifacts/a/same.md", "Same name A", "Same A"),
    page("artifacts/b/same.md", "Same name B", "Same B"),
    page("artifacts/skipped.md", "Skipped page", "Skipped", { skip: true }),
  ];
}

function sourceFor(p) {
  return [
    "---",
    `title: ${p.title}`,
    `description: ${p.description}`,
    "metadata:",
    "  ArtifactType: ADR",
    "---",
    "",
    `# ${p.title}`,
    "",
    `Body text with ${p.marker}.`,
    "",
  ].join("\n");
}

function slugFor(p) {
  const folder = path.posix.dirname(p.rel);
  return `${folder}/${p.title.replace(/ /g, "-").toLowerCase()}.aspx`;
}

async function runPublish({
  concurrency = 1,
  continueOnError = false,
  pages = defaultPages(),
  failOn = null, // (command, pageRel) => boolean
  delayFor = () => Math.floor(Math.random() * 8),
} = {}) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "doctor-test-"));
  process.chdir(work);
  const srcRoot = path.join(work, "src");

  const files = [];
  const bySlug = {};
  const byId = {};
  const listItems = [];
  let nextId = 100;

  for (const p of pages) {
    const file = path.join(srcRoot, p.rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const contents = sourceFor(p);
    fs.writeFileSync(file, contents);
    files.push(file);
    p.file = file;
    p.slug = slugFor(p);
    bySlug[p.slug] = p;

    if (!p.isNew) {
      p.id = nextId++;
      byId[p.id] = p;
      listItems.push({
        ID: p.id,
        Title: p.title,
        FileRef: `${REL_WEB}/SitePages/${p.slug}`,
        SourceHash: p.skip
          ? createHash("sha256").update(contents).digest("hex")
          : "old-hash",
      });
    }
  }
  // A page on the site with no source file (what cleanEnd would remove)
  listItems.push({
    ID: 999,
    Title: "Orphan",
    FileRef: `${REL_WEB}/SitePages/artifacts/orphan.aspx`,
    SourceHash: "x",
  });

  const calls = [];
  const inFlightByPage = new Map();
  let inFlight = 0;
  let maxInFlight = 0;
  let overlapInPage = false;

  function pageOfCommand(command) {
    const name = /--(?:name|pageName) "([^"]+)"/.exec(command);
    if (name && bySlug[name[1]]) return bySlug[name[1]];
    const id = /--id (\d+)/.exec(command);
    if (id && byId[id[1]]) return byId[id[1]];
    return null;
  }

  function fakePage(p) {
    const fields = {
      Id: p.id,
      Title: p.title,
      Description: p.siteDescription || p.description,
      PageLayoutType: "Article",
      CommentsDisabled: false,
      LayoutWebpartsContent: titleArea({
        title: p.title,
        showTopicHeader: true,
        topicHeader: p.siteTopicHeader || "ADR",
      }),
      OData__TopicHeader: p.siteTopicHeader || "ADR",
    };
    return {
      ListItemAllFields: fields,
      title: p.title,
      layoutType: "Article",
      commentsDisabled: false,
      canvasContentJson: p.hasWebPart === false
        ? "[]"
        : JSON.stringify([
            { id: `wp-${p.id}`, webPartData: { title: "magic-markdown" } },
          ]),
    };
  }

  setCli(async (command) => {
    const scope = helpers.PageScope.current() || "sequential";
    let p = pageOfCommand(command);
    const call = { command, scope };

    // Content of the files passed to the CLI, read when the call starts
    const wp = /--webPartData @(\S+)/.exec(command);
    if (wp) call.webPartData = JSON.parse(fs.readFileSync(wp[1], "utf8"));
    const upload = /spo file add .*--path "([^"]+)"/.exec(command);
    if (upload) {
      call.uploadName = path.basename(upload[1]);
      call.uploadContent = fs.readFileSync(upload[1], "utf8");
      // The upload has no page name; find the page by its marker text
      p = pages.find((pg) => call.uploadContent.includes(pg.marker)) || null;
    }
    call.page = p ? p.rel : null;
    calls.push(call);

    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    const pageCount = (inFlightByPage.get(scope) || 0) + 1;
    inFlightByPage.set(scope, pageCount);
    if (scope !== "sequential" && pageCount > 1) overlapInPage = true;

    try {
      await new Promise((r) => setTimeout(r, delayFor(command, p)));

      if (failOn && failOn(command, p ? p.rel : null, call)) {
        call.failed = true;
        throw new Error(`Command failed: ${command}\nError: simulated failure`);
      }

      if (/^m365 spo list list /.test(command)) {
        return JSON.stringify([
          { Id: "list-1", Title: "Site Pages", Url: `${REL_WEB}/SitePages` },
        ]);
      }
      if (/^m365 spo listitem list /.test(command)) {
        return JSON.stringify(listItems);
      }
      if (/^m365 spo page get /.test(command)) {
        if (!p || p.isNew) {
          if (p && p.created) {
            return JSON.stringify({ ...fakePage(p), canvasContentJson: "[]" });
          }
          throw new Error(`Command failed: ${command}\nError: File Not Found.`);
        }
        const data = fakePage(p);
        if (/--metadataOnly/.test(command)) delete data.canvasContentJson;
        return JSON.stringify(data);
      }
      if (/^m365 spo page add /.test(command)) {
        p.created = true;
        p.id = nextId++;
        byId[p.id] = p;
        return "";
      }
      if (/^m365 spo folder get /.test(command)) {
        return JSON.stringify({ Exists: true });
      }
      return "";
    } finally {
      inFlight--;
      inFlightByPage.set(scope, inFlightByPage.get(scope) - 1);
    }
  });

  const options = {
    webUrl: WEB_URL,
    startFolder: srcRoot,
    useFileMode: true,
    artifactLibraryFolder: "PublishedContent",
    assetLibrary: "PublishedContent",
    webPartTitle: "magic-markdown",
    magicMarkdownWebPartId: "a9d2dac1-3301-4740-ba9a-daeef91c2143",
    commandName: "m365",
    concurrency,
    continueOnError,
    retryWhenFailed: false,
    debug: false,
    force: false,
    skipExistingPages: false,
    disableComments: false,
    tocLevels: [1, 2, 3, 4],
  };
  helpers.CliCommand.init(options);
  helpers.Logger.init(false);

  const output = { navigation: null };
  const progress = [];
  const observable = await helpers.DoctorTranspiler.processMDFiles(
    { files },
    options,
    output
  );
  const result = await new Promise((resolve) => {
    observable.subscribe({
      next: (line) => progress.push(line),
      error: (error) => resolve({ error }),
      complete: () => resolve({ error: null }),
    });
  });

  const tempDir = path.join(work, "temp");
  const tempLeft = fs.existsSync(tempDir) ? fs.readdirSync(tempDir) : [];

  return {
    ...result,
    calls,
    pages,
    progress,
    maxInFlight,
    overlapInPage,
    tempLeft,
    work,
  };
}

/**
 * Short form of a call: "<command> <page>" with the variable bits removed
 */
function shortCall(call) {
  const verb = /^m365 (spo [a-z]+(?: [a-z]+)?(?: [a-z]+)?)/.exec(call.command)[1]
    .replace(/ --.*$/, "")
    .replace(/ -[a-z].*$/, "");
  const flags = [];
  if (/--metadataOnly/.test(call.command)) flags.push("--metadataOnly");
  if (/--publish/.test(call.command)) flags.push("--publish");
  if (/--description/.test(call.command)) flags.push("--description");
  if (/--Description/.test(call.command)) flags.push("--Description");
  if (/--SourceHash/.test(call.command)) flags.push("--SourceHash");
  return [verb, ...flags].join(" ");
}

/**
 * Calls per page, in order, as short strings
 */
function callsByPage(calls) {
  const result = {};
  for (const call of calls) {
    const key = call.page || "(shared)";
    (result[key] = result[key] || []).push(shortCall(call));
  }
  return result;
}

module.exports = { runPublish, callsByPage, shortCall, slugFor, WEB_URL };
