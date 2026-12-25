import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { preparePickedFileRestore, type PickedFile } from "./git-file-pick.service.ts";
import { gitHelper } from "../../shared/helpers/gitParsers/parser.controller.ts";
import { output } from "../../shared/helpers/output/index.ts";
import { prompt } from "../../shared/helpers/prompt/prompt.ts";
import { exec, ExecResult } from "../../shared/helpers/shell/exec.ts";

/** Status options supported by the CLI. */
export type GitStatusFlag = "--short" | "--branch" | "--ignored";

/** Native clone options supported by the CLI. */
export type GitCloneOptions = {
  depth?: string;
  branch?: string;
  recurseSubmodules?: boolean;
  mirror?: boolean;
};

/** Commit metadata displayed in the revision picker. */
export type GitCommitSummary = {
  hash: string;
  shortHash: string;
  subject: string;
  author: string;
  date: string;
};

/** Local or remote-tracking branch shown in a branch picker. */
type GitBranchChoice = {
  name: string;
  ref: string;
  upstream: string;
  upstreamRemote: string;
  upstreamBranch: string;
  pushRemote: string;
  pushRef: string;
  pushTrackingRef: string;
  current: boolean;
  remote: boolean;
};

/** Git commit switches supported by the CLI. */
export type GitCommitFlags = {
  all?: boolean;
  stageAll?: boolean;
  amend?: boolean;
  allowEmpty?: boolean;
  gpgSign?: boolean;
};

/** The supported native Git merge modes. */
export type GitMergeMode = "merge" | "no-ff" | "squash" | "abort";

/** The supported native Git rebase operations. */
export type GitRebaseMode = "rebase" | "interactive" | "continue" | "abort";

/** Native operations for applying or reverting a commit. */
export type GitCommitReplayMode = "pick" | "continue" | "abort";

/** Remote configuration operations supported by the CLI. */
export type GitRemoteOperation = "add" | "rename" | "remove" | "set-url";

/** Native fetch options supported by the CLI. */
export type GitFetchOptions = {
  all?: boolean;
  prune?: boolean;
  tags?: boolean;
};

/** Native pull integration options supported by the CLI. */
export type GitPullOptions = { rebase?: boolean; ffOnly?: boolean };

/** Native push options supported by the CLI. */
export type GitPushOptions = {
  setUpstream?: boolean;
  tags?: boolean;
  forceWithLease?: boolean;
  forceUnsafe?: boolean;
  delete?: boolean;
};

/** How Git updates files and the index when moving HEAD. */
export type GitResetMode = "soft" | "mixed" | "hard";

/** Native stash actions supported by the CLI. */
export type GitStashOperation = "push" | "list" | "apply" | "pop" | "drop" | "branch";

/** A stash selector and its commit identity at the time it was listed. */
export type GitStashEntry = { ref: string; hash: string; subject: string };

/** Diff options supported by the CLI. */
export type GitDiffFlag = "--staged" | "--stat" | "--word-diff";

/** Runs Git operations for the CLI. */
class GitCommandServices {
  /**
   * Initializes the current directory with the requested branch.
   * Prompts when enabled and no branch was supplied, with main as the default.
   * Returns Git's output and success status.
   */
  async gitInit(initialBranch: string | undefined, interactive: boolean): Promise<ExecResult> {
    const defaultBranch = "main";
    const branch = initialBranch ?? (interactive
      ? (await prompt.input({
          message: "Initial branch name",
          placeholder: defaultBranch,
          defaultValue: defaultBranch,
        })).trim() || defaultBranch
      : defaultBranch);

    return exec("git", { args: ["init", "--initial-branch=" + branch] });
  }

