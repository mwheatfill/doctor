import { Observable } from "rxjs";
import {
  Page,
  PageTemplate,
  File,
  MarkdownSettings,
  CommandArguments,
} from "@models";
import {
  ArgumentsHelper,
  CliCommand,
  execScript,
  FileHelpers,
  FolderHelpers,
  ListHelpers,
  Logger,
  MarkdownHelper,
  PageScope,
  TempDataHelper,
} from "@helpers";

export class PagesHelper {
  private static pages: File[] = [];
  private static processedPages: { [slug: string]: number } = {};

  /**
   * Retrieve all the pages from the current site
   * @param webUrl
   */
  public static async getAllPages(webUrl: string): Promise<void> {
    PagesHelper.pages = await FileHelpers.getAllPages(webUrl, "sitepages");
    Logger.debug(`Existing pages`);
    Logger.debug(PagesHelper.pages);
  }

  /**
   * Find an existing page by slug (e.g. "artifacts/adr-001-foo"). Returns
   * the page record (with SourceHash and other fields) if found, or null.
   * Used by the per-file skip-if-unchanged check before any heavy
   * per-page processing.
   */
  public static findPageBySlug(webUrl: string, slug: string): File | null {
    if (!PagesHelper.pages || PagesHelper.pages.length === 0) {
      return null;
    }
    const relativeUrl = FileHelpers.getRelUrl(webUrl, `sitepages/${slug}`);
    const target = relativeUrl.toLowerCase();
    return (
      PagesHelper.pages.find(
        (p: File) => p.FileRef && p.FileRef.toLowerCase() === target
      ) || null
    );
  }

  /**
   * Register a page as processed by this run. Skipped pages still need
   * to be marked so cleanEnd's getUntouchedPages() doesn't sweep them
   * as orphans. Idempotent — safe to call before createPageIfNotExists.
   */
  public static markProcessed(slug: string, pageId: number): void {
    PagesHelper.processedPages[slug] = pageId;
  }

  /**
   * Cleaning up all the untouched pages
   * @param webUrl
   */
  public static async clean(
    webUrl: string,
    options: CommandArguments
  ): Promise<Observable<string>> {
    return new Observable((observer) => {
      (async () => {
        const untouched = this.getUntouchedPages().filter((slug) => {
          const lowerSlug = slug.toLowerCase();

          if (lowerSlug.startsWith("templates")) {
            return false;
          }

          if (!lowerSlug.endsWith(".aspx")) {
            return false;
          }

          // Scope cleanup to a specific folder when configured
          if (options.cleanScope) {
            const scope = options.cleanScope
              .toLowerCase()
              .replace(/^\/+/, "")
              .replace(/\/+$/, "");
            return lowerSlug.startsWith(`${scope}/`);
          }

          return true;
        });

        if (options.cleanScope) {
          Logger.debug(`Clean scope limited to: ${options.cleanScope}`);
        }
        Logger.debug(`Removing the following files`);
        Logger.debug(untouched);
        for (const slug of untouched) {
          try {
            if (slug) {
              Logger.debug(`Cleaning up page: ${slug}`);
              observer.next(`Cleaning up page: ${slug}`);
              const filePath = `sitepages/${slug}`;
              const relUrl = FileHelpers.getRelUrl(webUrl, filePath);
              await execScript<string>(
                ArgumentsHelper.parse(
                  `spo file remove --webUrl "${webUrl}" --url "${relUrl}" --force`
                ),
                CliCommand.getRetry()
              );
            }
          } catch (e) {
            observer.error(e);
            Logger.debug(e.message);

            if (!options.continueOnError) {
              throw e.message;
            }
          }
        }
        observer.complete();
      })();
    });
  }

