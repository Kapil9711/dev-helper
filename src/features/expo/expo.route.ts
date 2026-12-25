/** Registers the Expo command group and project setup. */
import { Option, type Command } from "commander";
import { prompt } from "../../shared/helpers/prompt/prompt.ts";
import { registerExpoCompanions } from "../eas/eas.route.ts";
import { registerExpoPrebuildCommand } from "./expo-prebuild.route.ts";
import { registerExpoProjectCommands } from "./expo-project.route.ts";
import { registerExpoRunCommands } from "./expo-run.route.ts";
import { registerExpoStartCommand, startExpo } from "./expo-start.route.ts";
import { findExpoProject, readExpoRunner, saveExpoRunner, type ExpoRunner } from "./expo.service.ts";

const runnerCommands = { npx: "npx expo run", yarn: "yarn expo run" };

/** Adds Expo commands to the VH command tree. */
export function registerExpoCommand(program: Command): void {
  const expo = program
    .command("expo")
    .description("Expo project tools")
    .action(() => startExpo({}));

  expo
    .command("setup")
    .description("Choose the Expo runner for this project")
    .addOption(new Option("--runner <runner>", "Save a runner without prompting").choices(["npx", "yarn"]))
    .action(setupExpo);
  registerExpoStartCommand(expo);
  registerExpoPrebuildCommand(expo);
  registerExpoRunCommands(expo);
  registerExpoProjectCommands(expo);
  registerExpoCompanions(expo);
}

async function setupExpo(options: { runner?: ExpoRunner }): Promise<void> {
  try {
    const project = await findExpoProject(process.cwd());
    let runner = options.runner;
    if (runner === undefined) {
      if (!process.stdin.isTTY || !process.stdout.isTTY) {
        throw new Error("Use --runner npx or --runner yarn when running without a terminal.");
      }

      runner = await prompt.select<ExpoRunner>({
        message: "Choose how to run Expo for this project",
        options: [
          { value: "npx", label: runnerCommands.npx },
          { value: "yarn", label: runnerCommands.yarn },
        ],
        initialValue: await readExpoRunner(project.root) ?? project.suggestedRunner,
      });
    }

    const path = await saveExpoRunner(project.root, runner);
    console.log(`Saved ${runnerCommands[runner]} in ${path}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