  /** Clones a repository with native Git options and streams progress by default. */
  async gitClone(
    repository: string,
    directory: string | undefined,
    options: GitCloneOptions,
    capture = false,
  ): Promise<ExecResult | number> {
    const args = ["clone"];
    if (options.depth !== undefined) args.push(`--depth=${options.depth}`);
    if (options.branch !== undefined) args.push(`--branch=${options.branch}`);
    if (options.recurseSubmodules) args.push("--recurse-submodules");
    if (options.mirror) args.push("--mirror");
    args.push("--", repository);
    if (directory !== undefined) args.push(directory);

    if (!capture) return this.runDisplayCommand(args, false);
    const result = await exec("git", { args, timeout: 0 });
    return { ...result, command: "git clone" };
  }

  /** Returns Git status output and success for the supplied flags. */
  async gitStatus(flags: GitStatusFlag[]): Promise<ExecResult> {
    return exec("git", { args: ["status", ...flags] });
  }

  /**
   * Runs Git diff with the given flags and optional revision.
   * Returns captured output for JSON mode or Git's exit status otherwise.
   * Reports process startup errors and returns a failing status.
   */
  async gitDiff(
    flags: GitDiffFlag[],
    commit: string | undefined,
    capture = false,
  ): Promise<ExecResult | number> {
    const args = ["diff", ...flags];
    if (commit !== undefined) args.push("--end-of-options", commit, "--");
    return this.runDisplayCommand(args, capture);
  }

  /** Shows Git history with the supplied arguments and optionally captures it. */
  async gitLog(args: string[], capture = false): Promise<ExecResult | number> {
    return this.runDisplayCommand(["log", ...args], capture);
  }

  /** Returns up to 50 recent commits from one ref or from all local refs. */
  async listRecentCommits(ref?: string): Promise<GitCommitSummary[] | ExecResult> {
    const args = ["log", "--max-count=50", "--format=%H%x00%h%x00%s%x00%an%x00%ai", "-z"];
    if (ref === undefined) args.push("--all");
    else args.push("--end-of-options", ref);
    const result = await exec("git", { args: [...args, "--"], preserveStdout: true });
    if (!result.success) return result;

    const fields = result.stdout.split("\0");
    const commits: GitCommitSummary[] = [];
    for (let index = 0; index + 4 < fields.length; index += 5) {
      const [hash, shortHash, subject, author, date] = fields.slice(index, index + 5);
      commits.push({ hash, shortHash, subject, author, date });
    }
    return commits;
  }

  /** Shows a Git object or HEAD and optionally captures the exact output. */
  async gitShow(
    object: string | undefined,
    stat: boolean,
    capture = false,
  ): Promise<ExecResult | number> {
    const args = ["show"];
    if (stat) args.push("--stat");
    if (object !== undefined) args.push("--end-of-options", object, "--");
    return this.runDisplayCommand(args, capture);
  }

  /**
   * Lists selectable Git paths. Working-tree paths include the repository root;
   * historical paths come from the requested tree. Returns Git errors as results.
   */
  async listFilePickerPaths(revision?: string): Promise<{ paths: string[]; root?: string } | ExecResult> {
    const location = await exec("git", {
      args: revision === undefined
        ? ["rev-parse", "--show-toplevel"]
        : ["rev-parse", "--verify", "--end-of-options", `${revision}^{tree}`],
      preserveStdout: true,
    });
    if (!location.success) return location;

    const rootOrTree = location.stdout.replace(/\n$/, "");
    const result = await exec("git", {
      args: revision === undefined
        ? ["ls-files", "--cached", "--deduplicate", "--full-name", "-z", "--", ":/"]
        : ["ls-tree", "--full-tree", "-r", "--name-only", "-z", rootOrTree, "--"],
      preserveStdout: true,
    });
    if (!result.success) return result;
    return {
      paths: result.stdout.split("\0").filter(Boolean),
      root: revision === undefined ? rootOrTree : undefined,
    };
  }

  /** Shows line attribution for a literal file path with optional filtering. */
  async gitBlame(
    file: string,
    range: string | undefined,
    ignoreWhitespace: boolean,
    capture = false,
  ): Promise<ExecResult | number> {
    const args = ["blame"];
    if (range !== undefined) args.push("-L", range);
    if (ignoreWhitespace) args.push("-w");
    args.push("--", file);
    return this.runDisplayCommand(args, capture);
  }

