/** Registers Android Emulator shortcuts and forwards startup options to the SDK. */
import { execFile, spawn } from "node:child_process";
import { constants as fsConstants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { constants as osConstants, homedir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { promisify } from "node:util";
import type { Command } from "commander";
import { runAdbCommand } from "../adb/adb.route.ts";
import { prompt } from "../../shared/helpers/prompt/prompt.ts";

const missingEmulator = "Could not find an executable Android Emulator. Install it in SDK Manager, then set ANDROID_HOME or add the SDK emulator directory to PATH.";
const capture = promisify(execFile);
const emulatorSerial = /^emulator-\d+$/;

/** Adds the Android Emulator entry point to VH's help. */
export function registerEmulatorCommand(program: Command): void {
  program.command("emulator")
    .description("List, start, and close Android virtual devices")
    .argument("[args...]", "Native Android Emulator arguments");
}

/** Finds and runs the SDK emulator, returning its native exit status. */
export async function runEmulatorCommand(args: string[]): Promise<number> {
  const interactive = process.stdin.isTTY && process.stdout.isTTY && !process.env.CI;
  if (args[0] === "stop") return stopEmulator(args.slice(1), !!interactive);

  let start = false;
  if (!args.length && interactive) {
    const choice = await prompt.select({
      message: "Choose an Android Emulator operation",
      options: [
        { value: "list", label: "List saved Android virtual devices" },
        { value: "start", label: "Start a saved Android virtual device" },
        { value: "stop", label: "Close a running emulator" },
        { value: "help", label: "Show native Emulator help" },
      ],
    });
    if (choice === "stop") return stopEmulator([], true);
    start = choice === "start";
    args = choice === "help" ? ["-help"] : ["-list-avds"];
  }
  let executable: string | undefined;
  try {
    executable = await findEmulator();
  } catch (error) {
    console.error(`Could not locate Android Emulator: ${(error as Error).message}`);
    return 126;
  }
  if (!executable) {
    console.error(missingEmulator);
    return 127;
  }

  if (start) {
    const result = await chooseAvd(executable);
    if (typeof result === "number") return result;
    args = result;
  }
  return runEmulator(executable, args.length ? args : ["-list-avds"]);
}

async function findEmulator(): Promise<string | undefined> {
  const executable = process.platform === "win32" ? "emulator.exe" : "emulator";
  const defaultSdk = process.platform === "darwin"
    ? join(homedir(), "Library", "Android", "sdk")
    : process.platform === "win32"
      ? join(process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "Android", "Sdk")
      : join(homedir(), "Android", "Sdk");
  const pathEntries = (process.env.PATH || "").split(delimiter).filter(Boolean);
  const sdkRoots = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, defaultSdk].filter((root): root is string => !!root);
  const directories = [...pathEntries, ...sdkRoots.map((root) => join(root, "emulator"))];
  for (const directory of new Set(directories)) {
    const candidate = resolve(directory, executable);
    try {
      // Include the file type check because directories can also have execute permission.
      await access(candidate, fsConstants.X_OK);
      if ((await stat(candidate)).isFile()) return candidate;
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (code !== "ENOENT" && code !== "ENOTDIR" && code !== "EACCES" && code !== "EPERM") throw error;
    }
  }
}

async function stopEmulator(args: string[], interactive: boolean): Promise<number> {
  if (args.length === 1 && emulatorSerial.test(args[0])) {
    return runAdbCommand(["-s", args[0], "emu", "kill"]);
  }
  if (args.length || !interactive) {
    console.error("Usage: vh emulator stop <emulator-serial>. Run vh adb devices -l to find the serial.");
    return 1;
  }
  try {
    const { stdout } = await capture("adb", ["devices", "-l"]);
    const options = stdout.split(/\r?\n/).flatMap((line) => {
      const [serial, state, ...details] = line.trim().split(/\s+/);
      if (!emulatorSerial.test(serial) || state !== "device") return [];
      const model = details.find((detail) => detail.startsWith("model:"))?.slice(6);
      return [{ value: serial, label: serial, hint: model }];
    });
    if (!options.length) {
      console.error("No online Android emulators found.");
      return 1;
    }
    const serial = await prompt.select({ message: "Select a running emulator to close", options });
    return runAdbCommand(["-s", serial, "emu", "kill"]);
  } catch (error) {
    const failure = error as Error & { code?: number | string; stderr?: string };
    if (failure.code === "ENOENT") {
      console.error("Could not find adb on PATH. Install Android SDK Platform Tools and add its directory to PATH.");
      return 127;
    }
    console.error(failure.stderr?.trim() || failure.message);
    return typeof failure.code === "number" ? failure.code : 1;
  }
}

async function chooseAvd(executable: string): Promise<string[] | number> {
  try {
    const { stdout } = await capture(executable, ["-list-avds"]);
    const devices = [...new Set(stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean))];
    if (!devices.length) {
      console.error("No saved Android virtual devices. Create one in Android Studio Device Manager.");
      return 1;
    }
    const avd = await prompt.select({
      message: "Select an Android virtual device",
      options: devices.map((name) => ({ value: name, label: name })),
    });
    return ["-avd", avd];
  } catch (error) {
    const failure = error as Error & { code?: number | string; stderr?: string };
    console.error(failure.stderr?.trim() || failure.message);
    return typeof failure.code === "number" ? failure.code : 1;
  }
}

function runEmulator(executable: string, args: string[]): Promise<number> {
  return new Promise((resolveStatus) => {
    const child = spawn(executable, args, { stdio: "inherit" });
    child.once("error", (error: NodeJS.ErrnoException) => {
      console.error(error.code === "ENOENT" ? missingEmulator : `Could not start Android Emulator: ${error.message}`);
      resolveStatus(error.code === "ENOENT" ? 127 : 126);
    });
    child.once("close", (code, signal) => {
      resolveStatus(code ?? (signal ? 128 + osConstants.signals[signal] : 1));
    });
  });
}
