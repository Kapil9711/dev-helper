import { Argument, Command, Option } from "commander";
import { registerEasCommand } from "../eas/eas.route.ts";
import { gitCommandController } from "./git.controller.ts";

class GitCommandRouter {
  private git!: Command;
  register(program: Command) {
    this.git = program.command("git");
    registerEasCommand(this.git);
    // acutal commands
    this.gitInit();
    this.gitClone();
    this.gitStatus();
    this.gitDiff();
    this.gitLog();
    this.gitShow();
    this.gitBlame();
    this.gitAdd();
    this.gitRm();
    this.gitMv();
    this.gitCommit();
    this.gitFinal();
    this.gitPush();
    this.gitPull();

    // auto routes
    this.gitCommitWithAdd();
    this.gitPushWithCommitAndAdd();
    this.gitPullWithCommitAndAdd();
    this.gitPushWithPullAndCommit();
    this.gitCheckout();
    this.gitCheckoutWithCommitAndAdd();
    this.gitBranch();
    this.gitSwitch();
    this.gitMerge();
    this.gitRebase();
    this.gitCherryPick();
    this.gitRestore();
    this.gitRevert();
    this.gitReset();
    this.gitStash();
    this.gitTag();
    this.gitRemote();
    this.gitFetch();
  }
  private gitInit() {
    this.git
      .command("init")
      .description("Initialize a git repository")
      .option("-b, --initial-branch <name>", "Name of the initial branch")
      .option("-j, --json")
      .action(gitCommandController.gitInit);
  }
  private gitClone() {
    this.git
      .command("clone")
      .description("Clone a repository into a new directory")
      .argument("[repository]", "Repository URL or local path")
      .argument("[directory]", "Destination directory")
      .option("--depth <count>", "Make a shallow clone")
      .option("-b, --branch <name>", "Check out a specific branch or tag")
      .option("--recurse-submodules", "Initialize and clone submodules")
      .option("--mirror", "Make a bare mirror of the repository")
      .option("-j, --json", "Capture clone output")
      .action(gitCommandController.gitClone);
  }

  private gitStatus() {
    this.git
      .command("status")
      .description("Check the status of the git repository")
      .option("-s, --short", "Show status in short format")
      .option("-b, --branch", "Show branch and tracking information")
      .option("--ignored", "Show ignored files")
      .option("-j, --json")
      .action(gitCommandController.gitStatus);
  }

  private gitDiff() {
    this.git
      .command("diff")
      .description("Show changes in the working tree or staging area")
      .argument("[commit]", "Commit or revision to compare against")
      .option("--cached, --staged", "Show staged changes")
      .option("--stat", "Show a summary of changes")
      .option("--word-diff", "Show changes by word")
      .option("-j, --json")
      .action(gitCommandController.gitDiff);
  }

  private gitLog() {
    this.git
      .command("log")
      .description("Show commit history")
      .option("--oneline", "Show one line per commit")
      .option("--graph", "Draw the commit graph")
      .option("--decorate", "Show branch and tag names")
      .option("-n, --max-count <count>", "Limit the number of commits")
      .option("--author <pattern>", "Filter by author")
      .option("--since <date>", "Show commits newer than a date")
      .option("-j, --json")
      .action(gitCommandController.gitLog);
  }

  private gitShow() {
    this.git
      .command("show")
      .description("Show commit details or a file at a revision")
      .argument("[object]", "A commit or commit:path")
      .option("--stat", "Show a summary of changes")
      .option("-j, --json")
      .action(gitCommandController.gitShow);
  }

  private gitBlame() {
    this.git
      .command("blame")
      .description("Show who last changed each line of a file")
      .argument("[file]", "File path")
      .option("-L <range>", "Show only a line range, such as 5,12")
      .option("-w, --ignore-whitespace", "Ignore whitespace changes")
      .option("-j, --json")
      .action(gitCommandController.gitBlame);
  }

  private gitAdd() {
    this.git
      .command("add")
      .description("Stage changes in the index")
      .argument("[paths...]", "Files or directories to stage")
      .option("-p, --patch", "Interactively stage hunks")
      .option("-u, --update", "Stage tracked updates and deletions")
      .option("-f, --force", "Allow staging ignored files")
      .option("-j, --json")
      .action(gitCommandController.gitAdd);
  }

  private gitRm() {
    this.git
      .command("rm")
      .description("Untrack files while keeping them on disk")
      .argument("[paths...]", "Tracked files to untrack")
      .option("--cached", "Remove paths from the index only")
      .option("-j, --json")
      .action(gitCommandController.gitRm);
  }

  private gitMv() {
    this.git
      .command("mv")
      .description("Move or rename a tracked path and stage the change")
      .argument("[source]", "Tracked path to move")
      .argument("[destination]", "New path or destination directory")
      .option("-j, --json")
      .action(gitCommandController.gitMv);
  }

