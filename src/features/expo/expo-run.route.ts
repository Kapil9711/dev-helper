/** Registers local Android and iOS builds and collects their Expo options. */
import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { Option, type Command } from "commander";
import { prompt } from "../../shared/helpers/prompt/prompt.ts";
import { findExpoProject, readExpoRunner, runProjectExpo } from "./expo.service.ts";

type Platform = "android" | "ios";
type RunValue = string | boolean;
type Selection = [Option, RunValue];

const common = [
  ["-d, --device [device]", "Select a device by name or ID, or open Expo's picker"],
  ["--no-build-cache", "Clear the native build cache"],
  ["--no-install", "Skip installing project dependencies"],
  ["--no-bundler", "Skip starting Metro"],
] as const;

const options = {
  android: [
    ["--variant <variant>", "Gradle build variant, such as release"],
    ["-p, --port <port>", "Metro port"],
    ["-o, --output <dir>", "Copy the built artifact to a directory"],
    ["--binary <path>", "Install an existing APK"],
    ["--active-arch-only", "Build for the ABI of a connected device (use its ADB serial with -d)"],
  ],
  ios: [
    ["--configuration <configuration>", "Xcode build configuration, such as Release"],
    ["--simulator [name]", "Choose a simulator by name or open Expo's device picker"],
    ["--scheme <scheme>", "Xcode scheme to build"],
    ["--binary <path>", "Install an existing .app bundle"],
    ["--xcconfig <path>", "Apply an Xcode build settings file"],
  ],
} as const;

const labels = { android: "Android", ios: "iOS" };
const runFile = promisify(execFile);

/** Adds both native run subcommands to the supplied Expo command group. */
export function registerExpoRunCommands(expo: Command): void {
  for (const platform of ["android", "ios"] as const) {
    const command = expo.command(`run:${platform}`)
      .description(`Build and run the Expo app on ${labels[platform]}`);
    const flags = [...options[platform], ...common].map(([flag, description]) => new Option(flag, description));
    for (const flag of flags) command.addOption(flag);
    command.action((values: Record<string, RunValue>) => runExpo(platform, flags, command, values));
  }
}

function valueError(flag: Option, value: string): string | undefined {
  if (flag.required && !value.trim()) return "Enter a value.";
  if (flag.long === "--port" && (!/^\d+$/.test(value) || Number(value) > 65535)) {
    return "Enter a port from 0 to 65535.";
  }
}

async function promptOptions(platform: Platform, flags: Option[]): Promise<Selection[]> {
  const chosen = await prompt.multiselect({
    message: `Select ${labels[platform]} build options`,
    options: flags.map((flag) => ({ value: flag, label: flag.flags, hint: flag.description })),
    required: false,
  });

  const selections: Selection[] = [];
  for (const flag of chosen) {
    if (!flag.required && !flag.optional) {
      selections.push([flag, true]);
      continue;
    }
    const value = await prompt.input({
      message: flag.optional ? `${flag.long} (leave blank for Expo's picker)` : flag.flags,
      validate: (input) => valueError(flag, input?.trim() ?? ""),
    });
    selections.push([flag, value.trim() || true]);
  }
  return selections;
}

function assembleOptions(platform: Platform, selections: Selection[]) {
  const args: string[] = [`run:${platform}`];
  const chosen = new Map(selections.map(([option, value]) => [option.long, value]));
  if (chosen.has("--device") && chosen.has("--simulator")) {
    throw new Error("Choose either --device or --simulator.");
  }
  const binary = chosen.get("--binary");
  if (platform === "android" && typeof binary === "string" && /\.aab$/i.test(binary)) {
    throw new Error("Use an installable APK with --binary. Android App Bundles require conversion to APKs.");
  }
  if (binary && (chosen.has("--active-arch-only") || chosen.has("--xcconfig"))) {
    throw new Error("--binary skips compilation. Remove --active-arch-only or --xcconfig to install it.");
  }

  for (const [flag, value] of selections) {
    const error = typeof value === "string" ? valueError(flag, value) : undefined;
    if (error) throw new Error(error);
    const name = flag.long;
    if (!name || name === "--xcconfig" || name === "--active-arch-only") continue;
    if (name === "--device" && chosen.has("--active-arch-only")) continue;
    args.push(name === "--simulator" ? "--device" : name);
    if (typeof value === "string") args.push(value);
  }
  return { args, chosen };
}

async function androidDevice(root: string, device: RunValue | undefined) {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  const adb = sdk ? resolve(sdk, "platform-tools", process.platform === "win32" ? "adb.exe" : "adb") : "adb";
  try {
    const target = typeof device === "string" ? ["-s", device] : [];
    const { stdout } = await runFile(adb, [...target, "get-serialno"], { cwd: root });
    const serial = stdout.trim();
    if (!serial || serial === "unknown") throw new Error("No device serial returned.");
    const result = await runFile(adb, ["-s", serial, "shell", "getprop", "ro.product.cpu.abi"], { cwd: root });
    const abi = result.stdout.trim();
    if (!/^[\w-]+$/.test(abi)) throw new Error("No valid device ABI returned.");
    return { serial, abi };
  } catch (error) {
    throw new Error(`Could not read the Android device ABI. Connect one device or supply its ADB serial with -d. ${(error as Error).message}`);
  }
}

async function runExpo(platform: Platform, flags: Option[], command: Command, values: Record<string, RunValue>) {
  try {
    const project = await findExpoProject(process.cwd());
    const runner = await readExpoRunner(project.root) ?? project.suggestedRunner;
    let selections: Selection[] = flags
      .filter((flag) => command.getOptionValueSource(flag.attributeName()) === "cli")
      .map((flag) => [flag, values[flag.attributeName()]]);
    if (!selections.length && process.stdin.isTTY && process.stdout.isTTY) {
      selections = await promptOptions(platform, flags);
    }
    const { args, chosen } = assembleOptions(platform, selections);
    const env = { ...process.env };
    const xcconfig = chosen.get("--xcconfig");
    // WHY: xcodebuild reads this override from its environment.
    if (typeof xcconfig === "string") env.XCODE_XCCONFIG_FILE = resolve(project.root, xcconfig);
    if (chosen.has("--active-arch-only")) {
      const { serial, abi } = await androidDevice(project.root, chosen.get("--device"));
      // WHY: A JVM system property takes precedence over the ABI list in gradle.properties.
      const property = `-Dorg.gradle.project.reactNativeArchitectures=${abi}`;
      env.JAVA_TOOL_OPTIONS = [env.JAVA_TOOL_OPTIONS, property].filter(Boolean).join(" ");
      args.push("--device", serial);
    }
    process.exitCode = await runProjectExpo(project.root, runner, args, env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