  /**
   * Check if the page exists, and if it doesn't it will be created
   * @param webUrl
   * @param slug
   * @param title
   */
  public static async createPageIfNotExists(
    webUrl: string,
    slug: string,
    title: string,
    layout: string = "Article",
    commentsDisabled: boolean = false,
    description: string = "",
    template: string | null = null,
    skipExistingPages: boolean = false
  ): Promise<boolean> {
    try {
      const relativeUrl = FileHelpers.getRelUrl(webUrl, `sitepages/${slug}`);

      if (skipExistingPages) {
        if (PagesHelper.pages && PagesHelper.pages.length > 0) {
          const page = PagesHelper.pages.find(
            (page: File) =>
              page.FileRef.toLowerCase() === relativeUrl.toLowerCase()
          );
          if (page) {
            // Page already existed
            PagesHelper.processedPages[slug] = page.ID;
            Logger.debug(
              `Processed pages: ${JSON.stringify(PagesHelper.processedPages)}`
            );
            return true;
          }
        }
      }

      let pageData: Page | string = await execScript(
        ArgumentsHelper.parse(
          `spo page get --webUrl "${webUrl}" --name "${slug}" --metadataOnly --output json`
        ),
        false
      );
      if (pageData && typeof pageData === "string") {
        pageData = JSON.parse(pageData);
      }

      PagesHelper.processedPages[slug] = (
        pageData as Page
      ).ListItemAllFields.Id;
      Logger.debug(
        `Processed pages: ${JSON.stringify(PagesHelper.processedPages)}`
      );

      Logger.debug(pageData);

      let cmdArgs = ``;

      if (pageData && (pageData as Page).title !== title) {
        cmdArgs = `--title "${title}"`;
      }

      if (pageData && description) {
        cmdArgs = `${cmdArgs} --description "${description}"`;
      }

      if (pageData && (pageData as Page).layoutType !== layout) {
        cmdArgs = `${cmdArgs} --layoutType "${layout}"`;
      }

      if (
        pageData &&
        (pageData as Page).commentsDisabled !== commentsDisabled
      ) {
        cmdArgs = `${cmdArgs} --commentsEnabled ${
          commentsDisabled ? "false" : "true"
        }`;
      }

      if (cmdArgs) {
        await execScript(
          ArgumentsHelper.parse(
            `spo page set --webUrl "${webUrl}" --name "${slug}" ${cmdArgs}`
          ),
          CliCommand.getRetry()
        );
      }

      return true;
    } catch (e) {
      // Check if folders for the file need to be created
      if (slug.split("/").length > 1) {
        const folders = slug.split("/");
        await FolderHelpers.create(
          "sitepages",
          folders.slice(0, folders.length - 1),
          webUrl
        );
      }

      if (template) {
        let templates: PageTemplate[] | string = await execScript(
          ArgumentsHelper.parse(
            `spo page template list --webUrl "${webUrl}" --output json`
          ),
          CliCommand.getRetry()
        );
        if (templates && typeof templates === "string") {
          templates = JSON.parse(templates);
        }

        Logger.debug(templates);

        const pageTemplate = (templates as PageTemplate[]).find(
          (t) => t.Title === template
        );
        if (pageTemplate) {
          const templateUrl = pageTemplate.Url.toLowerCase().replace(
            "sitepages/",
            ""
          );
          await execScript(
            ArgumentsHelper.parse(
              `spo page copy --webUrl "${webUrl}" --sourceName "${templateUrl}" --targetUrl "${slug}"`
            ),
            CliCommand.getRetry()
          );
          await execScript(
            ArgumentsHelper.parse(
              `spo page set --webUrl "${webUrl}" --name "${slug}" --publish`
            ),
            CliCommand.getRetry()
          );
          return await this.createPageIfNotExists(
            webUrl,
            slug,
            title,
            layout,
            commentsDisabled,
            description,
            null,
            skipExistingPages
          );
        } else {
          console.log(
            PageScope.prefix(
              `Template "${template}" not found on the site, will create a default page instead.`
            )
          );
        }
      }

      // File doesn't exist
      await execScript(
        ArgumentsHelper.parse(
          `spo page add --webUrl "${webUrl}" --name "${slug}" --title "${title}" --layoutType "${layout}" ${
            commentsDisabled ? "" : "--commentsEnabled"
          } --description "${description}"`
        ),
        CliCommand.getRetry()
      );

      return false;
    }
  }