  private async runDisplayCommand(
    args: string[],
    capture: boolean,
    timeout?: number,
  ): Promise<ExecResult | number> {
    if (capture) return exec("git", { args, preserveStdout: true, timeout });

    return new Promise((resolve) => {
      const git = spawn("git", args, { stdio: "inherit" });
      git.once("error", (error) => {
        console.error(error.message);
        resolve(1);
      });
      git.once("close", (code) => resolve(code ?? 1));
    });
  }

  /** Returns ignored, untracked files relative to the current directory. */
  async listIgnoredFiles(): Promise<string[] | ExecResult> {
    const result = await exec("git", {
      args: ["ls-files", "--others", "--ignored", "--exclude-standard", "-z"],
      preserveStdout: true,
    });
    return result.success ? result.stdout.split("\0").filter(Boolean) : result;
  }

  /** Stages pathspecs with Git, streaming its prompt when patch mode is selected. */
  async stagePaths(
    paths: string[],
    options: { patch?: boolean; update?: boolean; force?: boolean; all?: boolean },
    literal = false,
  ): Promise<ExecResult | number> {
    const args = literal ? ["--literal-pathspecs", "add"] : ["add"];
    if (options.patch) args.push("--patch");
    if (options.all) args.push("--all");
    if (options.update) args.push("--update");
    if (options.force) args.push("--force");
    if (paths.length) args.push("--", ...paths);

    if (options.patch) return this.runDisplayCommand(args, false);
    return exec("git", { args });
  }

  async gitAdd(auto: boolean = false): Promise<ExecResult> {
    const isGitRepo = await gitHelper.isRepository();

    let result = {
      stdout: "",
      stderr: "",
      durationMs: 0,
      success: false,
      command: "git add",
    };

    if (!isGitRepo) {
      result.stderr = "Not a git repository";
      return result;
    }

    const status = await gitHelper.getStatus();
    const currentBranch = status.currentBranch;

    if (!currentBranch) {
      result.stderr = "Unable to get current branch";
      return result;
    }

    const stageableFiles = gitHelper.getStageableFiles(status.files);

    if (stageableFiles.length === 0) {
      result.stdout = "Working tree is clean.";
      result.success = true;
      return result;
    }

    let files: string[] = [];

    // if not auto ask for selection
    if (!auto) {
      files = await prompt.multiselect({
        message: "Select file to stage",
        options: gitHelper.getFileSelectOptions(stageableFiles),
        initialValues: ["."],
      });
      if (files?.length == 0) {
        result.stderr = "Please select valid option";
        return result;
      }
    } else {
      files = ["."];
    }

    const selectAll = files?.includes(".");

    // if not auto ask for confirmation
    if (!auto) {
      await prompt.confirm({
        message: selectAll
          ? "Stage all changes?"
          : `Stage "${files.join(", ")}"?`,
      });
    }

    result = await exec("git", {
      args: ["--literal-pathspecs", "add", "--", ...(selectAll ? ["."] : files)],
    });
    const target = selectAll ? "all changes" : files?.join(", ");

    if (result.success) {
      result.stdout = `${target} staged successfully.`;
      return result;
    }
    return result;
  }

  /** Removes paths from the index and preserves their working-tree files. */
  async gitRmCached(paths: string[], literal: boolean): Promise<ExecResult> {
    const args = literal ? ["--literal-pathspecs", "rm"] : ["rm"];
    return exec("git", { args: [...args, "--cached", "--", ...paths] });
  }

  /** Moves a tracked path and stages the move, returning Git's result. */
  async gitMv(source: string, destination: string): Promise<ExecResult> {
    return exec("git", { args: ["mv", "--", source, destination] });
  }

