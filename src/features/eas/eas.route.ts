/** Routes native EAS commands and companion tools without reparsing their arguments. */
import { spawn } from "node:child_process";
import { constants } from "node:os";
import type { Command } from "commander";
import { prompt } from "../../shared/helpers/prompt/prompt.ts";

const companions = new Map([
  ["doctor", "expo-doctor"],
  ["expo-doctor", "expo-doctor"],
  ["modules", "expo-modules"],
  ["expo-modules", "expo-modules"],
]);

const menu = [
  { value: "whoami", label: "Show the active account" },
  { value: "login", label: "Sign in to Expo" },
  { value: "logout", label: "Sign out of Expo" },
  { value: "account:usage", label: "Show account usage" },
  { value: "build", label: "Start a build" },
  { value: "build:list", label: "List builds" },
  { value: "update", label: "Publish an update" },
  { value: "submit", label: "Submit a build" },
  { value: "project:info", label: "Show project information" },
  { value: "--help", label: "Show EAS CLI help" },
];

/** Lists an EAS entry point in the supplied command group's help. */
export function registerEasCommand(parent: Command): void {
  parent.command("eas")
    .description("Run Expo Application Services and companion CLI commands")
    .argument("[command...]", "EAS command and options");
}

/** Lists companion command shortcuts in the Expo command group's help. */
export function registerExpoCompanions(expo: Command): void {
  expo.command("doctor").alias("expo-doctor")
    .description("Check Expo project health").argument("[args...]");
  expo.command("modules").alias("expo-modules")
    .description("Generate or check native Expo module definitions").argument("[args...]");
}

/** Returns whether the command names one of the companion tools. */
export function isExpoCompanion(command: string): boolean {
  return companions.has(command);
}

/** Runs the selected EAS or companion command and returns its exit status. */
export async function runEasCommand(args: string[]): Promise<number> {
  if (!args.length) {
    const choice = process.stdin.isTTY && process.stdout.isTTY && !process.env.CI
      ? await prompt.select({ message: "Choose an EAS CLI operation", options: menu })
      : "--help";
    args = [choice];
  }

  const [command, ...options] = args;
  const companion = companions.get(command);
  if (companion) return runCli("npx", [companion, ...options]);
  return runCli("eas", easArguments(command, options));
}

function easArguments(command: string, options: string[]): string[] {
  if (command === "configure") return ["build:configure", ...options];
  if (command === "metadata:generate") return ["metadata:pull", ...options];
  if (command !== "login" && command !== "account:login") return [command, ...options];

  // WHY: VH's requested -b shorthand means no browser, while native EAS uses -b to enable it.
  const separator = options.indexOf("--");
  return [command, ...options.map((option, index) =>
    option === "-b" && (separator < 0 || index < separator) ? "--no-browser" : option,
  )];
}

function runCli(executable: "npx" | "eas", args: string[]): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(executable, args, { stdio: "inherit" });
    child.once("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") {
        const install = executable === "eas"
          ? "Install EAS CLI with npm install -g eas-cli."
          : "Install Node.js and npm to use Expo companion commands.";
        console.error(`Could not find ${executable} on PATH. ${install}`);
        resolve(127);
        return;
      }
      console.error(`Could not start ${executable}: ${error.message}`);
      resolve(126);
    });
    child.once("close", (code, signal) => {
      resolve(code ?? (signal ? 128 + constants.signals[signal] : 1));
    });
  });
}
