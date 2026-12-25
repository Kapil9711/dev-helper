/** Registers Expo prebuild and collects native generation options. */
import { Option, type Command } from "commander";
import { prompt } from "../../shared/helpers/prompt/prompt.ts";
import { findExpoProject, listExpoDependencies, readExpoRunner, runProjectExpo } from "./expo.service.ts";

const platforms = ["ios", "android", "all"] as const;
type Platform = (typeof platforms)[number];

type PrebuildOptions = {
  clean?: boolean;
  platform?: Platform;
  install?: boolean;
  skipDependencyUpdate?: boolean | string;
  template?: string;
  npm?: boolean;
  yes?: boolean;
};

/** Registers prebuild with Expo's native flags and an explicit clean confirmation flag. */
export function registerExpoPrebuildCommand(expo: Command): void {
  expo
    .command("prebuild")
    .description("Generate or sync native iOS and Android projects")
    .option("--clean", "Delete and regenerate native folders")
    .addOption(new Option("-p, --platform <platform>", "Native platforms to generate").choices(platforms))
    .option("--no-install", "Skip installing dependencies")
    .option("--skip-dependency-update [packages]", "Keep versions for comma-separated packages, or all declared dependencies")
    .option("--template <path-or-package>", "Use a custom prebuild template")
    .option("--npm", "Use npm for dependency installation")
    .option("--yes", "Confirm clean regeneration without prompting")
    .action(prebuildExpo);
}

function specified(options: PrebuildOptions): boolean {
  return Boolean(options.clean || options.npm || options.yes || options.install === false ||
    options.platform !== undefined || options.skipDependencyUpdate !== undefined || options.template !== undefined);
}

async function promptPrebuildOptions(): Promise<PrebuildOptions> {
  const selection = await prompt.multiselect<keyof PrebuildOptions>({
    message: "Select Expo prebuild options",
    options: [
      { value: "clean", label: "--clean", hint: "Delete and regenerate native folders" },
      { value: "platform", label: "-p, --platform", hint: "Choose iOS, Android, or both" },
      { value: "install", label: "--no-install", hint: "Skip dependency installation" },
      { value: "skipDependencyUpdate", label: "--skip-dependency-update", hint: "Keep existing dependency versions" },
      { value: "template", label: "--template", hint: "Use a custom template" },
      { value: "npm", label: "--npm", hint: "Use npm for dependency installation" },
    ],
    required: false,
  });

  const options: PrebuildOptions = {
    clean: selection.includes("clean"),
    install: !selection.includes("install"),
    npm: selection.includes("npm"),
  };
  if (selection.includes("platform")) {
    options.platform = await prompt.select<Platform>({
      message: "Choose a prebuild platform",
      options: [
        { value: "all", label: "All platforms" },
        { value: "ios", label: "iOS" },
        { value: "android", label: "Android" },
      ],
      initialValue: "all",
    });
  }
  if (selection.includes("skipDependencyUpdate")) {
    const packages = (await prompt.input({
      message: "Packages to keep (comma-separated, Enter for all declared dependencies)",
      placeholder: "react-native,react",
    })).trim();
    options.skipDependencyUpdate = packages || true;
  }
  if (selection.includes("template")) {
    options.template = (await prompt.input({
      message: "Prebuild template path or package",
      placeholder: "./template.tgz",
      validate: (value) => value?.trim() ? undefined : "Enter a template path or package.",
    })).trim();
  }
  return options;
}

async function prebuildArguments(root: string, options: PrebuildOptions): Promise<string[]> {
  const args = ["prebuild"];
  if (options.clean) args.push("--clean");
  if (options.platform !== undefined) args.push("--platform", options.platform);
  if (options.install === false) args.push("--no-install");
  if (options.npm) args.push("--npm");
  if (options.template !== undefined) {
    if (!options.template.trim()) throw new Error("Specify a template path or package.");
    args.push("--template", options.template);
  }

  if (options.skipDependencyUpdate !== undefined) {
    const packages = typeof options.skipDependencyUpdate === "string"
      ? options.skipDependencyUpdate.split(",").map((name) => name.trim()).filter(Boolean)
      : await listExpoDependencies(root);
    if (typeof options.skipDependencyUpdate === "string" && !packages.length) {
      throw new Error("Supply comma-separated package names, or omit the list to protect all declared dependencies.");
    }
    if (packages.length) args.push("--skip-dependency-update", packages.join(","));
  }
  return args;
}

async function prebuildExpo(options: PrebuildOptions): Promise<void> {
  try {
    const project = await findExpoProject(process.cwd());
    const runner = await readExpoRunner(project.root) ?? project.suggestedRunner;
    const terminal = process.stdin.isTTY && process.stdout.isTTY;
    if (!specified(options) && terminal) options = await promptPrebuildOptions();

    if (options.yes && !options.clean) throw new Error("Use --yes only with --clean.");
    const args = await prebuildArguments(project.root, options);
    if (options.clean && !options.yes) {
      if (!terminal) throw new Error("Clean prebuild requires confirmation. Use --yes to confirm without a terminal.");
      const target = options.platform === "ios" ? "ios/" : options.platform === "android" ? "android/" : "ios/ and android/";
      await prompt.confirm({ message: `Delete and regenerate ${target} in ${project.root}?`, initialValue: false });
    }

    process.exitCode = await runProjectExpo(project.root, runner, args);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