  private gitCommit() {
    this.git
      .command("commit")
      .description("Record a snapshot in Git")
      .argument("[message]", "Commit message")
      .option("-m, --message <text>", "Use the supplied commit message")
      .option("-a, --all", "Stage tracked modifications and deletions")
      .option("--stage-all", "Stage all repository changes, including untracked files")
      .option("--amend", "Replace the current commit")
      .option("--allow-empty", "Allow a commit with no tree changes")
      .option("-S, --gpg-sign", "Sign the commit using Git's configured signer")
      .option("-j, --json")
      .action(gitCommandController.gitCommit);
  }

  private gitFinal() {
    this.git
      .command("final")
      .description("Stage, commit, pull from a selected branch, and push")
      .action(gitCommandController.gitFinal);
  }

  private gitPush() {
    this.git
      .command("push")
      .description("Push branches or tags to a remote")
      .argument("[remote]", "Remote repository")
      .argument("[refs...]", "Branches, tags, or refspecs to push")
      .option("-u, --set-upstream", "Record upstream tracking for the pushed branch")
      .option("--tags", "Push all local tags")
      .option("--force-with-lease", "Force updates only if the remote matches the expected state")
      .option("-d, --delete", "Delete the named refs on the remote")
      .option("--force", "Alias for --force-with-lease")
      .option("--force-unsafe", "Force updates without a lease")
      .option("-j, --json")
      .action(gitCommandController.gitPush);
  }

  private gitPull() {
    this.git
      .command("pull")
      .description("Fetch and integrate changes into the current branch")
      .argument("[remote]", "Remote repository or a branch on the default remote")
      .argument("[branch]", "Branch to pull from an explicit remote")
      .option("-r, --rebase", "Rebase local commits instead of merging")
      .option("--ff-only", "Only allow a fast-forward")
      .option("-j, --json")
      .action(gitCommandController.gitPull);
  }

  private gitCheckout() {
    this.git
      .command("checkout")
      .description("Checkout to new branch")
      .option("-b, --new-branch")
      .argument("[branch]", "Branch Name")
      .action(gitCommandController.gitCheckout);
  }

  private gitBranch() {
    this.git
      .command("branch")
      .description("List or delete branches")
      .addOption(new Option("-b, --new-branch").hideHelp())
      .argument("[branch]", "Local branch to delete")
      .option("-a, --all", "List local and remote-tracking branches")
      .option("-v, --verbose", "Show details, repeat for upstream information", (_value, count: number) => count + 1, 0)
      .option("-d, --delete", "Delete a merged branch")
      .option("-D, --force-delete", "Delete a branch even if unmerged")
      .option("-j, --json")
      .action(gitCommandController.gitBranch);
  }

  private gitSwitch() {
    this.git
      .command("switch")
      .description("Switch to an existing branch or create a new one")
      .argument("[branch]", "Branch to switch to, or starting point when creating")
      .option("-c, --create <branch>", "Create and switch to a new branch")
      .option("-j, --json")
      .action(gitCommandController.gitSwitch);
  }

  private gitMerge() {
    this.git
      .command("merge")
      .description("Integrate changes from another branch")
      .argument("[branch]", "Branch or revision to merge")
      .option("--no-ff", "Create a merge commit even when a fast-forward is possible")
      .option("--squash", "Stage the combined changes without committing")
      .option("--allow-unrelated-histories", "Merge branches with no common ancestor")
      .option("--abort", "Abort the current merge")
      .option("--replace-history", "Replace the current branch with the source and save a backup")
      .option("--yes", "Confirm an explicit --replace-history operation")
      .option("-j, --json")
      .action(gitCommandController.gitMerge);
  }


  private gitRebase() {
    this.git
      .command("rebase")
      .description("Replay commits onto another branch or revision")
      .argument("[upstream]", "Branch or base revision")
      .option("-i, --interactive", "Edit the todo list before replaying commits")
      .option("--continue", "Continue a paused rebase")
      .option("--abort", "Abort the current rebase")
      .option("-j, --json", "Capture output for standard rebase or abort")
      .action(gitCommandController.gitRebase);
  }

  private gitCherryPick() {
    this.git
      .command("cherry-pick")
      .description("Apply a commit to the current branch")
      .argument("[commit]", "Commit or revision to apply")
      .option("--file <path>", "Copy a repository-relative file into the working tree")
      .option("-p, --patch", "Select or edit which parts of a file to copy")
      .option("--continue", "Continue a paused cherry-pick")
      .option("--abort", "Abort the current cherry-pick")
      .option("-j, --json", "Capture output for a cherry-pick or abort")
      .action(gitCommandController.gitCherryPick);
  }

