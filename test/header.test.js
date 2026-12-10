const test = require("node:test");
const assert = require("node:assert/strict");
const { helpers } = require("./support/load");
const { HeaderHelper } = helpers;

const TITLE_AREA = "cbe7b0a9-3504-44dd-a3a3-0e5cacd07788";

function pageWith(props = {}, fields = {}, titleArea = {}) {
  return {
    ListItemAllFields: {
      Title: "My page",
      OData__TopicHeader: "ADR",
      LayoutWebpartsContent: JSON.stringify([
        {
          id: TITLE_AREA,
          ...titleArea,
          properties: {
            title: "My page",
            imageSourceType: 4,
            layoutType: "FullWidthImage",
            textAlignment: "Left",
            showTopicHeader: true,
            topicHeader: "ADR",
            showPublishDate: false,
            ...props,
          },
        },
      ]),
      ...fields,
    },
  };
}

const values = { showTopicHeader: true, topicHeader: "ADR" };

test("skips when the page already has the header values", () => {
  assert.equal(HeaderHelper.isUnchanged(pageWith(), values, "My page"), true);
});

test("sets the header when a compared value differs", () => {
  const cases = [
    [pageWith({ topicHeader: "Old" }), "title area topic header"],
    [pageWith({}, { OData__TopicHeader: "Old" }), "topic header field"],
    [pageWith({ showTopicHeader: false }), "showTopicHeader"],
    [pageWith({ title: "Old title" }), "title area title"],
    [pageWith({}, { Title: "Old title" }), "page title"],
    [pageWith({ layoutType: "NoImage" }), "layout not passed, not the default"],
    [pageWith({ textAlignment: "Center" }), "alignment not passed, not the default"],
    [pageWith({ showPublishDate: true }), "publish date not passed, not the default"],
    [pageWith({ imageSourceType: 2 }), "custom image"],
  ];
  for (const [page, label] of cases) {
    assert.equal(HeaderHelper.isUnchanged(page, values, "My page"), false, label);
  }
});

test("compares passed layout, alignment and publish date", () => {
  const page = pageWith({ layoutType: "ColorBlock", textAlignment: "Center", showPublishDate: true });
  const passed = { ...values, layout: "ColorBlock", textAlignment: "Center", showPublishDate: true };
  assert.equal(HeaderHelper.isUnchanged(page, passed, "My page"), true);
  assert.equal(HeaderHelper.isUnchanged(page, { ...passed, layout: "NoImage" }, "My page"), false);
});

test("never skips for header type, image or image position", () => {
  for (const extra of [
    { type: "Default" },
    { imageUrl: "/sites/x/a.png" },
    { altText: "alt" },
    { translateX: 10 },
    { translateY: 0 },
  ]) {
    assert.equal(HeaderHelper.isUnchanged(pageWith(), { ...values, ...extra }, "My page"), false, JSON.stringify(extra));
  }
});

test("does not skip when the page data cannot be compared", () => {
  assert.equal(HeaderHelper.isUnchanged(null, values, "My page"), false);
  assert.equal(HeaderHelper.isUnchanged({}, values, "My page"), false);
  assert.equal(HeaderHelper.isUnchanged(pageWith(), values, null), false);
  assert.equal(HeaderHelper.isUnchanged(pageWith({}, { LayoutWebpartsContent: "[]" }), values, "My page"), false, "title area in canvas");
  assert.equal(HeaderHelper.isUnchanged(pageWith({}, { LayoutWebpartsContent: undefined }), values, "My page"), false);
  assert.equal(HeaderHelper.isUnchanged(pageWith({}, { LayoutWebpartsContent: "{bad json" }), values, "My page"), false);
  assert.equal(HeaderHelper.isUnchanged(pageWith({}, {}, { id: "other-web-part" }), values, "My page"), false);
  const noTopicField = pageWith();
  delete noTopicField.ListItemAllFields.OData__TopicHeader;
  assert.equal(HeaderHelper.isUnchanged(noTopicField, values, "My page"), false);
});

test("authors: compared with the byline in the title area, else the header is set", () => {
  const withAuthors = { ...values, authors: ["Jane@Contoso.com"] };
  assert.equal(HeaderHelper.isUnchanged(pageWith(), withAuthors, "My page"), false, "no byline data");
  assert.equal(
    HeaderHelper.isUnchanged(pageWith({ authorByline: ["i:0#.f|membership|jane@contoso.com"] }), withAuthors, "My page"),
    true
  );
  assert.equal(
    HeaderHelper.isUnchanged(pageWith({ authors: [{ upn: "jane@contoso.com", name: "Jane" }] }), withAuthors, "My page"),
    true
  );
  assert.equal(
    HeaderHelper.isUnchanged(pageWith({ authorByline: ["i:0#.f|membership|john@contoso.com"] }), withAuthors, "My page"),
    false
  );
  assert.equal(
    HeaderHelper.isUnchanged(pageWith({ authorByline: ["jane@contoso.com", "john@contoso.com"] }), withAuthors, "My page"),
    false
  );
});
