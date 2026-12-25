/** Runs the installed GitHub CLI with the caller's terminal or pipes. */
import { spawn } from "node:child_process";
import { constants } from "node:os";

/** Forwards arguments as supplied and returns the GitHub CLI's exit status. */
export function runGitHubCli(args: string[]): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn("gh", args, { stdio: "inherit" });
    child.once("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") {
        console.error("GitHub CLI (gh) was not found on PATH. Install it from https://cli.github.com/.");
        resolve(127);
      } else {
        console.error(`Could not start GitHub CLI: ${error.message}`);
        resolve(126);
      }
    });
    child.once("close", (code, signal) => {
      resolve(code ?? (signal ? 128 + constants.signals[signal] : 1));
    });
  });
}
