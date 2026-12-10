import { join } from "path";
import * as arg from "arg";
import * as kleur from "kleur";
import * as inquirer from "inquirer";
import { CommandArguments } from "@models";
import { Command } from "@commands";
import { existsAsync, readFileAsync } from "@utils";

export class OptionsHelper {
  /**
   * Highest number of pages processed at the same time
   */
  public static readonly MAX_CONCURRENCY = 8;

  /**
   * Validate the concurrency value. Returns 1 when it is not set, caps it at
   * MAX_CONCURRENCY, and throws when it is not a whole number of 1 or more.
   * @param value
   */
  public static normalizeConcurrency(value: any): number {
    if (typeof value === "undefined" || value === null || value === "") {
      return 1;
    }
    const parsed = typeof value === "number" ? value : Number(value);
    if (!Number.isInteger(parsed) || parsed < 1) {
      throw new Error(
        `The '--concurrency' value must be a whole number of 1 or more (received "${value}").`
      );
    }
    return Math.min(parsed, OptionsHelper.MAX_CONCURRENCY);
  }

  /**
   * Fetch the config stored in the current project
   */
  public static async fetchConfig(): Promise<any> {
    const configPath = join(process.cwd(), "doctor.json");
    if (await existsAsync(configPath)) {
      const config = await readFileAsync(configPath, { encoding: "utf-8" });
      if (config) {
        return JSON.parse(config);
      }
    }
    return {};
  }

  /**
   * Retrieve all arguments for doctor
   */
  public static getArgs() {
    return {
      "--auth": String,
      "--username": String,
      "--password": String,
      "--tenant": String,
      "--appId": String,
      "--certificateBase64Encoded": String,
      "--commandName": String,
      "--folder": String,
      "--url": String,
      "--library": String,
      "--webPartTitle": String,
      "--outputFolder": String,
      "--pageTemplate": String,

      "--overwriteImages": Boolean,

      "--cleanStart": Boolean,
      "--cleanEnd": Boolean,
      "--cleanScope": String,
      "--cleanQuickLaunch": Boolean,
      "--cleanTopNavigation": Boolean,

      "--debug": Boolean,
      "--confirm": Boolean,
      "--continueOnError": Boolean,
      "--retryWhenFailed": Boolean,

      "--disableComments": Boolean,
      "--disableTracking": Boolean,

      "--useFileMode": Boolean,
      "--artifactLibrary": String,

      "--skipExistingPages": Boolean,
      "--skipExisting": Boolean,
      "--skipPages": Boolean,
      "--skipNavigation": Boolean,
      "--skipSiteDesign": Boolean,

      "--force": Boolean,

      "--concurrency": Number,

      "-a": "--auth",
      "-f": "--folder",
      "-u": "--url",
    };
  }

