/** Resolves and protects file selections from a Git revision. */
import { isAbsolute, posix } from "node:path";
import { exec, type ExecResult } from "../../shared/helpers/shell/exec.ts";

/** A repository-relative regular file pinned to a commit. */
export type PickedFile = { revision: string; path: string };

function failure(stderr: string): ExecResult {
  return { command: "git cherry-pick file", success: false, stderr, stdout: "", durationMs: 0 };
}

/** Pins a single regular file in a commit, using a repository-relative path. */
export async function resolvePickedFile(revision: string, file: string): Promise<PickedFile | ExecResult> {
  const path = posix.normalize(file);
  if (!file || isAbsolute(path) || path === "." ||
      path.split("/").some((part) => !part || part === ".." || part.toLowerCase() === ".git")) {
    return failure("Enter a file path relative to the repository root.");
  }

  const commit = await exec("git", { args: ["rev-parse", "--verify", "--end-of-options", `${revision}^{commit}`] });
  if (!commit.success) return commit;
  const entry = await exec("git", {
    args: ["--literal-pathspecs", "ls-tree", "--full-tree", "-z", commit.stdout, "--", path],
  });
  if (!entry.success) return entry;
  if (!/^100(?:644|755) blob [0-9a-f]+\t/.test(entry.stdout)) {
    return failure(`No regular file named "${path}" exists at the selected revision.`);
  }

  return { revision: commit.stdout, path };
}

/** Builds restore arguments after checking that the destination can be edited safely. */
export async function preparePickedFileRestore(file: PickedFile, patch: boolean): Promise<string[] | ExecResult> {
  const pathspec = `:(top,literal)${file.path}`;
  const status = await exec("git", {
    args: ["status", "--porcelain", "--untracked-files=all", "--ignored=matching", "-z", "--", pathspec],
  });
  if (!status.success) return status;
  const untracked = status.stdout.split("\0").some((entry) => entry.startsWith("?? ") || entry.startsWith("!! "));
  if (untracked || (!patch && status.stdout)) {
    return failure(`"${file.path}" has local changes or already exists as an untracked file.`);
  }

  return ["restore", patch ? "--patch" : "--overlay", `--source=${file.revision}`, "--worktree", "--", pathspec];
}
