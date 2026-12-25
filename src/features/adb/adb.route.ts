/** Registers Android Debug Bridge shortcuts and forwards native ADB arguments. */
import { spawn } from "node:child_process";
import { constants } from "node:os";
import { resolve } from "node:path";
import type { Command } from "commander";
import { prompt } from "../../shared/helpers/prompt/prompt.ts";

const menu = [
  { value: "devices", label: "List connected devices" },
  { value: "server-status", label: "Show ADB server status" },
  { value: "connect", label: "Connect to a wireless device" },
  { value: "pair", label: "Pair using a wireless debugging code" },
  { value: "install", label: "Install an APK" },
  { value: "shell", label: "Open a device shell" },
  { value: "logcat", label: "Stream device logs" },
  { value: "help", label: "Show native ADB help" },
];

/** Adds the ADB entry point to the supplied VH command group. */
export function registerAdbCommand(program: Command): void {
  program.command("adb")
    .description("Run Android Debug Bridge commands and device shortcuts")
    .argument("[command...]", "ADB global options, command, and arguments");
}

/** Runs the installed ADB CLI, returning its exit status and preserving its streams. */
export async function runAdbCommand(args: string[]): Promise<number> {
  if (!args.length) {
    args = process.stdin.isTTY && process.stdout.isTTY && !process.env.CI
      ? await chooseShortcut()
      : ["help"];
  }
  return runAdb(args);
}

async function chooseShortcut(): Promise<string[]> {
  const command = await prompt.select({ message: "Choose an ADB operation", options: menu });
  if (command === "devices") return ["devices", "-l"];
  if (command === "install") {
    const apk = await prompt.input({
      message: "APK path",
      validate: (value) => value?.trim() ? undefined : "Enter an APK path.",
    });
    return ["install", resolve(apk.trim())];
  }
  if (command === "connect" || command === "pair") {
    const endpoint = await prompt.input({
      message: command === "pair" ? "Pairing address (host:port)" : "Device address (host[:port])",
      validate: (value) => /^[^-\s]\S*$/.test(value?.trim() ?? "") ? undefined : "Enter a device address.",
    });
    // WHY: Native ADB reads the pairing code through the inherited terminal.
    return [command, endpoint.trim()];
  }
  return [command];
}

function runAdb(args: string[]): Promise<number> {
  return new Promise((resolveStatus) => {
    const child = spawn("adb", args, { stdio: "inherit" });
    child.once("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") {
        console.error("Could not find adb on PATH. Install Android SDK Platform Tools and add its directory to PATH.");
        resolveStatus(127);
        return;
      }
      console.error(`Could not start ADB: ${error.message}`);
      resolveStatus(126);
    });
    child.once("close", (code, signal) => {
      resolveStatus(code ?? (signal ? 128 + constants.signals[signal] : 1));
    });
  });
}