  /**
   * Creates or amends a commit, optionally staging the whole repository first.
   * Streams signer and hook output unless capture is requested.
   */
  async createCommit(
    message: string | undefined,
    flags: GitCommitFlags,
    capture = false,
  ): Promise<ExecResult | number> {
    if (flags.stageAll) {
      const staged = await this.stagePaths([], { all: true });
      if (typeof staged === "number" || !staged.success) return staged;
    }

    const args = ["commit"];
    if (flags.all && !flags.stageAll) args.push("--all");
    if (flags.amend) args.push("--amend");
    if (flags.allowEmpty) args.push("--allow-empty");
    if (flags.gpgSign) args.push("-S");
    if (message !== undefined) args.push("-m", message);
    else if (flags.amend) args.push("--no-edit");
    return this.runDisplayCommand(args, capture);
  }

  async gitCommit(
    message: string,
    isFetch: boolean = false,
  ): Promise<ExecResult> {
    const isGitRepo = await gitHelper.isRepository();

    const command = "git commit";

    let result = {
      stdout: "",
      stderr: "",
      durationMs: 0,
      success: false,
      command: command,
    };

    if (!isGitRepo) {
      result.stderr = "Not a git repository";
      return result;
    }

    const status = await gitHelper.getStatus(isFetch);
    const currentBranch = status.currentBranch;
    const stageableFiles = gitHelper.getStageableFiles(status.files);

    await output.currentBranch(currentBranch);

    if (status.summary.staged == 0) {
      const msg = stageableFiles?.length
        ? `
      No changes to commit,

      Add files to stagging
      ${stageableFiles?.map((item) => item?.path)?.join(", ")}
      `
        : "no changes to commit";
      result.stdout = msg;
      result.success = true;
      return result;
    }

    if (!currentBranch) {
      result.stderr = "Unable to get current branch";
      return result;
    }

    result = await exec("git", { args: ["commit", "-m", message] });

    return result;
  }

  /** Checks that the workflow is on a branch with no unfinished Git operation. */
  async gitFinalBranch(): Promise<ExecResult> {
    const directory = await exec("git", { args: ["rev-parse", "--absolute-git-dir"], preserveStdout: true });
    if (!directory.success) return directory;

    const gitDir = directory.stdout.replace(/\n$/, "");
    const active = ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply", "sequencer"]
      .some((entry) => existsSync(join(gitDir, entry)));
    if (active) {
      return { ...directory, success: false, stderr: "Finish or abort the current Git operation before running vh git final." };
    }

    const branch = await exec("git", { args: ["branch", "--show-current"] });
    if (!branch.success || branch.stdout) return branch;
    return { ...branch, success: false, stderr: "Check out a local branch before running vh git final." };
  }

  /** Pulls a branch using the selected integration strategy and Git's progress output. */
  async gitPullWithOptions(
    remote: string | undefined,
    branch: string | undefined,
    options: GitPullOptions,
    capture = false,
  ): Promise<ExecResult | number> {
    const args = ["pull"];
    if (options.rebase) args.push("--rebase");
    if (options.ffOnly) args.push("--ff-only");
    if (remote !== undefined) args.push("--", remote);
    if (branch !== undefined) args.push(branch);

    const result = await this.runDisplayCommand(args, capture, 0);
    return typeof result === "number" ? result : { ...result, command: "git pull" };
  }

  /** Pushes the requested refs with native Git options and reports Git's status. */
  async gitPushWithOptions(
    remote: string | undefined,
    refs: string[],
    options: GitPushOptions,
    capture = false,
  ): Promise<ExecResult | number> {
    const args = ["push"];
    if (options.setUpstream) args.push("--set-upstream");
    if (options.tags) args.push("--tags");
    if (options.forceWithLease) args.push("--force-with-lease");
    if (options.forceUnsafe) args.push("--force");
    if (options.delete) args.push("--delete");
    if (remote !== undefined) args.push("--", remote, ...refs);

    const result = await this.runDisplayCommand(args, capture, 0);
    return typeof result === "number" ? result : { ...result, command: "git push" };
  }

