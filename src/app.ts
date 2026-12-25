import { Command } from "commander";
import { registerAdbCommand, runAdbCommand } from "./features/adb/adb.route.ts";
import { isExpoCompanion, registerEasCommand, runEasCommand } from "./features/eas/eas.route.ts";
import { registerEmulatorCommand, runEmulatorCommand } from "./features/emulator/emulator.route.ts";
import { registerExpoCommand } from "./features/expo/expo.route.ts";
import { registerGhCommand, runGhCommand } from "./features/gh/gh.route.ts";
import { gitCommandRouter } from "./features/git/git.route.ts";
import { logsCommandRouter } from "./features/logs/logs.route.ts";
import { registerPm2Command, runPm2Command } from "./features/pm2/pm2.route.ts";
import { registerSimctlCommand, runSimctlCommand } from "./features/simctl/simctl.route.ts";

export class App {
  private program: Command;

  constructor() {
    this.program = new Command();
  }

  /** Configures VH and dispatches a command from the process arguments. */
  async initialiazeCommandar(): Promise<void> {
    this.program.name("vh").description("VH Helper CLI").version("1.0.1");
    this.registerAllCommands();

    const [, , command, ...args] = process.argv;
    if (command === "gh") {
      // Forward native gh flags and separators before Commander can consume them.
      process.exitCode = await runGhCommand(args);
      return;
    }
    if (command === "eas" || (command === "git" && args[0] === "eas")
      || (command === "expo" && isExpoCompanion(args[0]))) {
      // Preserve native flags and separators, including JSON and credential-related options.
      process.exitCode = await runEasCommand(command === "git" ? args.slice(1) : args);
      return;
    }
    if (command === "pm2") {
      process.exitCode = await runPm2Command(args);
      return;
    }
    if (command === "adb") {
      // Preserve ADB global flags, remote shell arguments, and native separators.
      process.exitCode = await runAdbCommand(args);
      return;
    }
    if (command === "simctl") {
      // Preserve Xcode flags, spawned process arguments, and native separators.
      process.exitCode = await runSimctlCommand(args);
      return;
    }
    if (command === "emulator") {
      process.exitCode = await runEmulatorCommand(args);
      return;
    }
    this.program.parse();
  }

  registerAllCommands() {
    gitCommandRouter.register(this.program);
    registerGhCommand(this.program);
    registerExpoCommand(this.program);
    registerEasCommand(this.program);
    registerPm2Command(this.program);
    registerAdbCommand(this.program);
    registerEmulatorCommand(this.program);
    registerSimctlCommand(this.program);
    logsCommandRouter.register(this.program);
  }
}

export default new App();
