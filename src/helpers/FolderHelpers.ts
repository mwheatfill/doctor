import { CliCommand, ArgumentsHelper, execScript, Logger } from "@helpers";
import { OnceCache } from "./OnceCache";

export class FolderHelpers {
  // Folders checked or created during this run. Concurrent pages that need
  // the same folder wait for one check/create instead of racing.
  private static checkedFolders = new OnceCache();

  /**
   * Create new folders
   * @param crntFolder
   * @param folders
   * @param webUrl
   */
  public static async create(
    crntFolder: string,
    folders: string[],
    webUrl: string
  ) {
    for (const folder of folders) {
      // Check if folder exists
      const folderToProcess = `/${crntFolder}/${folder}`;
      if (folder) {
        Logger.debug(`Folder: ${folder} - Folder path: ${folderToProcess}`);

        await this.checkedFolders.run(folderToProcess, async () => {
          try {
            let scriptData: any = await execScript(
              ArgumentsHelper.parse(
                `spo folder get --webUrl "${webUrl}" --folderUrl "${folderToProcess}" -o json`
              ),
              false
            );

            if (scriptData && typeof scriptData === "string") {
              scriptData = JSON.parse(scriptData);
            }

            if (!scriptData && !scriptData.Exists) {
              throw "Folder doesn't seem to exist yet";
            }
          } catch (e) {
            try {
              await execScript(
                ArgumentsHelper.parse(
                  `spo folder add --webUrl "${webUrl}" --parentFolderUrl "/${crntFolder}" --name "${folder}"`
                ),
                CliCommand.getRetry()
              );
            } catch (addErr) {
              // Folder may already exist (race condition or get-check failure) — ignore
              const errMsg = addErr && (addErr.message || String(addErr));
              if (!errMsg.includes("already exists")) {
                throw addErr;
              }
              Logger.debug(`Folder "${folder}" already exists, continuing`);
            }
          }
        });

        crntFolder = `${crntFolder}/${folder}`;
      }
    }

    return crntFolder;
  }
}
