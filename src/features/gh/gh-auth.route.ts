/** Provides terminal menus for GitHub CLI authentication. */
import { prompt } from "../../shared/helpers/prompt/prompt.ts";
import { runGitHubCli } from "./gh.service.ts";

type AuthOperation = "login" | "logout" | "status" | "switch" | "token" | "refresh";

/** Runs the chosen GitHub CLI auth operation, with native help outside a terminal. */
export async function runGhAuthMenu(): Promise<number> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    return runGitHubCli(["auth", "--help"]);
  }

  const operation = await prompt.select<AuthOperation>({
    message: "Choose a GitHub authentication operation",
    options: [
      { value: "login", label: "Log in", hint: "Choose a hostname and additional scopes" },
      { value: "logout", label: "Log out", hint: "Choose whether to revoke the token" },
      { value: "status", label: "Check authentication status" },
      { value: "switch", label: "Switch accounts" },
      { value: "token", label: "Show the authentication token" },
      { value: "refresh", label: "Refresh authentication scopes" },
    ],
    initialValue: "status",
  });

  if (operation === "login" || operation === "refresh") {
    return runGitHubCli(["auth", operation, ...await promptAuthScopes()]);
  }
  if (operation === "logout") {
    return runGitHubCli(["auth", "logout", ...await promptLogoutMode()]);
  }
  if (operation === "token") {
    await prompt.confirm({ message: "Print the authentication token to this terminal?", initialValue: false });
  }
  return runGitHubCli(["auth", operation]);
}

async function promptAuthScopes(): Promise<string[]> {
  const hostname = (await prompt.input({
    message: "GitHub hostname (optional)",
    placeholder: "github.com",
  })).trim();
  const rawScopes = await prompt.input({
    message: "Additional scopes, comma-separated (optional)",
    placeholder: "read:org,repo",
  });
  const scopes = rawScopes.split(",").map((scope) => scope.trim()).filter(Boolean).join(",");
  const args: string[] = [];
  if (hostname) args.push("--hostname", hostname);
  if (scopes) args.push("--scopes", scopes);
  return args;
}

async function promptLogoutMode(): Promise<string[]> {
  const mode = await prompt.select<"local" | "revoke">({
    message: "Choose how to log out",
    options: [
      { value: "local", label: "Log out locally", hint: "--no-revoke" },
      { value: "revoke", label: "Log out and revoke the GitHub CLI token" },
    ],
    initialValue: "local",
  });
  if (mode === "local") return ["--no-revoke"];

  await prompt.confirm({
    message: "Revoke the token for the account you select in GitHub CLI?",
    initialValue: false,
  });
  return [];
}
