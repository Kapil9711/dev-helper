/** Plans and applies confirmed replacements of the current branch history. */
import { exec, type ExecResult } from "../../shared/helpers/shell/exec.ts";

/** Pins both commits and the target branch so confirmation applies to a specific change. */
export type BranchReplacement = {
  target: string;
  previousCommit: string;
  sourceCommit: string;
};

async function currentBranchTip(): Promise<{ target: string; previousCommit: string } | ExecResult> {
  const branch = await exec("git", { args: ["symbolic-ref", "--quiet", "HEAD"] });
  if (!branch.success) {
    return { ...branch, stderr: [branch.stderr, "Check out a local branch before replacing its history."].filter(Boolean).join("\n") };
  }

  const head = await exec("git", { args: ["rev-parse", "--verify", "HEAD^{commit}"] });
  if (!head.success) return head;
  return { target: branch.stdout.slice("refs/heads/".length), previousCommit: head.stdout };
}

async function checkTrackedChanges(): Promise<ExecResult> {
  const status = await exec("git", {
    args: ["status", "--porcelain", "--untracked-files=no", "--ignore-submodules=none"],
  });
  if (!status.success || !status.stdout) return status;
  return { ...status, success: false, stderr: "Commit or stash tracked changes before replacing branch history." };
}

/** Resolves the current branch and requested source without changing either. */
export async function prepareBranchReplacement(source: string): Promise<BranchReplacement | ExecResult> {
  const current = await currentBranchTip();
  if ("success" in current) return current;

  const status = await checkTrackedChanges();
  if (!status.success) return status;

  const revision = await exec("git", {
    args: ["rev-parse", "--verify", "--end-of-options", `${source}^{commit}`],
  });
  if (!revision.success) return revision;
  return { ...current, sourceCommit: revision.stdout };
}

/** Backs up the confirmed branch tip and switches the branch to the pinned source. */
export async function replaceBranchHistory(plan: BranchReplacement): Promise<ExecResult> {
  const current = await currentBranchTip();
  if ("success" in current) return current;

  const status = await checkTrackedChanges();
  if (!status.success) return status;
  if (current.target !== plan.target || current.previousCommit !== plan.previousCommit) {
    return { ...status, success: false, stderr: "The current branch changed. Run the replacement again." };
  }
  if (plan.previousCommit === plan.sourceCommit) {
    return { ...status, stdout: `Branch "${plan.target}" already points to the selected commit.` };
  }

  const backup = `vh-backup/${plan.target}-${plan.previousCommit.slice(0, 12)}-${Date.now()}`;
  const saved = await exec("git", { args: ["branch", "--", backup, plan.previousCommit] });
  if (!saved.success) return saved;

  const result = await exec("git", {
    args: ["switch", "--no-overwrite-ignore", "--no-track", `--force-create=${plan.target}`, "--", plan.sourceCommit],
  });
  const backupMessage = `Backup branch: ${backup}`;
  if (!result.success) return { ...result, stderr: [result.stderr, backupMessage].filter(Boolean).join("\n") };
  return {
    ...result,
    stdout: [`Replaced "${plan.target}" with ${plan.sourceCommit}.`, backupMessage].join("\n"),
  };
}
