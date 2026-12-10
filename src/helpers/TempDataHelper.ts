import * as fg from "fast-glob";
import { randomBytes } from "crypto";
import { join } from "path";
import { Logger } from ".";
import { CliCommand } from "./CliCommand";
import { existsAsync, mkdirAsync, rmAsync, writeFileAsync } from "@utils";

export class TempDataHelper {
  /**
   * Create data in the temp folder. Every call gets its own file
   * (wpData-<name>-<random>.json) so pages processed at the same time never
   * share a web part data file.
   * @param data
   * @param nameHint page file name used to make the temp file recognisable
   */
  public static async create(data: any, nameHint?: string): Promise<string> {
    const tempPath = await TempDataHelper.ensureTempFolder();
    Logger.debug(`Creating temp data in folder: ${tempPath}`);

    const tempFilePath = join(
      tempPath,
      TempDataHelper.uniqueName("wpData", nameHint, ".json")
    );
    await writeFileAsync(tempFilePath, JSON.stringify(data, null, 2), {
      encoding: "utf-8",
    });
    return tempFilePath;
  }

  /**
   * Create a new, empty folder with a unique name in the temp folder
   * @param nameHint
   */
  public static async createFolder(nameHint?: string): Promise<string> {
    const tempPath = await TempDataHelper.ensureTempFolder();
    const folderPath = join(
      tempPath,
      TempDataHelper.uniqueName("upload", nameHint, "")
    );
    await mkdirAsync(folderPath, { recursive: true });
    return folderPath;
  }

  /**
   * Remove a temp file or folder created by this helper. Kept on debug runs,
   * just like clear() keeps the temp folder.
   * @param path
   */
  public static async remove(path: string) {
    if (!path || (CliCommand.options && CliCommand.options.debug)) {
      return;
    }
    try {
      await rmAsync(path, { recursive: true, force: true });
    } catch (e) {
      // Best-effort cleanup, clear() removes the whole temp folder at the end
    }
  }

  /**
   * Build a file or folder name that is unique per call
   * @param prefix
   * @param nameHint
   * @param extension
   */
  public static uniqueName(
    prefix: string,
    nameHint: string | undefined,
    extension: string
  ): string {
    const safeHint = nameHint
      ? nameHint.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 80)
      : "";
    const suffix = randomBytes(6).toString("hex");
    return `${prefix}-${safeHint ? `${safeHint}-` : ""}${suffix}${extension}`;
  }

  private static async ensureTempFolder(): Promise<string> {
    const tempPath = join(process.cwd(), "./temp");
    if (!(await existsAsync(tempPath))) {
      // recursive: no error when another page created it in the meantime
      await mkdirAsync(tempPath, { recursive: true });
    }
    return tempPath;
  }

  /**
   * Create a temp. page for multilingual
   * @param data
   * @returns
   */
  public static async createPage(
    originalPath: string,
    fileName: string,
    data: any
  ): Promise<string> {
    Logger.debug(`Creating temp page in folder: ${originalPath}`);

    if (!(await existsAsync(originalPath))) {
      await mkdirAsync(originalPath, { recursive: true });
    }

    const tempFilePath = join(
      originalPath,
      `./${fileName}.machinetranslated.md`
    );
    await writeFileAsync(tempFilePath, data, { encoding: "utf-8" });
    return tempFilePath;
  }

  /**
   * Clear the temp folder
   */
  public static async clear() {
    if (!CliCommand.options.debug) {
      const crntFolder = process.cwd();
      const tempPath = join(crntFolder, "./temp");
      if (await existsAsync(tempPath)) {
        await rmAsync(tempPath, { recursive: true });
      }

      const uniformalStartFolder = crntFolder.replace(/\\/g, "/");
      const files = await fg(
        `${uniformalStartFolder}/**/*.machinetranslated.md`
      );

      if (files && files.length > 0) {
        for (const file of files) {
          await rmAsync(file);
        }
      }
    }
  }
}