  async gitPush(force: "safe" | "unSafe" | undefined): Promise<ExecResult> {
    const isGitRepo = await gitHelper.isRepository();

    const forceFlag = force === "safe" ? "--force-with-lease" : force === "unSafe" ? "--force" : undefined;
    const args = ["push"];
    if (forceFlag) args.push(forceFlag);

    let result = {
      stdout: "",
      stderr: "",
      durationMs: 0,
      success: false,
      command: ["git", ...args].join(" "),
    };
    if (!isGitRepo) {
      result.stderr = "Not a git repository";
      return result;
    }

    const remotes = await gitHelper.getRemotes();
    const remote = remotes?.[0];

    if (!remote) {
      result.stderr = "Remote url not exist";
      return result;
    }

    const status = await gitHelper.getStatus();
    const currentBranch = status.currentBranch;

    if (!currentBranch) {
      result.stderr = "Unable to get current branch";
      return result;
    }

    if (currentBranch.detached) {
      result.stderr = "Can not push in detached mode";
      return result;
    }

    // if upstream exist then directly push it
    if (currentBranch.upstream) {
      await output.info(`Upstream for '${currentBranch.current}' exist`);
      return exec("git", { args, timeout: 0 });
    }
    const remoteBranch = `${remote}/${currentBranch.current}`;
    output.info(`Upstream for ${currentBranch.current} not exist`);
    output.info(
      `Creating Upstream for ${currentBranch.current} to ${remoteBranch} `,
    );
    output.info("Pushing to remote...");
    return exec("git", { args: ["push", "--set-upstream", "--", remote, currentBranch.current], timeout: 0 });
  }

  async gitPull(inputBranch: string): Promise<ExecResult> {
    const isGitRepo = await gitHelper.isRepository();

    const command = "git pull";

    let result = {
      stdout: "",
      stderr: "",
      durationMs: 0,
      success: false,
      command: command,
    };
    if (!isGitRepo) {
      result.stderr = "Not a git repository";
      return result;
    }

    const remotes = await gitHelper.getRemotes();
    const remote = remotes?.[0];

    if (!remote) {
      result.stderr = "Remote url not exist";
      return result;
    }

    const status = await gitHelper.getStatus(true);
    const currentBranch = status.currentBranch;

    await output.currentBranch(currentBranch);

    if (!status.summary.isClean) {
      result.stderr = "Please commit local chages before pull";
      return result;
    }

    if (!currentBranch) {
      result.stderr = "Unable to get current branch";
      return result;
    }

    if (currentBranch.detached) {
      result.stderr = "Can not pull in detached mode";
      return result;
    }

    // if input branch is available then use it and return
    if (inputBranch) {
      await output.info(`Pulling from ${inputBranch} remote...`);
      return exec("git", { args: ["pull", "--", remote, inputBranch], timeout: 0 });
    }

    // if upstream exist then directly pull it
    if (currentBranch.upstream) {
      await output.info(`Upstream for '${currentBranch.current}' exist`);
      return await exec(command);
    }

    result = await gitHelper.ensureUpstream(currentBranch.current, remote);

    if (!result.success) {
      return result;
    }

    return await exec("git pull");
  }

