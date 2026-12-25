/** Provides a terminal picker for GitHub CLI configuration operations. */
import { prompt } from "../../shared/helpers/prompt/prompt.ts";
import { runGitHubCli } from "./gh.service.ts";

type ConfigOperation = "get" | "set" | "list" | "clear-cache";

/** Prompts for a configuration action and delegates it to GitHub CLI. */
export async function runGhConfigMenu(): Promise<number> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    return runGitHubCli(["config", "--help"]);
  }

  const operation = await prompt.select<ConfigOperation>({
    message: "Choose a GitHub CLI configuration operation",
    options: [
      { value: "get", label: "Get a setting" },
      { value: "set", label: "Set a setting" },
      { value: "list", label: "List settings" },
      { value: "clear-cache", label: "Clear CLI cache" },
    ],
    initialValue: "list",
  });

  const args = ["config", operation];
  if (operation === "clear-cache") {
    await prompt.confirm({ message: "Clear the GitHub CLI cache?", initialValue: false });
    return runGitHubCli(args);
  }

  const host = (await prompt.input({
    message: "Configuration host (optional)",
    placeholder: "github.com",
  })).trim();
  if (host) args.push("--host", host);

  if (operation !== "list") {
    const key = (await prompt.input({
      message: "Configuration key",
      placeholder: "editor",
      validate: (value) => value?.trim() ? undefined : "Enter a configuration key.",
    })).trim();
    args.push("--", key);
    if (operation === "set") {
      args.push(await prompt.input({ message: "Configuration value" }));
    }
  }

  return runGitHubCli(args);
}
