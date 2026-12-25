/** Provides terminal shortcuts for GitHub CLI extension management. */
import { prompt } from "../../shared/helpers/prompt/prompt.ts";
import { runGitHubCli } from "./gh.service.ts";

type ExtensionOperation = "install" | "list" | "upgrade" | "remove" | "create";

/** Prompts for an extension operation and delegates it to GitHub CLI. */
export async function runGhExtensionMenu(): Promise<number> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return runGitHubCli(["extension", "--help"]);

  const operation = await prompt.select<ExtensionOperation>({
    message: "Choose a GitHub CLI extension operation",
    options: [
      { value: "install", label: "Install an extension" },
      { value: "list", label: "List installed extensions" },
      { value: "upgrade", label: "Upgrade extensions", hint: "--all or --dry-run" },
      { value: "remove", label: "Remove an extension" },
      { value: "create", label: "Create an extension" },
    ],
    initialValue: "list",
  });

  const args = ["extension", operation];
  if (operation === "list" || operation === "create") return runGitHubCli(args);
  if (operation === "install") {
    const repository = await promptExtensionInput("Extension repository", "owner/gh-extension");
    return runGitHubCli([...args, "--", repository]);
  }
  if (operation === "upgrade") {
    const flags = await prompt.multiselect<"--all" | "--dry-run">({
      message: "Select extension upgrade options",
      options: [
        { value: "--all", label: "--all", hint: "Upgrade all installed extensions" },
        { value: "--dry-run", label: "--dry-run", hint: "Preview upgrades" },
      ],
      required: false,
    });
    args.push(...flags);
    if (flags.includes("--all")) return runGitHubCli(args);
  }

  const name = await promptExtensionInput("Extension name", "gh-extension");
  if (operation === "remove") {
    await prompt.confirm({ message: `Remove extension ${JSON.stringify(name)}?`, initialValue: false });
  }
  return runGitHubCli([...args, "--", name]);
}

async function promptExtensionInput(message: string, placeholder: string): Promise<string> {
  return (await prompt.input({
    message,
    placeholder,
    validate: (value) => value?.trim() ? undefined : "Enter a value.",
  })).trim();
}