  async gitCheckout(
    inputBranch: string,
    newBranch: boolean,
  ): Promise<ExecResult> {
    const isGitRepo = await gitHelper.isRepository();

    const command = "git checkout";

    let result = {
      stdout: "",
      stderr: "",
      durationMs: 0,
      success: false,
      command: command,
    };
    if (!isGitRepo) {
      result.stderr = "Not a git repository";
      return result;
    }

    // if checkout with create new branch return early
    if (newBranch) {
      return await exec(`${command} -b '${inputBranch}'`);
    }
    // if checkout to existing branch return early
    if (inputBranch) {
      return await exec(`${command} '${inputBranch}'`);
    }

    const status = await gitHelper.getStatus();

    if (!status.summary.isClean) {
      result.stderr = `
      Local changes are present
      commit local changes to continue
      abort checkout
       `;
      return result;
    }

    const branchList = await gitHelper.getBranches("all");
    const localBranchNames = branchList
      .filter((branch) => !branch.remote)
      .map((branch) => branch.name);
    const branchNames = branchList.map((branch) => branch.name);

    const selectedBranch = await prompt.autocomplete({
      message: "Select branch",
      placeholder: "Search branches",
      options: [
        { value: "create-new-branch", label: "Create new branch" },
        ...branchNames.map((name) => ({ value: name, label: name })),
      ],
    });

    await prompt.confirm({ message: `Confirm selection ${selectedBranch}?` });

    const remotes = await gitHelper.getRemotes();
    const remote = remotes?.[0];

    // if remote branch selected
    if (selectedBranch?.includes(remote)) {
      const localBranch = selectedBranch.replace(`${remote}/`, "");
      if (localBranchNames?.includes(localBranch)) {
        await output.info("local branch exist checkout");
        return await exec(`${command} '${localBranch}'`);
      }
      await output.info("local branch  not exist");
      await output.info("creating local branch and start tracking");
      return await exec("git", { args: ["checkout", "--track", "--", selectedBranch] });
    }
    // if local branch selected direclty checkout
    if (selectedBranch != "create-new-branch") {
      return exec(`${command} '${selectedBranch}'`);
    }

    // if create new branch selected

    const userInput = await this.promptForNewBranch();

    if (userInput.toLowerCase() == "exit") {
      result.stdout = "Operation is canceled, exit...";
      result.success = true;
      return result;
    }

    return await exec(`${command} -b '${userInput}'`);
  }

  /** Lists branches for a picker, optionally including remote-tracking refs. */
  async listBranchChoices(includeRemotes = false): Promise<GitBranchChoice[] | ExecResult> {
    const refs = ["refs/heads/"];
    if (includeRemotes) refs.push("refs/remotes/");
    const result = await exec("git", {
      args: [
        "for-each-ref",
        "--format=%(HEAD)%09%(refname)%09%(upstream)%09%(symref)%09%(upstream:remotename)%09%(upstream:remoteref)%09%(push:remotename)%09%(push:remoteref)%09%(push)",
        ...refs,
      ],
      preserveStdout: true,
    });
    if (!result.success) return result;

    const branches: GitBranchChoice[] = [];
    for (const line of result.stdout.split("\n").filter(Boolean)) {
      const [head, ref, upstream, symbolicTarget, upstreamRemote, upstreamBranch, pushRemote, pushRef, pushTrackingRef] =
        line.split("\t");
      if (symbolicTarget) continue;
      const remote = ref.startsWith("refs/remotes/");
      const name = ref.slice(remote ? "refs/remotes/".length : "refs/heads/".length);
      branches.push({
        name, ref, upstream, upstreamRemote, upstreamBranch, pushRemote, pushRef, pushTrackingRef,
        current: head === "*", remote,
      });
    }
    return branches;
  }

  /** Runs a native branch listing or deletion and optionally captures the result. */
  async gitBranch(args: string[], capture = false): Promise<ExecResult | number> {
    return this.runDisplayCommand(["branch", ...args], capture);
  }

  /** Switches branches, optionally creating or tracking from a starting point. */
  async gitSwitch(branch?: string, create?: string, track = false): Promise<ExecResult> {
    const args = ["switch"];
    if (track) args.push("--track");
    if (create !== undefined) args.push("--create=" + create);
    if (branch !== undefined) args.push("--", branch);
    return exec("git", { args });
  }

  /** Runs a native merge or abort, optionally capturing command output. */
  async gitMerge(
    mode: GitMergeMode,
    branch: string | undefined,
    { allowUnrelatedHistories = false, capture = false }: {
      allowUnrelatedHistories?: boolean;
      capture?: boolean;
    } = {},
  ): Promise<ExecResult | number> {
    const args = ["merge"];
    if (mode === "abort") return this.runDisplayCommand([...args, "--abort"], capture);

    if (mode !== "merge") args.push(`--${mode}`);
    if (allowUnrelatedHistories) args.push("--allow-unrelated-histories");
    if (capture) args.push("--no-edit");
    if (branch !== undefined) args.push("--", branch);
    return this.runDisplayCommand(args, capture);
  }

