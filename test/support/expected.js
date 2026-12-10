// Expected CLI calls per page (file mode, existing pages have the markdown
// web part). Shared calls (list, folders) are checked separately.
const EXISTING_UNCHANGED = [
  "spo page get",
  "spo file add",
  "spo page control set",
  "spo listitem set --SourceHash",
  "spo page set --publish",
  "spo listitem set --Description",
];

module.exports = {
  "artifacts/unchanged.md": EXISTING_UNCHANGED,
  "artifacts/a/same.md": EXISTING_UNCHANGED,
  "artifacts/b/same.md": EXISTING_UNCHANGED,
  "artifacts/description.md": [
    "spo page get",
    "spo page set --description",
    "spo file add",
    "spo page control set",
    "spo listitem set --SourceHash",
    "spo page set --publish",
    "spo listitem set --Description",
  ],
  "artifacts/header.md": [
    "spo page get",
    "spo page header set",
    "spo file add",
    "spo page control set",
    "spo listitem set --SourceHash",
    "spo page set --publish",
    "spo listitem set --Description",
  ],
  // New page: same calls as before this change
  "artifacts/new.md": [
    "spo page get --metadataOnly",
    "spo page add --description",
    "spo page header set",
    "spo page get",
    "spo file add",
    "spo page section add",
    "spo page clientsidewebpart add",
    "spo page get --metadataOnly",
    "spo listitem set --SourceHash",
    "spo page set --publish",
    "spo listitem set --Description",
  ],
};
