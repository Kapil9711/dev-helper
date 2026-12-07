import type { ExecResult } from "../../shared/helpers/shell/exec.ts";

/**
 * Checks whether an `ensureUpstream` failure indicates that the remote branch
 * does not exist yet (as opposed to a fetch, auth, or configuration error).
 *
 * @param stderr - Error message returned by `ensureUpstream`.
 * @param remote - Remote name (e.g. "origin").
 * @param branch - Local branch name.
 * @returns True when the error specifically means the remote branch is absent.
 */
export function isMissingRemoteBranchError(
  stderr: string,
  remote: string,
  branch: string,
): boolean {
  return stderr === `Remote branch '${remote}/${branch}' does not exist.`;
}

/**
 * Determines whether `gitPull` should check for a missing remote branch and
 * skip pulling when an explicit `inputBranch` is provided.
 *
 * @param inputBranch - Branch argument passed to `gitPull`.
 * @param currentBranch - Currently checked out local branch.
 * @param upstream - Configured upstream tracking branch, if any.
 * @param skipMissingRemote - Whether missing remote branches should be skipped.
 * @returns True only when pulling the current local-only branch with skip enabled.
 */
export function shouldCheckMissingRemoteForInputBranch(
  inputBranch: string,
  currentBranch: string,
  upstream?: string,
  skipMissingRemote = false,
): boolean {
  return Boolean(
    skipMissingRemote && inputBranch === currentBranch && !upstream,
  );
}

/**
 * Builds a successful no-op `ExecResult` when pulling is skipped because the
 * remote branch has not been created yet.
 *
 * @param remote - Remote name (e.g. "origin").
 * @param branch - Branch name that does not exist on remote yet.
 * @param durationMs - Elapsed duration in milliseconds.
 * @returns Successful `ExecResult` with an informative `stdout` message.
 */
export function buildSkippedPullResult(
  remote: string,
  branch: string,
  durationMs = 0,
): ExecResult {
  return {
    stdout: `Remote branch '${remote}/${branch}' does not exist yet. Skipping pull.`,
    stderr: "",
    durationMs,
    success: true,
    command: "git pull",
  };
}