  /**
   * Retrieve all the page controls
   * @param webUrl
   * @param slug
   */
  public static async getPageControls(
    webUrl: string,
    slug: string
  ): Promise<string> {
    Logger.debug(`Get page controls for ${slug}`);

    let output = await execScript<any | string>(
      ArgumentsHelper.parse(
        `spo page get --webUrl "${webUrl}" --name "${slug}" --output json`
      ),
      CliCommand.getRetry()
    );
    if (output && typeof output === "string") {
      output = JSON.parse(output);
    }

    Logger.debug(JSON.stringify(output.canvasContentJson || "[]"));
    return output.canvasContentJson || "[]";
  }

  /**
   * Inserts or create the control
   * @param webPartTitle
   * @param markdown
   */
  public static async insertOrCreateControl(
    webPartTitle: string,
    markdown: string,
    slug: string,
    webUrl: string,
    options: CommandArguments,
    wpId: string = null,
    mdOptions: MarkdownSettings | null,
    wasAlreadyParsed: boolean = false,
    tempNameHint?: string
  ) {
    Logger.debug(
      `Insert the markdown webpart for the page ${slug} - Control ID: ${wpId} - Was already parsed: ${wasAlreadyParsed}`
    );

    const wpData = await MarkdownHelper.getJsonData(
      webPartTitle,
      markdown,
      mdOptions,
      options,
      wasAlreadyParsed,
      tempNameHint
    );

    try {
      await PagesHelper.setWebPartData(webUrl, slug, wpId, wpData, "1ef5ed11-ce7b-44be-bc5e-4abd55101d16");
    } finally {
      await TempDataHelper.remove(wpData);
    }
  }

  /**
   * Update the web part when it exists, or add a section and the web part
   * @param webUrl
   * @param slug
   * @param wpId
   * @param wpData path to the web part data file
   * @param webPartId
   */
  private static async setWebPartData(
    webUrl: string,
    slug: string,
    wpId: string | null,
    wpData: string,
    webPartId: string
  ) {
    if (wpId) {
      // Web part needs to be updated
      await execScript(
        ArgumentsHelper.parse(
          `spo page control set --webUrl "${webUrl}" --pageName "${slug}" --id "${wpId}" --webPartData @${wpData}`
        ),
        CliCommand.getRetry()
      );
    } else {
      // Add the web part — ensure page has a section first
      await execScript(
        ArgumentsHelper.parse(
          `spo page section add --webUrl "${webUrl}" --pageName "${slug}" --sectionTemplate OneColumn`
        ),
        CliCommand.getRetry()
      );
      await execScript(
        ArgumentsHelper.parse(
          `spo page clientsidewebpart add --webUrl "${webUrl}" --pageName "${slug}" --webPartId ${webPartId} --webPartData @${wpData} --section 1 --column 1`
        ),
        CliCommand.getRetry()
      );
    }
  }

  /**
   * Inserts or creates the Magic Markdown web part control (file URL mode).
   * Uses the Magic Markdown web part ID and sets fileUrl + searchableContent properties.
   */
  public static async insertOrCreateMagicMarkdownControl(
    webPartTitle: string,
    fileUrl: string,
    markdownContent: string,
    slug: string,
    webUrl: string,
    options: CommandArguments,
    wpId: string = null,
    tocOverrides?: {
      showToc?: boolean;
      tocTitle?: string;
      tocDepth?: number;
      tocCollapsible?: boolean;
    },
    tempNameHint?: string
  ) {
    Logger.debug(
      `Insert Magic Markdown webpart for page ${slug} - fileUrl: ${fileUrl} - Control ID: ${wpId}`
    );

    const wpData = await MarkdownHelper.getMagicMarkdownJsonData(
      webPartTitle,
      fileUrl,
      markdownContent,
      tocOverrides,
      tempNameHint
    );

    try {
      await PagesHelper.setWebPartData(webUrl, slug, wpId, wpData, options.magicMarkdownWebPartId);
    } finally {
      await TempDataHelper.remove(wpData);
    }
  }

