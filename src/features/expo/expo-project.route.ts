/** Registers Expo export, configuration, dependency, and account commands. */
import { Option, type Command } from "commander";
import { prompt } from "../../shared/helpers/prompt/prompt.ts";
import { findExpoProject, readExpoRunner, runProjectExpo } from "./expo.service.ts";

const platforms = ["ios", "android", "web", "all"];
const configTypes = ["public", "prebuild", "introspect"];

type CommandOptions = Record<string, string | boolean | undefined>;

function interactive(): boolean {
  return !!(process.stdin.isTTY && process.stdout.isTTY) && !process.env.CI;
}

/** Adds project utility commands to the supplied Expo command group. */
export function registerExpoProjectCommands(expo: Command): void {
  registerOptions(expo, "export", "Export JavaScript bundles and assets", [
    new Option("-p, --platform <platform>", "Export targets").choices(platforms),
    new Option("--output-dir <dir>", "Destination directory (default dist)"),
    new Option("--dev", "Export a development bundle"),
    new Option("--source-maps", "Emit JavaScript source maps"),
    new Option("--dump-sourcemap", "Alias for --source-maps"),
    new Option("-c, --clear", "Clear the bundler cache before exporting"),
    new Option("--no-bytecode", "Skip compiling Hermes bytecode"),
  ]);
  registerOptions(expo, "config", "Print the resolved Expo config", [
    new Option("-t, --type <type>", "Config view").choices(configTypes),
    new Option("--full", "Include full project config"),
    new Option("--json", "Print JSON"),
  ]);

  expo.command("install [packages...]")
    .description("Install or validate SDK-compatible packages")
    .addOption(new Option("--fix", "Align package versions to the SDK").conflicts("check"))
    .addOption(new Option("--check", "Check versions without modifying dependencies").conflicts("dev"))
    .option("-D, --dev", "Install packages as devDependencies")
    .action(installExpo);

  expo.command("customize [files...]")
    .description("Generate project config files using Expo templates")
    .action((files: string[]) => executeExpo(["customize", ...files]));

  for (const [name, description] of [
    ["lint", "Configure or run ESLint"],
    ["login", "Sign in to Expo"],
    ["logout", "Sign out of Expo"],
    ["whoami", "Show the current Expo account"],
  ]) {
    expo.command(name).description(description).action(() => executeExpo([name]));
  }
}

function registerOptions(expo: Command, name: string, description: string, flags: Option[]): void {
  const command = expo.command(name).description(description);
  for (const flag of flags) command.addOption(flag);
  command.action(async (options: CommandOptions) => {
    const explicit = flags.filter((flag) => command.getOptionValueSource(flag.attributeName()) === "cli"
      && !(flag.long === "--dump-sourcemap" && options.sourceMaps));
    const args = explicit.length || !interactive()
      ? explicit.flatMap((flag) => optionArgs(flag, options[flag.attributeName()]))
      : await promptOptions(name, flags);
    await executeExpo([name, ...args]);
  });
}

function optionArgs(flag: Option, value: CommandOptions[string]): string[] {
  const name = flag.long === "--dump-sourcemap" ? "--source-maps" : flag.long!;
  return typeof value === "string" ? [name, value] : [name];
}

async function promptOptions(name: string, flags: Option[]): Promise<string[]> {
  const chosen = await prompt.multiselect({
    message: `Select Expo ${name} options`,
    options: flags.filter((flag) => flag.long !== "--dump-sourcemap").map((flag) => ({
      value: flag, label: flag.flags, hint: flag.description,
    })),
    required: false,
  });
  const args: string[] = [];
  for (const flag of chosen) {
    let value: string | undefined;
    if (flag.argChoices) {
      value = await prompt.select({
        message: flag.description,
        options: flag.argChoices.map((choice) => ({ label: choice, value: choice })),
      });
    } else if (flag.required) {
      value = await prompt.input({ message: flag.description, defaultValue: "dist" });
    }
    args.push(...optionArgs(flag, value));
  }
  return args;
}

async function installExpo(packages: string[], { fix, check, dev }: CommandOptions): Promise<void> {
  if (!packages.length && !fix && !check && interactive()) {
    const mode = dev ? "packages" : await prompt.select({
      message: "Choose an Expo install operation",
      options: [
        { value: "packages", label: "Install packages" },
        { value: "check", label: "--check", hint: "Verify installed versions" },
        { value: "fix", label: "--fix", hint: "Align installed versions" },
      ],
    });
    if (mode === "packages") {
      const input = await prompt.input({
        message: "Package names or version specs, separated by spaces",
        validate: (text) => text?.trim() && !text.trim().split(/\s+/).some((pkg) => pkg.startsWith("-"))
          ? undefined : "Enter one or more package names without flags.",
      });
      packages = input.trim().split(/\s+/);
      if (!dev) dev = await prompt.select({
        message: "Install as",
        options: [
          { value: false, label: "Dependencies" },
          { value: true, label: "Dev dependencies" },
        ],
      });
    }
    fix = mode === "fix";
    check = mode === "check";
  }

  if (dev && !packages.length) {
    console.error("Specify at least one package with --dev.");
    process.exitCode = 1;
    return;
  }
  const args = ["install", ...(fix ? ["--fix"] : []), ...(check ? ["--check"] : []), ...packages];
  if (dev) args.push("--", "-D");
  // WHY: Expo can offer to install corrections during an interactive --check.
  await executeExpo(args, check ? { ...process.env, CI: "1" } : process.env);
}

async function executeExpo(args: string[], env = process.env): Promise<void> {
  try {
    const project = await findExpoProject(process.cwd());
    const runner = await readExpoRunner(project.root) ?? project.suggestedRunner;
    process.exitCode = await runProjectExpo(project.root, runner, args, env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
