/** Provides terminal shortcuts for GitHub CLI alias management. */
import { prompt } from "../../shared/helpers/prompt/prompt.ts";
import { runGitHubCli } from "./gh.service.ts";

type AliasOperation = "set" | "list" | "delete" | "import";

/** Prompts for an alias operation and delegates it to GitHub CLI. */
export async function runGhAliasMenu(): Promise<number> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return runGitHubCli(["alias", "--help"]);

  const operation = await prompt.select<AliasOperation>({
    message: "Choose a GitHub CLI alias operation",
    options: [
      { value: "set", label: "Set an alias" },
      { value: "list", label: "List aliases" },
      { value: "delete", label: "Delete an alias" },
      { value: "import", label: "Import aliases from YAML" },
    ],
    initialValue: "list",
  });

  const args = ["alias", operation];
  if (operation === "list") return runGitHubCli(args);
  if (operation === "import") {
    const path = await promptAliasInput("Alias YAML file path", "aliases.yml");
    return runGitHubCli([...args, "--", path]);
  }

  const name = await promptAliasInput("Alias name", "open-prs");
  if (operation === "delete") {
    await prompt.confirm({ message: `Delete alias ${JSON.stringify(name)}?`, initialValue: false });
    return runGitHubCli([...args, "--", name]);
  }

  const expansion = await promptAliasInput("Alias expansion", "pr list --state open");
  return runGitHubCli([...args, "--", name, expansion]);
}

async function promptAliasInput(message: string, placeholder: string): Promise<string> {
  return (await prompt.input({
    message,
    placeholder,
    validate: (value) => value?.trim() ? undefined : "Enter a value.",
  })).trim();
}
