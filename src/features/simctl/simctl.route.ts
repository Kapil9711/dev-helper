/** Registers simulator shortcuts and forwards native Xcode simctl arguments. */
import { spawn } from "node:child_process";
import { constants } from "node:os";
import { resolve } from "node:path";
import type { Command } from "commander";
import { prompt } from "../../shared/helpers/prompt/prompt.ts";

const menu = [
  { value: "devices", label: "List available simulators" },
  { value: "runtimes", label: "List simulator runtimes" },
  { value: "devicetypes", label: "List simulator device types" },
  { value: "boot", label: "Boot a simulator" },
  { value: "shutdown", label: "Shut down a simulator" },
  { value: "logs", label: "Stream simulator logs" },
  { value: "screenshot", label: "Capture a screenshot" },
  { value: "help", label: "Show native simctl help" },
];

/** Adds the simctl entry point to the supplied VH command group. */
export function registerSimctlCommand(program: Command): void {
  program.command("simctl")
    .description("Manage Apple simulators using Xcode's simctl")
    .argument("[command...]", "Native simctl command and options");
}

/** Launches xcrun simctl with native arguments and returns its exit status. */
export async function runSimctlCommand(args: string[]): Promise<number> {
  if (!args.length) {
    args = process.stdin.isTTY && process.stdout.isTTY && !process.env.CI
      ? await chooseShortcut()
      : ["help"];
  }
  return runXcrun(args);
}

async function chooseShortcut(): Promise<string[]> {
  const command = await prompt.select({ message: "Choose a Simulator operation", options: menu });
  if (command === "devices") return ["list", "devices", "available"];
  if (command === "runtimes" || command === "devicetypes") return ["list", command];
  if (command === "help") return ["help"];

  const defaultDevice = command === "boot" ? "" : "booted";
  const device = (await prompt.input({
    message: "Simulator name or UDID",
    placeholder: defaultDevice || undefined,
    validate: (input) => {
      const target = input?.trim() || defaultDevice;
      if (!target || target.startsWith("-")) return "Enter a simulator name or UDID.";
    },
  })).trim() || defaultDevice;

  if (command === "logs") return ["spawn", device, "log", "stream"];
  if (command === "screenshot") {
    const file = await prompt.input({
      message: "Screenshot output path",
      placeholder: "screenshot.png",
    });
    return ["io", device, "screenshot", resolve(file.trim() || "screenshot.png")];
  }
  return [command, device];
}

function runXcrun(args: string[]): Promise<number> {
  return new Promise((resolveStatus) => {
    const child = spawn("xcrun", ["simctl", ...args], { stdio: "inherit" });
    child.once("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") {
        console.error("Could not find xcrun on PATH. simctl requires Xcode selected as the active developer directory.");
        resolveStatus(127);
        return;
      }
      console.error(`Could not start xcrun: ${error.message}`);
      resolveStatus(126);
    });
    child.once("close", (code, signal) => {
      resolveStatus(code ?? (signal ? 128 + constants.signals[signal] : 1));
    });
  });
}
