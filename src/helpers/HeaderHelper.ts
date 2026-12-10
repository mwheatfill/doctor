import { join, dirname, basename } from "path";
import { CommandArguments, HeaderOptions, Page } from "@models";
import {
  ArgumentsHelper,
  CliCommand,
  FileHelpers,
  FolderHelpers,
  Logger,
  execScript,
} from "@helpers";

/**
 * The values Doctor passes to `spo page header set`
 */
export interface HeaderCommandValues {
  type?: string;
  imageUrl?: string;
  altText?: string;
  translateX?: number;
  translateY?: number;
  layout?: string;
  textAlignment?: string;
  showTopicHeader?: boolean;
  topicHeader?: string;
  showPublishDate?: boolean;
  authors?: string[];
}

// Id of the title area (banner) web part, see the CLI's page header set
const TITLE_AREA_WEB_PART_ID = "cbe7b0a9-3504-44dd-a3a3-0e5cacd07788";

export class HeaderHelper {
  /**
   * Set the page header based on the settings in the page's front matter
   * @param filePath
   * @param webUrl
   * @param slug
   * @param header
   * @param options
   * @param isCopy
   * @param existingPage full page data (spo page get) read before this call,
   *        used to skip the header update when nothing would change
   * @param pageTitle the title the page has after createPageIfNotExists
   */
  public static async set(
    filePath: string,
    webUrl: string,
    slug: string,
    header: HeaderOptions,
    options: CommandArguments,
    isCopy: boolean = false,
    existingPage: Page | null = null,
    pageTitle: string | null = null
  ) {
    const { assetLibrary, startFolder, overwriteImages } = options;

    Logger.debug(`Setting the page header for ${slug}`);

    let setPageHeader = `spo page header set --webUrl "${webUrl}" --pageName "${slug}"`;
    const headerLength = setPageHeader.length;
    const values: HeaderCommandValues = {};

    if (header) {
      if (header.type) {
        setPageHeader = `${setPageHeader} --type "${header.type}"`;
        values.type = header.type;
      }

      if (header.image) {
        const imgDirectory = join(dirname(filePath), dirname(header.image));
        const imgPath = join(dirname(filePath), header.image);

        const uniStartPath = startFolder.replace(/\\/g, "/");
        const folders = imgDirectory
          .replace(/\\/g, "/")
          .replace(uniStartPath, "")
          .split("/");
        let crntFolder = assetLibrary;

        // Start folder creation process
        crntFolder = await FolderHelpers.create(crntFolder, folders, webUrl);
        await FileHelpers.create(crntFolder, imgPath, webUrl, overwriteImages);

        const imgUrl = FileHelpers.getRelUrl(
          webUrl,
          `${crntFolder}/${basename(header.image)}`
        );
        setPageHeader = `${setPageHeader} --imageUrl "${imgUrl}"`;
        values.imageUrl = imgUrl;

        if (header.altText) {
          setPageHeader = `${setPageHeader} --altText "${header.altText}"`;
          values.altText = header.altText;
        }

        if (typeof header.translateX !== "undefined") {
          setPageHeader = `${setPageHeader} --translateX "${header.translateX}"`;
          values.translateX = header.translateX;
        }

        if (typeof header.translateY !== "undefined") {
          setPageHeader = `${setPageHeader} --translateY "${header.translateY}"`;
          values.translateY = header.translateY;
        }
      }

      if (header.layout) {
        setPageHeader = `${setPageHeader} --layout "${header.layout}"`;
        values.layout = header.layout;
      }

      if (header.textAlignment) {
        setPageHeader = `${setPageHeader} --textAlignment "${header.textAlignment}"`;
        values.textAlignment = header.textAlignment;
      }

      if (header.showTopicHeader) {
        setPageHeader = `${setPageHeader} --showTopicHeader`;
        values.showTopicHeader = true;
      }

      if (header.topicHeader) {
        setPageHeader = `${setPageHeader} --topicHeader "${header.topicHeader}"`;
        values.topicHeader = header.topicHeader;
      }

      if (header.showPublishDate) {
        setPageHeader = `${setPageHeader} --showPublishDate`;
        values.showPublishDate = true;
      }

      if (header.authors) {
        setPageHeader = `${setPageHeader} --authors "${header.authors.join(
          ","
        )}"`;
        values.authors = header.authors;
      }
    }

    if (header || (!header && !isCopy)) {
      // Check if header is changed
      if (headerLength === setPageHeader.length) {
        return;
      }

      if (
        existingPage &&
        HeaderHelper.isUnchanged(existingPage, values, pageTitle)
      ) {
        Logger.debug(
          `The page header of ${slug} already has these values, skipping the header update`
        );
        return;
      }

      await execScript(
        ArgumentsHelper.parse(`${setPageHeader}`),
        CliCommand.getRetry()
      );
    }
  }