  /**
   * Set the page its metadata
   * @param webUrl
   * @param slug
   * @param metadata
   */
  public static async setPageMetadata(
    webUrl: string,
    slug: string,
    metadata: { [fieldName: string]: any } = null
  ) {
    const pageId = await this.getPageId(webUrl, slug);
    const pageList = await ListHelpers.getSitePagesList(webUrl);
    if (pageId && pageList) {
      let metadataCommand: string = `spo listitem set --listId "${pageList.Id}" --id ${pageId} --webUrl "${webUrl}"`;

      if (metadata) {
        for (const fieldName in metadata) {
          metadataCommand = `${metadataCommand} --${fieldName} "${metadata[fieldName]}"`;
        }
      }

      await execScript(
        ArgumentsHelper.parse(metadataCommand),
        CliCommand.getRetry()
      );
    }
  }

  /**
   * Set the page its description
   * @param webUrl
   * @param slug
   * @param description
   */
  public static async setPageDescription(
    webUrl: string,
    slug: string,
    description: string
  ) {
    const pageId = await this.getPageId(webUrl, slug);
    const pageList = await ListHelpers.getSitePagesList(webUrl);
    if (pageId && pageList) {
      // m365 cli's --systemUpdate path embeds the value in a CSOM XML payload.
      // Unescaped XML special characters (notably `&`) in the description
      // trigger "An error occurred while parsing EntityName" failures from
      // SharePoint's XML parser. Escape the value before embedding.
      const safeDescription = PagesHelper.xmlEscape(description);
      await execScript(
        ArgumentsHelper.parse(
          `spo listitem set --listId "${pageList.Id}" --id ${pageId} --webUrl "${webUrl}" --Description "${safeDescription}" --systemUpdate`
        ),
        CliCommand.getRetry()
      );
    }
  }

  /**
   * Escape XML special characters so a string value can be safely embedded
   * in a CSOM XML payload (used by m365 cli's --systemUpdate path).
   */
  private static xmlEscape(s: string): string {
    return s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  /**
   * Publish the page
   * @param webUrl
   * @param slug
   */
  public static async publishPageIfNeeded(webUrl: string, slug: string) {
    const relativeUrl = FileHelpers.getRelUrl(webUrl, `sitepages/${slug}`);
    try {
      await execScript(
        ArgumentsHelper.parse(
          `spo file checkin --webUrl "${webUrl}" --fileUrl "${relativeUrl}"`
        ),
        false
      );
    } catch (e) {
      // Might be that the file doesn't need to be checked in
    }
    await execScript(
      ArgumentsHelper.parse(
        `spo page set --name "${slug}" --webUrl "${webUrl}" --publish`
      ),
      CliCommand.getRetry()
    );
  }

  /**
   * Retrieve the page id
   * @param webUrl
   * @param slug
   */
  private static async getPageId(webUrl: string, slug: string) {
    if (!PagesHelper.processedPages[slug.toLowerCase()]) {
      let pageData: any = await execScript(
        ArgumentsHelper.parse(
          `spo page get --webUrl "${webUrl}" --name "${slug}" --metadataOnly --output json`
        ),
        CliCommand.getRetry()
      );
      if (pageData && typeof pageData === "string") {
        pageData = JSON.parse(pageData);

        Logger.debug(pageData);

        if (pageData.ListItemAllFields && pageData.ListItemAllFields.Id) {
          PagesHelper.processedPages[slug.toLowerCase()] =
            pageData.ListItemAllFields.Id;
          return PagesHelper.processedPages[slug.toLowerCase()];
        }

        return null;
      }
    }

    return PagesHelper.processedPages[slug.toLowerCase()];
  }

  /**
   * Receive all the pages which have not been touched
   */
  private static getUntouchedPages(): string[] {
    let untouched: string[] = [];
    for (const page of PagesHelper.pages) {
      const { FileRef: url } = page;
      const slug = url.toLowerCase().split("/sitepages/")[1];
      if (!PagesHelper.processedPages[slug]) {
        untouched.push(slug);
      }
    }
    return untouched;
  }
}