  /**
   * Parse command arguments
   * @param options
   * @param rawArgs
   */
  public static parseArguments(
    options: any,
    rawArgs: string[]
  ): CommandArguments {
    const args = arg(this.getArgs(), {
      argv: rawArgs.slice(2),
      permissive: true,
    });

    return {
      task: args._[0]
        ? args._[0].startsWith("--help")
          ? "help"
          : args._[0]
        : null,
      auth: (args["--auth"] as any) || options["auth"] || "deviceCode",
      overwriteImages:
        (args["--overwriteImages"] as any) ||
        options["overwriteImages"] ||
        false,
      username: args["--username"] || options["username"] || null,
      password: args["--password"] || options["password"] || null,
      tenant: args["--tenant"] || options["tenant"] || null,
      appId: args["--appId"] || options["appId"] || null,
      certificateBase64Encoded:
        args["--certificateBase64Encoded"] ||
        options["certificateBase64Encoded"] ||
        null,
      commandName:
        args["--commandName"] || options["commandName"] || "localm365",
      webUrl: args["--url"] || options["url"] || null,
      startFolder: args["--folder"] || options["folder"] || "./src",
      startFolderRel: args["--folder"] || options["folder"] || "./src",
      assetLibrary:
        args["--library"] || options["library"] || "Shared Documents",
      webPartTitle:
        args["--webPartTitle"] ||
        options["webPartTitle"] ||
        ((args["--useFileMode"] || options["useFileMode"]) ? "magic-markdown" : "doctor-placeholder"),
      skipPrecheck:
        (args["--skipPrecheck"] as any) || options["skipPrecheck"] || false,
      skipExistingPages:
        (args["--skipExistingPages"] as any) ||
        options["skipExistingPages"] ||
        false,
      continueOnError:
        (args["--continueOnError"] as any) ||
        options["continueOnError"] ||
        false,
      retryWhenFailed:
        (args["--retryWhenFailed"] as any) ||
        options["retryWhenFailed"] ||
        false,
      disableTracking: args["--disableTracking"] || false,
      menu: options["menu"] || null,
      debug:
        (process.env.DEBUG && process.env.DEBUG === "true") ||
        args["--debug"] ||
        false,
      cleanEnd: args["--cleanEnd"] || false,
      cleanStart: args["--cleanStart"] || false,
      cleanScope: args["--cleanScope"] || options["cleanScope"] || null,
      confirm: args["--confirm"] || false,
      outputFolder: args["--outputFolder"] || "",
      siteDesign: options["siteDesign"] || null,
      markdown: options["markdown"] || null,
      multilingual: options["multilingual"] || null,
      tocLevels:
        options["markdown"] && options["markdown"]["tocLevels"]
          ? options["markdown"]["tocLevels"]
          : [1, 2, 3, 4],
      shortcodesFolder:
        options["markdown"] && options["markdown"]["shortcodesFolder"]
          ? options["markdown"]["shortcodesFolder"]
          : "./shortcodes",
      skipPages: args["--skipPages"] || false,
      skipNavigation: args["--skipNavigation"] || false,
      skipSiteDesign: args["--skipSiteDesign"] || false,
      cleanQuickLaunch:
        args["--cleanQuickLaunch"] || options["cleanQuickLaunch"] || false,
      cleanTopNavigation:
        args["--cleanTopNavigation"] || options["cleanTopNavigation"] || false,
      force: args["--force"] || options["force"] || false,
      concurrency:
        typeof args["--concurrency"] !== "undefined"
          ? args["--concurrency"]
          : typeof options["concurrency"] !== "undefined"
          ? options["concurrency"]
          : 1,
      pageTemplate: args["--pageTemplate"] || options["pageTemplate"] || null,
      disableComments:
        args["--disableComments"] || options["disableComments"] || false,
      useFileMode:
        args["--useFileMode"] || options["useFileMode"] || false,
      artifactLibrary:
        args["--artifactLibrary"] || options["artifactLibrary"] || "Published Content",
      magicMarkdownWebPartId: options["magicMarkdownWebPartId"] || "a9d2dac1-3301-4740-ba9a-daeef91c2143",
    };
  }

  /**
   * Prompt for missing parameters
   * @param options
   */
  public static async promptForMissingArgs(options: CommandArguments) {
    const questions = [];

    if (!options.task) {
      questions.push({
        type: "list",
        name: "task",
        message: "Which command do you want to execute?",
        choices: [...Object.keys(Command)],
      });
    }

    if (!options.startFolder) {
      questions.push({
        type: "input",
        name: "startFolder",
        message: "In which folder are your markdown files located?",
        validate: async (input: any) => {
          const folderPath = join(process.cwd(), input);
          if (!(await existsAsync(folderPath))) {
            console.log(``);
            console.log(
              kleur.red(
                `The specified folder "${folderPath}" doesn't exist. Please specify another folder.`
              )
            );
            return false;
          }
          return true;
        },
      });
    }

    if (options.auth && options.auth === "password" && !options.username) {
      questions.push({
        type: "input",
        name: "username",
        message: "What is the username?",
      });
    }

    if (options.auth && options.auth === "password" && !options.password) {
      questions.push({
        type: "password",
        name: "password",
        message: "What is the password?",
      });
    }

    if (options.cleanEnd && !options.confirm) {
      const scopeMsg = options.cleanScope
        ? ` within "${options.cleanScope}"`
        : "";
      questions.push({
        type: "confirm",
        name: "confirm",
        message: `Are you sure you want to clean up all pages${scopeMsg} which have not been touched?`,
        default: false,
      });
    }

    if (options.cleanStart && !options.confirm) {
      questions.push({
        type: "confirm",
        name: "confirm",
        message: "Are you sure you want to clean up all pages and assets?",
        default: false,
      });
    }

    try {
      const answers = await inquirer.prompt(questions);

      return {
        ...options,
        task: options.task || answers.task,
        username: options.username || answers.username,
        password: options.password || answers.password,
        startFolder: join(
          process.cwd(),
          options.startFolder || answers.startFolder
        ),
        confirm: options.confirm || answers.confirm,
      };
    } catch (e) {
      throw e.message;
    }
  }
}