  /**
   * True when `spo page header set` with these values would not change the
   * page, so the call can be skipped. It returns false whenever it cannot
   * tell, so the header is then set as before.
   *
   * The expected value of every header property the command manages is the
   * value Doctor passes, or else the default the CLI uses: CLI 3.x resets
   * properties that are not passed to these defaults, newer versions keep
   * the current value. Requiring the current value to equal the default
   * makes the call a no-op for both.
   *
   * Compared:
   * - the title area web part in ListItemAllFields.LayoutWebpartsContent
   *   (must be the standard title area with no custom image):
   *   title, layoutType, textAlignment, showTopicHeader, topicHeader,
   *   showPublishDate
   * - the page fields: Title, and the topic header field (_TopicHeader)
   *   when a topic header is passed
   * - authors, when passed, against the byline stored in the title area
   *   web part (authorByline, or authors[].upn/email/id); when the web
   *   part does not carry a byline the header is always set
   *
   * Never skipped when a header type, image, alt text or image position is
   * passed, or when the title area lives in the page canvas instead of
   * LayoutWebpartsContent.
   * @param page full page data from `spo page get`
   * @param values values Doctor passes to `spo page header set`
   * @param pageTitle the page title after createPageIfNotExists
   */
  public static isUnchanged(
    page: Page,
    values: HeaderCommandValues,
    pageTitle: string | null
  ): boolean {
    if (
      values.type ||
      typeof values.imageUrl !== "undefined" ||
      typeof values.altText !== "undefined" ||
      typeof values.translateX !== "undefined" ||
      typeof values.translateY !== "undefined"
    ) {
      return false;
    }

    const fields: any = page && page.ListItemAllFields;
    if (!fields || !pageTitle || fields.Title !== pageTitle) {
      return false;
    }

    if (typeof fields.LayoutWebpartsContent !== "string") {
      return false;
    }

    let layoutWebParts: any;
    try {
      layoutWebParts = JSON.parse(fields.LayoutWebpartsContent);
    } catch {
      return false;
    }
    if (!Array.isArray(layoutWebParts) || layoutWebParts.length !== 1) {
      return false;
    }

    const titleArea = layoutWebParts[0];
    const current = titleArea && titleArea.properties;
    if (!current || (titleArea.id && titleArea.id !== TITLE_AREA_WEB_PART_ID)) {
      return false;
    }

    // A custom image (imageSourceType 2) would be reset by CLI 3.x
    if (current.imageSourceType !== 4) {
      return false;
    }

    const expected: { [key: string]: string | boolean } = {
      title: pageTitle,
      layoutType: values.layout || "FullWidthImage",
      textAlignment: values.textAlignment || "Left",
      showTopicHeader: !!values.showTopicHeader,
      topicHeader: values.topicHeader || "",
      showPublishDate: !!values.showPublishDate,
    };
    for (const key of Object.keys(expected)) {
      if (current[key] !== expected[key]) {
        return false;
      }
    }

    if (
      typeof values.topicHeader !== "undefined" &&
      fields.OData__TopicHeader !== values.topicHeader
    ) {
      return false;
    }

    if (typeof values.authors !== "undefined") {
      const currentAuthors = HeaderHelper.currentAuthors(current);
      const wantedAuthors = values.authors.map(HeaderHelper.normalizeAuthor);
      if (
        !currentAuthors ||
        currentAuthors.length !== wantedAuthors.length ||
        currentAuthors.some((author, idx) => author !== wantedAuthors[idx])
      ) {
        return false;
      }
    }

    return true;
  }

  /**
   * Byline stored in the title area web part, or null when there is none
   * @param properties
   */
  private static currentAuthors(properties: any): string[] | null {
    if (Array.isArray(properties.authorByline)) {
      return properties.authorByline.map(HeaderHelper.normalizeAuthor);
    }
    if (Array.isArray(properties.authors)) {
      return properties.authors.map((author: any) =>
        HeaderHelper.normalizeAuthor(
          typeof author === "string"
            ? author
            : author && (author.upn || author.email || author.id)
        )
      );
    }
    return null;
  }

  private static normalizeAuthor(author: any): string {
    return String(author || "")
      .replace(/^i:0#\.f\|membership\|/i, "")
      .trim()
      .toLowerCase();
  }
}