  private gitRemote() {
    this.git
      .command("remote")
      .description("List or manage Git remotes")
      .addArgument(new Argument("[operation]", "Remote operation").choices(["add", "rename", "remove", "set-url"]))
      .argument("[name]", "Remote name")
      .argument("[value]", "New remote name or URL")
      .option("-v, --verbose", "List remote names and fetch/push URLs")
      .option("-j, --json", "Capture command output")
      .action(gitCommandController.gitRemote);
  }

  private gitFetch() {
    this.git
      .command("fetch")
      .description("Download refs and objects from remote repositories")
      .argument("[remote]", "Remote to fetch from")
      .option("--all", "Fetch from all configured remotes")
      .option("-p, --prune", "Remove stale remote-tracking refs")
      .option("-t, --tags", "Fetch all tags from the selected remotes")
      .option("-j, --json", "Capture fetch output")
      .action(gitCommandController.gitFetch);
  }

  private gitRestore() {
    this.git
      .command("restore")
      .description("Discard working-tree edits or unstage changes")
      .argument("[paths...]", "Files or directories to restore")
      .option("-S, --staged", "Unstage changes and leave the working files alone")
      .option("-j, --json", "Capture restore output")
      .action(gitCommandController.gitRestore);
  }

  private gitRevert() {
    this.git
      .command("revert")
      .description("Undo a commit by creating a new inverse commit")
      .argument("[commit]", "Commit or revision to revert")
      .option("--continue", "Continue a paused revert")
      .option("--abort", "Abort the current revert")
      .option("-j, --json", "Capture output for a revert or abort")
      .action(gitCommandController.gitRevert);
  }

  private gitReset() {
    this.git
      .command("reset")
      .description("Move HEAD to another commit")
      .argument("[ref]", "Commit or revision to reset to")
      .option("--soft", "Keep the index and working files")
      .option("--mixed", "Reset the index and keep working files")
      .option("--hard", "Reset the index and discard working-tree changes")
      .option("--yes", "Explicitly confirm a hard reset")
      .option("-j, --json", "Capture reset output")
      .action(gitCommandController.gitReset);
  }

  private gitStash() {
    this.git
      .command("stash")
      .description("Temporarily save or restore local changes")
      .addArgument(new Argument("[operation]", "Stash operation").choices(["push", "list", "apply", "pop", "drop", "branch"]))
      .argument("[name]", "Stash ref or new branch name")
      .argument("[stash]", "Stash ref for the branch operation")
      .option("-m, --message <text>", "Set a message when saving a stash")
      .option("--yes", "Explicitly confirm dropping a stash")
      .option("-j, --json", "Capture stash output")
      .action(gitCommandController.gitStash);
  }

  private gitTag() {
    this.git
      .command("tag")
      .description("List or create Git tags")
      .argument("[name]", "Tag name")
      .argument("[ref]", "Commit or object to tag")
      .option("-l, --list", "List tags")
      .option("-a, --annotate", "Create an annotated tag")
      .option("-m, --message <text>", "Set the annotated tag message")
      .option("-j, --json", "Capture tag output")
      .action(gitCommandController.gitTag);
  }

  // auto routes
  private gitCommitWithAdd() {
    this.git
      .command("cwa")
      .description("Auto commit with add")
      .option("-j, --json")
      .argument("[message]", "commit message")
      .action(gitCommandController.gitCommitWithAdd);
  }

  private gitPushWithCommitAndAdd() {
    this.git
      .command("phcwa")
      .description("Auto push with commit and add")
      .option("-j, --json")
      .argument("[message]", "commit message")
      .action(gitCommandController.gitPushWithCommitAndAdd);
  }

  private gitPullWithCommitAndAdd() {
    this.git
      .command("plcwa")
      .description("Auto pull with commit and add")
      .option("-j, --json")
      .argument("[message]", "Branch Name")
      .argument("[branch]", "commit message")
      .action(gitCommandController.gitPullWithCommitAndAdd);
  }

  private gitPushWithPullAndCommit() {
    this.git
      .command("puplwc")
      .description("Auto pull with commit and add")
      .option("-j, --json")
      .argument("[message]", "commit message")
      .argument("[branch]", "commit message")

      .action(gitCommandController.gitPushWithPullAndCommit);
  }

  private gitCheckoutWithCommitAndAdd() {
    this.git
      .command("cwca")
      .description("Checkout with commit and add")
      .argument("[message]", "Branch Name")
      .option("-b, --new-branch")
      .argument("[branch]", "Branch Name")
      .action(gitCommandController.gitCheckoutWithCommitAndAdd);
  }
}

export const gitCommandRouter = new GitCommandRouter();
