/** Registers GitHub CLI help and handles interactive GitHub shortcuts. */
import type { Command } from "commander";
import { prompt } from "../../shared/helpers/prompt/prompt.ts";
import { runGhAliasMenu } from "./gh-alias.route.ts";
import { runGhAuthMenu } from "./gh-auth.route.ts";
import { runGhConfigMenu } from "./gh-config.route.ts";
import { runGhExtensionMenu } from "./gh-extension.route.ts";
import { runGitHubCli } from "./gh.service.ts";

const shortcuts = {
  "pr-list": ["pr", "list"],
  "issue-list": ["issue", "list"],
  "repo-view": ["repo", "view"],
  environment: ["help", "environment"],
  help: ["--help"],
};

const menus = {
  alias: runGhAliasMenu,
  auth: runGhAuthMenu,
  config: runGhConfigMenu,
  extension: runGhExtensionMenu,
};

function isMenu(command: string): command is keyof typeof menus {
  return Object.hasOwn(menus, command);
}

/** Lists the GitHub CLI entry point in VH's top-level help. */
export function registerGhCommand(program: Command): void {
  program
    .command("gh")
    .description("Run GitHub CLI commands or choose an interactive shortcut")
    .argument("[command...]", "GitHub CLI command and options");
}

/** Delivers native arguments unchanged, or opens the picker on a bare terminal invocation. */
export async function runGhCommand(args: string[]): Promise<number> {
  const [command] = args;
  if (args.length === 1 && isMenu(command)) return menus[command]();
  if (args.length) return runGitHubCli(args);
  if (!process.stdin.isTTY || !process.stdout.isTTY) return runGitHubCli(shortcuts.help);

  const choice = await prompt.select<keyof typeof shortcuts | keyof typeof menus | "api">({
    message: "Choose a GitHub CLI operation",
    options: [
      { value: "api", label: "Read a GitHub API endpoint", hint: "gh api --method GET" },
      { value: "pr-list", label: "List pull requests", hint: "gh pr list" },
      { value: "issue-list", label: "List issues", hint: "gh issue list" },
      { value: "repo-view", label: "View the current repository", hint: "gh repo view" },
      { value: "auth", label: "Manage authentication", hint: "gh auth" },
      { value: "config", label: "Manage GitHub CLI settings", hint: "gh config" },
      { value: "alias", label: "Manage aliases", hint: "gh alias" },
      { value: "extension", label: "Manage extensions", hint: "gh extension" },
      { value: "environment", label: "Show environment-variable help", hint: "gh help environment" },
      { value: "help", label: "GitHub CLI help" },
    ],
  });

  if (isMenu(choice)) return menus[choice]();
  if (choice !== "api") return runGitHubCli(shortcuts[choice]);

  const endpoint = (await prompt.input({
    message: "GitHub API endpoint",
    placeholder: "repos/{owner}/{repo}/pulls",
    validate: (value) => value?.trim() ? undefined : "Enter an API endpoint.",
  })).trim();
  return runGitHubCli(["api", "--method", "GET", "--", endpoint]);
}