  /** Replays commits or resumes or aborts the active rebase using native Git. */
  async gitRebase(
    mode: GitRebaseMode,
    upstream: string | undefined,
    capture = false,
  ): Promise<ExecResult | number> {
    const args = ["rebase"];
    if (mode !== "rebase") args.push(`--${mode}`);
    if (upstream !== undefined) args.push("--", upstream);
    return this.runDisplayCommand(args, capture);
  }

  /** Applies one commit or resumes or aborts a paused cherry-pick. */
  async gitCherryPick(
    mode: GitCommitReplayMode,
    revision: string | undefined,
    capture = false,
  ): Promise<ExecResult | number> {
    return this.runCommitReplay("cherry-pick", mode, revision, capture);
  }

  /** Creates an inverse commit or resumes or aborts an in-progress revert. */
  async gitRevert(
    mode: GitCommitReplayMode,
    revision: string | undefined,
    capture = false,
  ): Promise<ExecResult | number> {
    return this.runCommitReplay("revert", mode, revision, capture);
  }

  private async runCommitReplay(
    operation: "cherry-pick" | "revert",
    mode: GitCommitReplayMode,
    revision: string | undefined,
    capture: boolean,
  ): Promise<ExecResult | number> {
    if (mode !== "pick") {
      return this.runDisplayCommand([operation, `--${mode}`], capture);
    }

    const commit = await this.resolveCommit(revision ?? "HEAD");
    if (!commit.success) return commit;
    const args = operation === "revert" ? ["revert", "--no-edit"] : ["cherry-pick"];
    return this.runDisplayCommand([...args, "--", commit.stdout], capture);
  }

  /** Copies a file or interactively applies selected hunks to the working tree. */
  async gitCherryPickFile(file: PickedFile, patch: boolean): Promise<ExecResult | number> {
    const args = await preparePickedFileRestore(file, patch);
    if (!Array.isArray(args)) return args;
    if (patch) return this.runDisplayCommand(args, false);

    const result = await exec("git", { args });
    if (result.success) result.stdout = `Copied "${file.path}" into the working tree.`;
    return result;
  }

  /** Lists configured remotes with optional fetch and push URLs. */
  async gitRemoteList(verbose: boolean, capture = false): Promise<ExecResult | number> {
    return this.runDisplayCommand(verbose ? ["remote", "-v"] : ["remote"], capture);
  }

  /** Reads remote names for the picker without querying a remote server. */
  async listRemoteNames(): Promise<string[] | ExecResult> {
    const result = await exec("git", { args: ["remote"] });
    return result.success ? result.stdout.split("\n").filter(Boolean) : result;
  }

  /** Applies a local remote configuration change and omits URLs from the command label. */
  async gitRemoteChange(operation: GitRemoteOperation, name: string, value?: string): Promise<ExecResult> {
    const args = ["remote", operation, "--", name];
    if (value !== undefined) args.push(value);
    const result = await exec("git", { args });
    const messages: Record<GitRemoteOperation, string> = {
      add: `Added remote "${name}".`,
      rename: `Renamed remote "${name}" to "${value}".`,
      remove: `Removed remote "${name}".`,
      "set-url": `Updated the URL for remote "${name}".`,
    };
    return {
      ...result,
      command: `git remote ${operation}`,
      stdout: result.success ? messages[operation] : result.stdout,
    };
  }

  /** Fetches refs and objects, streaming Git's progress by default. */
  async gitFetch(
    remote: string | undefined,
    options: GitFetchOptions,
    capture = false,
  ): Promise<ExecResult | number> {
    const args = ["fetch"];
    if (options.all) args.push("--all");
    if (options.prune) args.push("--prune");
    if (options.tags) args.push("--tags");
    if (remote !== undefined) args.push("--", remote);

    const result = await this.runDisplayCommand(args, capture, 0);
    return typeof result === "number" ? result : { ...result, command: "git fetch" };
  }

  /** Lists paths with changes in the working tree or index for the restore picker. */
  async listRestorePaths(staged: boolean): Promise<string[] | ExecResult> {
    const args = ["diff", "--name-only", "--no-relative", "--no-renames", "-z"];
    if (staged) args.push("--cached");
    const result = await exec("git", { args: [...args, "--"], preserveStdout: true });
    return result.success ? result.stdout.split("\0").filter(Boolean) : result;
  }

  /** Restores working files or unstages paths using native Git. */
  async gitRestore(paths: string[], staged: boolean, literal: boolean): Promise<ExecResult> {
    const args = ["restore"];
    if (staged) args.push("--staged");
    const targets = literal ? paths.map((path) => `:(top,literal)${path}`) : paths;
    const result = await exec("git", { args: [...args, "--", ...targets] });
    if (result.success) result.stdout = staged ? "Unstaged the selected changes." : "Restored the selected working files.";
    return result;
  }

  /** Resolves one commit while treating the revision as a literal argument. */
  async resolveCommit(ref: string): Promise<ExecResult> {
    return exec("git", { args: ["rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`] });
  }

  /** Moves HEAD using the requested native reset mode and a pinned commit. */
  async gitReset(mode: GitResetMode, commit: string, capture = false): Promise<ExecResult | number> {
    return this.runDisplayCommand(["reset", `--${mode}`, commit, "--"], capture);
  }

  /** Lists stash selectors with their commit IDs and labels for the picker. */
  async listStashChoices(): Promise<GitStashEntry[] | ExecResult> {
    const result = await exec("git", {
      args: ["stash", "list", "--format=%gd%x00%H%x00%gs", "-z"],
      preserveStdout: true,
    });
    if (!result.success) return result;

    const fields = result.stdout.split("\0");
    const choices: GitStashEntry[] = [];
    for (let index = 0; index + 2 < fields.length; index += 3) {
      const [ref, hash, subject] = fields.slice(index, index + 3);
      choices.push({ ref, hash, subject });
    }
    return choices;
  }

  /** Runs a stash action and rejects a selected stash if its selector changed. */
  async gitStash(
    operation: GitStashOperation,
    operands: string[],
    options: { message?: string; selected?: GitStashEntry; json?: boolean },
  ): Promise<ExecResult | number> {
    if (options.selected) {
      const current = await this.resolveCommit(options.selected.ref);
      if (!current.success || current.stdout !== options.selected.hash) {
        return { ...current, success: false, stderr: "The selected stash changed. Select it again." };
      }
    }

    const args = ["stash", operation];
    if (options.message !== undefined) args.push("--message", options.message);
    if (operands.length) args.push("--", ...operands);
    return this.runDisplayCommand(args, options.json ?? false);
  }

  /** Lists local tags, optionally filtered by name pattern. */
  async gitTagList(pattern: string | undefined, capture = false): Promise<ExecResult | number> {
    const args = ["tag", "--list"];
    if (pattern !== undefined) args.push("--", pattern);
    return this.runDisplayCommand(args, capture);
  }

  /** Creates a tag, using an annotation when requested or given a message. */
  async gitTagCreate(
    name: string,
    ref: string | undefined,
    options: { annotate?: boolean; message?: string },
  ): Promise<ExecResult> {
    const args = ["tag"];
    if (options.annotate) args.push("--annotate");
    if (options.message !== undefined) args.push("--message", options.message);
    args.push("--", name);
    if (ref !== undefined) args.push(ref);
    const result = await exec("git", { args });
    if (result.success) result.stdout = `Created tag "${name}".`;
    return result;
  }

  // small helpers

  private async promptForNewBranch(): Promise<string> {
    return prompt.input({
      message: "Branch name",
      placeholder: "feature/login (Enter exit for cancel)",
      validate(value) {
        if (!value?.trim()) {
          return "Branch name is required.";
        }

        return undefined;
      },
    });
  }
}

export const gitCommandService = new GitCommandServices();
