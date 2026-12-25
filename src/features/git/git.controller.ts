import { join } from "node:path";
import chalk from "chalk";
import { output } from "../../shared/helpers/output/index.ts";
import { prompt } from "../../shared/helpers/prompt/prompt.ts";
import { prepareBranchReplacement, replaceBranchHistory } from "./git-history.service.ts";
import { resolvePickedFile } from "./git-file-pick.service.ts";
import { gitCommandService, type GitCommitReplayMode, type GitCloneOptions, type GitCommitFlags, type GitDiffFlag, type GitFetchOptions, type GitMergeMode, type GitRebaseMode, type GitResetMode, type GitStashEntry, type GitStashOperation, type GitRemoteOperation, type GitPullOptions, type GitPushOptions, type GitStatusFlag } from "./git.service.ts";

export type CommandOptions = {
  json?: boolean;
  force?: boolean;
  forceUnsafe: boolean;
  newBranch: boolean;
};

type GitMergeOptions = {
  ff?: boolean;
  squash?: boolean;
  abort?: boolean;
  allowUnrelatedHistories?: boolean;
  replaceHistory?: boolean;
  yes?: boolean;
  json?: boolean;
};

type GitLogOptions = {
  oneline?: boolean;
  graph?: boolean;
  decorate?: boolean;
  maxCount?: string;
  author?: string;
  since?: string;
  json?: boolean;
};

const logToggles = [
  { value: "oneline", label: "--oneline", hint: "One line per commit" },
  { value: "graph", label: "--graph", hint: "Commit graph" },
  { value: "decorate", label: "--decorate", hint: "Branch and tag names" },
] as const;

const logFilters = [
  { value: "maxCount", label: "-n", flag: "--max-count", message: "Number of commits", placeholder: "10" },
  { value: "author", label: "--author", flag: "--author", message: "Author pattern", placeholder: "Name or email" },
  { value: "since", label: "--since", flag: "--since", message: "Since date", placeholder: "2 weeks ago" },
] as const;

function validateLogCount(value: string): string | undefined {
  if (!/^\d+$/.test(value) || Number(value) > 2147483647) {
    return "Enter a whole number from 0 to 2147483647.";
  }
}

function validateCloneDepth(value: string): string | undefined {
  if (!/^\d+$/.test(value) || Number(value) < 1 || !Number.isSafeInteger(Number(value))) {
    return "Enter a positive whole number for the clone depth.";
  }
}

/** Routes Git CLI actions to the service and formats their results. */
class GitCommandController {
  constructor() {
    this.gitInit = this.gitInit.bind(this);
    this.gitClone = this.gitClone.bind(this);
    this.gitStatus = this.gitStatus.bind(this);
    this.gitDiff = this.gitDiff.bind(this);
    this.gitLog = this.gitLog.bind(this);
    this.gitShow = this.gitShow.bind(this);
    this.gitBlame = this.gitBlame.bind(this);
    this.gitAdd = this.gitAdd.bind(this);
    this.gitRm = this.gitRm.bind(this);
    this.gitMv = this.gitMv.bind(this);
    this.gitCommit = this.gitCommit.bind(this);
    this.gitFinal = this.gitFinal.bind(this);
    this.gitPush = this.gitPush.bind(this);
    this.gitPull = this.gitPull.bind(this);
    this.gitCommitWithAdd = this.gitCommitWithAdd.bind(this);
    this.gitPushWithCommitAndAdd = this.gitPushWithCommitAndAdd.bind(this);
    this.gitPullWithCommitAndAdd = this.gitPullWithCommitAndAdd.bind(this);
    this.gitPushWithPullAndCommit = this.gitPushWithPullAndCommit.bind(this);
    this.gitCheckout = this.gitCheckout.bind(this);
    this.gitCheckoutWithCommitAndAdd =
      this.gitCheckoutWithCommitAndAdd.bind(this);
    this.gitBranch = this.gitBranch.bind(this);
    this.gitSwitch = this.gitSwitch.bind(this);
    this.gitMerge = this.gitMerge.bind(this);
    this.gitRebase = this.gitRebase.bind(this);
    this.gitCherryPick = this.gitCherryPick.bind(this);
    this.gitRestore = this.gitRestore.bind(this);
    this.gitRevert = this.gitRevert.bind(this);
    this.gitReset = this.gitReset.bind(this);
    this.gitStash = this.gitStash.bind(this);
    this.gitTag = this.gitTag.bind(this);
    this.gitRemote = this.gitRemote.bind(this);
    this.gitFetch = this.gitFetch.bind(this);
  }

  /**
   * Initializes Git using the optional initial branch and output options.
   * Reports Git errors and sets a failing exit status.
   */
  async gitInit(options: { json?: boolean; initialBranch?: string }): Promise<void> {
    const result = await gitCommandService.gitInit(
      options.initialBranch,
      !options.json && Boolean(process.stdin.isTTY && process.stdout.isTTY),
    );
    if (!result.success) process.exitCode = 1;
    await output.autoPrint(result, options);
  }

  /** Clones a repository supplied directly or chosen through terminal prompts. */
  async gitClone(
    repository: string | undefined,
    directory: string | undefined,
    options: GitCloneOptions & { json?: boolean },
  ): Promise<void> {
    const interactive = !options.json && process.stdin.isTTY && process.stdout.isTTY;
    if (repository === undefined && interactive) {
      if (options.depth === undefined && options.branch === undefined && !options.recurseSubmodules && !options.mirror) {
        options = await this.promptForCloneOptions();
      }
      repository = (await prompt.input({
        message: "Repository URL or local path",
        validate: (value) => value?.trim() ? undefined : "Enter a repository URL or path.",
      })).trim();
      directory = await prompt.input({ message: "Destination directory (Enter for Git's default)" });
      if (!directory.trim()) directory = undefined;
    }

    const depthError = options.depth === undefined ? undefined : validateCloneDepth(options.depth);
    if (!repository || directory === "" || options.branch === "" || depthError) {
      console.error(depthError ?? "Specify a repository and use nonempty branch and destination arguments.");
      process.exitCode = 1;
      return;
    }

    const result = await gitCommandService.gitClone(repository, directory, options, options.json);
    await this.printGitDisplayResult(result, options);
  }

  private async promptForCloneOptions(): Promise<GitCloneOptions> {
    const selection = await prompt.multiselect<keyof GitCloneOptions>({
      message: "Select Git clone options",
      options: [
        { value: "depth", label: "--depth", hint: "Shallow clone (default depth: 1)" },
        { value: "branch", label: "-b, --branch", hint: "Check out a branch or tag" },
        { value: "recurseSubmodules", label: "--recurse-submodules", hint: "Initialize submodules" },
        { value: "mirror", label: "--mirror", hint: "Bare repository with mirrored refs" },
      ],
      required: false,
    });

    const options: GitCloneOptions = {
      recurseSubmodules: selection.includes("recurseSubmodules"),
      mirror: selection.includes("mirror"),
    };
    if (selection.includes("depth")) {
      options.depth = (await prompt.input({
        message: "Clone depth (Enter for 1)",
        defaultValue: "1",
        validate: (value) => validateCloneDepth(value?.trim() || "1"),
      })).trim() || "1";
    }
    if (selection.includes("branch")) {
      options.branch = (await prompt.input({
        message: "Branch or tag name",
        validate: (value) => value?.trim() ? undefined : "Enter a branch or tag name.",
      })).trim();
    }
    return options;
  }

  /** Runs Git status using the supplied options or terminal selections. */
  async gitStatus(options: {
    json?: boolean;
    short?: boolean;
    branch?: boolean;
    ignored?: boolean;
  }): Promise<void> {
    let flags: GitStatusFlag[] = [];
    if (options.short) flags.push("--short");
    if (options.branch) flags.push("--branch");
    if (options.ignored) flags.push("--ignored");

    if (!flags.length && !options.json && process.stdin.isTTY && process.stdout.isTTY) {
      flags = await prompt.multiselect<GitStatusFlag>({
        message: "Select Git status options",
        options: [
          { value: "--short", label: "-s, --short", hint: "Short format" },
          { value: "--branch", label: "-b, --branch", hint: "Branch and tracking info" },
          { value: "--ignored", label: "--ignored", hint: "Include ignored files" },
        ],
        initialValues: ["--short"],
        required: false,
      });
    }

    const result = await gitCommandService.gitStatus(flags);
    await output.autoPrint(result, options);
  }

  /** Shows Git diff using explicit arguments or interactive selections. */
  async gitDiff(
    commit: string | undefined,
    options: { staged?: boolean; stat?: boolean; wordDiff?: boolean; json?: boolean },
  ): Promise<void> {
    let flags: GitDiffFlag[] = [];
    if (options.staged) flags.push("--staged");
    if (options.stat) flags.push("--stat");
    if (options.wordDiff) flags.push("--word-diff");

    if (commit === undefined && !flags.length && !options.json &&
        process.stdin.isTTY && process.stdout.isTTY) {
      const selection = await prompt.multiselect<GitDiffFlag | "commit">({
        message: "Select Git diff options",
        options: [
          { value: "--staged", label: "--staged / --cached", hint: "Staged changes" },
          { value: "commit", label: "Compare against a commit" },
          { value: "--stat", label: "--stat", hint: "Change summary" },
          { value: "--word-diff", label: "--word-diff", hint: "Word-level changes" },
        ],
        required: false,
      });
      flags = selection.filter((value) => value !== "commit");
      if (selection.includes("commit")) {
        commit = await this.selectRevision();
        if (commit === undefined) return;
      }
    }

    const result = await gitCommandService.gitDiff(flags, commit, options.json);
    await this.printGitDisplayResult(result, options);
  }

  /** Shows commit history with explicit flags or interactive selections. */
  async gitLog(options: GitLogOptions): Promise<void> {
    const explicit = logToggles.some(({ value }) => options[value]) ||
      logFilters.some(({ value }) => options[value] !== undefined);
    const selected = !explicit && !options.json && process.stdin.isTTY && process.stdout.isTTY
      ? await this.promptForLogOptions()
      : options;

    const countError = selected.maxCount === undefined
      ? undefined
      : validateLogCount(selected.maxCount);
    if (countError) {
      console.error(`Invalid commit count. ${countError}`);
      process.exitCode = 1;
      return;
    }

    const args: string[] = logToggles.filter(({ value }) => selected[value]).map(({ label }) => label);
    for (const { value, flag } of logFilters) {
      if (selected[value] !== undefined) args.push(`${flag}=${selected[value]}`);
    }
    const result = await gitCommandService.gitLog(args, options.json);
    await this.printGitDisplayResult(result, options);
  }

  private async promptForLogOptions(): Promise<GitLogOptions> {
    const selection = await prompt.multiselect({
      message: "Select Git log options",
      options: [...logToggles, ...logFilters],
      initialValues: ["oneline"],
      required: false,
    });

    const options: GitLogOptions = {};
    for (const { value } of logToggles) {
      if (selection.includes(value)) options[value] = true;
    }
    for (const { value, message, placeholder } of logFilters) {
      if (!selection.includes(value)) continue;
      options[value] = (await prompt.input({
        message,
        placeholder,
        validate: (input) => {
          const trimmed = input?.trim() ?? "";
          if (value === "maxCount") return validateLogCount(trimmed);
          if (!trimmed) return "Enter a value.";
        },
      })).trim();
    }
    return options;
  }

  /** Shows a Git object using an explicit target or a terminal selection. */
  async gitShow(
    object: string | undefined,
    options: { stat?: boolean; json?: boolean },
  ): Promise<void> {
    let stat = options.stat ?? false;
    if (object === undefined && !stat && !options.json &&
        process.stdin.isTTY && process.stdout.isTTY) {
      const mode = await prompt.select<"commit" | "file" | "stat">({
        message: "What would you like to show?",
        options: [
          { value: "commit", label: "Commit details", hint: "Message and patch" },
          { value: "file", label: "File at a revision", hint: "commit:path" },
          { value: "stat", label: "--stat", hint: "Per-file change summary" },
        ],
        initialValue: "commit",
      });

      const revision = await this.selectRevision();
      if (revision === undefined) return;
      object = revision;
      stat = mode === "stat";
      if (mode === "file") {
        const path = await this.selectGitFile(revision);
        if (path === undefined) return;
        object = `${revision}:${path}`;
      }
    }

    const result = await gitCommandService.gitShow(object, stat, options.json);
    await this.printGitDisplayResult(result, options);
  }

  /** Shows line attribution for an explicit file or terminal selections. */
  async gitBlame(
    file: string | undefined,
    options: { L?: string; ignoreWhitespace?: boolean; json?: boolean },
  ): Promise<void> {
    let range = options.L;
    let ignoreWhitespace = options.ignoreWhitespace ?? false;

    if (file === undefined && !options.json && process.stdin.isTTY && process.stdout.isTTY) {
      file = await this.selectGitFile();
      if (file === undefined) return;
      if (range === undefined && !ignoreWhitespace) {
        const selection = await prompt.multiselect<"range" | "whitespace">({
          message: "Select Git blame options",
          options: [
            { value: "range", label: "-L", hint: "Limit to a line range" },
            { value: "whitespace", label: "-w", hint: "Ignore whitespace changes" },
          ],
          required: false,
        });
        ignoreWhitespace = selection.includes("whitespace");
        if (selection.includes("range")) {
          range = (await prompt.input({
            message: "Line range",
            placeholder: "5,12",
            validate: (value) => value?.trim() ? undefined : "Enter a range such as 5,12.",
          })).trim();
        }
      }
    }

    if (!file) {
      console.error("A file path is required. Usage: vh git blame [-L <range>] [-w] <file>");
      process.exitCode = 1;
      return;
    }
    const result = await gitCommandService.gitBlame(file, range, ignoreWhitespace, options.json);
    await this.printGitDisplayResult(result, options);
  }

  private async selectGitFile(revision?: string): Promise<string | undefined> {
    const result = await gitCommandService.listFilePickerPaths(revision);
    if (!("paths" in result)) {
      await this.printGitDisplayResult(result, {});
      return;
    }
    if (!result.paths.length) {
      console.error(revision === undefined ? "No tracked files found." : "No files found at this revision.");
      process.exitCode = 1;
      return;
    }

    const path = await this.selectFilePath(result.paths);
    return result.root ? join(result.root, path) : path;
  }

  private async selectFilePath(paths: string[]): Promise<string> {
    let folder = "";
    while (true) {
      const files = paths.filter((path) => path.startsWith(folder));
      const folders = new Set<string>();
      for (const path of files) {
        const slash = path.indexOf("/", folder.length);
        if (slash !== -1) folders.add(path.slice(0, slash + 1));
      }

      const safeLabel = (path: string) => JSON.stringify(path).slice(1, -1);
      const selection = await prompt.autocomplete<string>({
        message: folder ? `Select a file in ${safeLabel(folder)}` : "Select a file",
        placeholder: "Search by file name or path",
        options: [
          ...(folder ? [{ value: "", label: "../", hint: "Parent folder" }] : []),
          ...Array.from(folders, (path) => ({ value: path, label: safeLabel(path), hint: "Folder" })),
          ...files.map((path) => ({ value: path, label: safeLabel(path) })),
        ],
      });

      if (!selection) {
        folder = folder.slice(0, folder.lastIndexOf("/", folder.length - 2) + 1);
      } else if (selection.endsWith("/")) {
        folder = selection;
      } else {
        return selection;
      }
    }
  }

  private async selectRevision(message = "Select a commit or revision", ref?: string): Promise<string | undefined> {
    const commits = await gitCommandService.listRecentCommits(ref);
    if (!Array.isArray(commits)) {
      await this.printGitDisplayResult(commits, {});
      return;
    }
    if (!commits.length) {
      console.error("No commits found in this repository.");
      process.exitCode = 1;
      return;
    }

    const manual = "manual";
    // Keep commit metadata on a single terminal line without control sequences.
    const clean = (value: string) => value.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ");
    const revision = await prompt.select<string>({
      message,
      options: [
        ...commits.map(({ hash, shortHash, subject, author, date }) => ({
          value: hash,
          label: `${shortHash}  ${clean(author)}  ${date}  ${clean(subject)}`,
        })),
        { value: manual, label: "Enter a revision manually" },
      ],
    });

    if (revision !== manual) return revision;
    return (await prompt.input({
      message: "Commit or revision",
      placeholder: "HEAD",
      defaultValue: "HEAD",
    })).trim() || "HEAD";
  }

  private async printGitDisplayResult(
    result: Awaited<ReturnType<typeof gitCommandService.gitLog>>,
    options: { json?: boolean },
  ): Promise<void> {
    if (typeof result === "number") {
      process.exitCode = result;
      return;
    }

    if (!result.success) process.exitCode = 1;
    await output.autoPrint(result, options);
  }

  /** Stages explicit paths or opens the interactive staging menu. */
  async gitAdd(
    paths: string[],
    options: { patch?: boolean; update?: boolean; force?: boolean; json?: boolean },
  ): Promise<void> {
    if (paths.length || options.patch || options.update || options.force) {
      if (options.json && options.patch) {
        console.error("--patch requires interactive output. Run it without --json.");
        process.exitCode = 1;
        return;
      }
      const result = await gitCommandService.stagePaths(paths, options);
      await this.printGitDisplayResult(result, options);
      return;
    }

    if (options.json || !process.stdin.isTTY || !process.stdout.isTTY) {
      console.error("Specify a path or staging option. Usage: vh git add [options] <path>");
      process.exitCode = 1;
      return;
    }

    const mode = await prompt.select<"paths" | "patch" | "update" | "force">({
      message: "How would you like to stage changes?",
      options: [
        { value: "paths", label: "Stage files or all changes (.)" },
        { value: "patch", label: "-p, --patch", hint: "Choose individual hunks" },
        { value: "update", label: "-u, --update", hint: "Tracked updates and deletions" },
        { value: "force", label: "-f, --force", hint: "Choose ignored files" },
      ],
      initialValue: "paths",
    });

    if (mode === "force") {
      await this.stageIgnoredFiles();
      return;
    }
    if (mode === "update") {
      await prompt.confirm({ message: "Stage all tracked updates and deletions?" });
    }

    const result = mode === "paths"
      ? await gitCommandService.gitAdd()
      : await gitCommandService.stagePaths([], { [mode]: true });
    await this.printGitDisplayResult(result, options);
  }

  private async stageIgnoredFiles(): Promise<void> {
    const files = await gitCommandService.listIgnoredFiles();
    if (!Array.isArray(files)) {
      await this.printGitDisplayResult(files, {});
      return;
    }
    if (!files.length) {
      await output.info("No ignored files found.");
      return;
    }

    const paths = await prompt.multiselect({
      message: "Select ignored files to stage",
      options: files.map((path) => ({ value: path, label: JSON.stringify(path).slice(1, -1) })),
      required: false,
    });
    if (!paths.length) return;
    await prompt.confirm({ message: "Force-stage the selected ignored files?", initialValue: false });
    const result = await gitCommandService.stagePaths(paths, { force: true }, true);
    await this.printGitDisplayResult(result, {});
  }

  /** Removes tracked paths from the index, optionally selecting a file first. */
  async gitRm(
    paths: string[],
    options: { cached?: boolean; json?: boolean },
  ): Promise<void> {
    if (paths.length && !options.cached) {
      console.error("Use --cached to untrack files while keeping them on disk.");
      process.exitCode = 1;
      return;
    }

    const interactive = !options.json && process.stdin.isTTY && process.stdout.isTTY;
    const selected = !paths.length && interactive;
    if (selected) {
      const file = await this.selectGitFile();
      if (file === undefined) return;
      await prompt.confirm({
        message: "Untrack the selected file and keep it on disk?",
        initialValue: false,
      });
      paths = [file];
    }
    if (!paths.length) {
      console.error("Specify a tracked file. Usage: vh git rm --cached <file>");
      process.exitCode = 1;
      return;
    }

    const result = await gitCommandService.gitRmCached(paths, selected);
    await this.printGitDisplayResult(result, options);
  }

  /** Moves a tracked path using explicit arguments or terminal prompts. */
  async gitMv(
    source: string | undefined,
    destination: string | undefined,
    options: { json?: boolean },
  ): Promise<void> {
    if (!options.json && process.stdin.isTTY && process.stdout.isTTY) {
      if (source === undefined) {
        source = await this.selectGitFile();
        if (source === undefined) return;
      }
      if (destination === undefined) {
        destination = await prompt.input({
          message: "Destination path (relative to the current directory)",
          placeholder: "src/new-name.ts",
          validate: (value) => value ? undefined : "Enter a destination path.",
        });
      }
    }
    if (!source || !destination) {
      console.error("Specify a source and destination. Usage: vh git mv <old> <new>");
      process.exitCode = 1;
      return;
    }

    const result = await gitCommandService.gitMv(source, destination);
    await this.printGitDisplayResult(result, options);
  }

  /** Records a commit with direct flags or terminal selections. */
  async gitCommit(
    positionalMessage: string | undefined,
    options: GitCommitFlags & { message?: string; json?: boolean },
  ): Promise<void> {
    let message = options.message ?? positionalMessage;
    let flags: GitCommitFlags = options;
    const interactive = !options.json && process.stdin.isTTY && process.stdout.isTTY;

    if (interactive && message === undefined &&
        !options.all && !options.stageAll && !options.amend && !options.allowEmpty && !options.gpgSign) {
      const selection = await prompt.multiselect<keyof GitCommitFlags>({
        message: "Select Git commit options",
        options: [
          { value: "all", label: "-a, --all", hint: "Stage tracked changes" },
          { value: "stageAll", label: "--stage-all", hint: "Stage all changes, including new files" },
          { value: "amend", label: "--amend", hint: "Replace the current commit" },
          { value: "allowEmpty", label: "--allow-empty", hint: "Allow no tree changes" },
          { value: "gpgSign", label: "-S", hint: "Sign the commit" },
        ],
        required: false,
      });
      flags = Object.fromEntries(selection.map((flag) => [flag, true]));
      if (flags.amend) {
        await prompt.confirm({ message: "Replace the current commit?", initialValue: false });
      }
    }

    if (message === undefined && interactive && !options.amend) {
      message = await prompt.input({
        message: flags.amend ? "Commit message (Enter to keep the current message)" : "Commit message",
        validate: (value) => flags.amend || value?.trim() ? undefined : "Enter a commit message.",
      });
      if (flags.amend && !message.trim()) message = undefined;
    }
    if ((message === undefined && !flags.amend) || (flags.stageAll && message !== undefined && !message.trim())) {
      console.error("A commit message is required. Use -m <message>.");
      process.exitCode = 1;
      return;
    }

    const result = await gitCommandService.createCommit(message, flags, options.json);
    await this.printGitDisplayResult(result, options);
  }

  /** Stages, commits, pulls, and pushes in order, stopping when any step fails. */
  async gitFinal(): Promise<void> {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      console.error("Run vh git final in a terminal to enter a message and select a pull branch.");
      process.exitCode = 1;
      return;
    }

    const current = await gitCommandService.gitFinalBranch();
    if (!current.success) {
      await this.printGitDisplayResult(current, {});
      return;
    }
    const remotes = await gitCommandService.listRemoteNames();
    if (!Array.isArray(remotes)) {
      await this.printGitDisplayResult(remotes, {});
      return;
    }
    if (!remotes.length) {
      console.error("Configure a remote before running vh git final.");
      process.exitCode = 1;
      return;
    }

    const staged = await gitCommandService.stagePaths([], { all: true });
    if (!await this.checkFinalStep(staged)) return;
    if (typeof staged !== "number" && staged.stderr) console.error(staged.stderr);
    const stagedPaths = await gitCommandService.listRestorePaths(true);
    if (!Array.isArray(stagedPaths)) {
      await this.printGitDisplayResult(stagedPaths, {});
      return;
    }
    if (stagedPaths.length) {
      const message = await prompt.input({
        message: "Commit message",
        placeholder: "auto-comit",
        defaultValue: "auto-comit",
      });
      if (!await this.checkFinalBranch(current.stdout)) return;
      console.log("Committing staged changes");
      if (!await this.checkFinalStep(await gitCommandService.createCommit(message.trim() || "auto-comit", {}))) return;
    } else {
      console.log("No changes to commit");
    }

    await this.finalPullAndPush(current.stdout, remotes);
  }

  private async finalPullAndPush(currentName: string, remotes: string[]): Promise<void> {
    const branches = await gitCommandService.listBranchChoices(true);
    if (!Array.isArray(branches)) {
      await this.printGitDisplayResult(branches, {});
      return;
    }
    const current = branches.find(({ current, name }) => current && name === currentName);
    if (!current) {
      console.error(`Could not find an active branch with commits named "${currentName}".`);
      process.exitCode = 1;
      return;
    }

    const ref = await prompt.autocomplete({
      message: "Select a branch to pull from",
      placeholder: "Search local and remote-tracking branches",
      initialValue: current.ref,
      options: branches.map(({ ref, name, current, remote, upstream }) => ({
        value: ref,
        label: name,
        hint: current ? "Current branch" : remote ? "Remote-tracking" : upstream || "Local",
      })),
    });
    const source = branches.find((branch) => branch.ref === ref);
    if (!source || !await this.checkFinalBranch(currentName)) return;

    const defaultRemote = remotes.find((remote) => remote === current.upstreamRemote)
      ?? remotes.find((remote) => remote === "origin")
      ?? remotes[0];
    const trackedRemote = source.remote
      ? remotes.filter((remote) => ref.startsWith(`refs/remotes/${remote}/`))
        .reduce<string | undefined>((best, candidate) => !best || candidate.length > best.length ? candidate : best, undefined)
      : undefined;
    if (source.remote && !trackedRemote) {
      console.error(`No configured remote matches "${source.name}".`);
      process.exitCode = 1;
      return;
    }

    const pullRemote = trackedRemote ?? (source.upstreamRemote || defaultRemote);
    const pullBranch = trackedRemote ? ref.slice(`refs/remotes/${trackedRemote}/`.length)
      : (source.upstreamBranch || source.name);
    console.log(`Pulling ${source.name} from ${pullRemote}`);
    if (!await this.checkFinalStep(await gitCommandService.gitPullWithOptions(pullRemote, pullBranch, {}))) return;
    if (!await this.checkFinalBranch(currentName)) return;

    const pushRemote = remotes.find((remote) => remote === current.pushRemote) ?? defaultRemote;
    const pushTrackingPrefix = `refs/remotes/${pushRemote}/`;
    const pushTrackingRef = current.pushTrackingRef.startsWith(pushTrackingPrefix)
      ? `refs/heads/${current.pushTrackingRef.slice(pushTrackingPrefix.length)}` : "";
    const pushRef = current.pushRef || pushTrackingRef || current.ref;
    const setUpstream = !current.upstreamRemote || current.upstreamRemote === ".";
    console.log(`Pushing ${currentName} to ${pushRemote}`);
    const result = await gitCommandService.gitPushWithOptions(
      pushRemote, [`${current.ref}:${pushRef}`], { setUpstream },
    );
    await this.printGitDisplayResult(result, {});
  }

  private async checkFinalBranch(expected: string): Promise<boolean> {
    const branch = await gitCommandService.gitFinalBranch();
    if (!await this.checkFinalStep(branch)) return false;
    if (branch.stdout === expected) return true;

    console.error(`The current branch changed from "${expected}". Run vh git final again.`);
    process.exitCode = 1;
    return false;
  }

  private async checkFinalStep(result: Awaited<ReturnType<typeof gitCommandService.createCommit>>): Promise<boolean> {
    if (typeof result === "number" ? result === 0 : result.success) return true;
    await this.printGitDisplayResult(result, {});
    return false;
  }

  /** Pushes explicit refs or asks for a push operation and its destination. */
  async gitPush(
    remote: string | undefined,
    refs: string[],
    options: GitPushOptions & { force?: boolean; json?: boolean },
  ): Promise<void> {
    let flags: GitPushOptions = { ...options, forceWithLease: options.forceWithLease || options.force };
    if (flags.forceWithLease && flags.forceUnsafe) {
      console.error("Choose --force-with-lease or --force-unsafe.");
      process.exitCode = 1;
      return;
    }
    const interactive = !options.json && process.stdin.isTTY && process.stdout.isTTY;
    const explicitMode = flags.setUpstream || flags.tags || flags.forceWithLease || flags.forceUnsafe || flags.delete;
    const pickMode = interactive && remote === undefined && !explicitMode;

    if (pickMode) {
      const mode = await prompt.select<"default" | "setUpstream" | "tags" | "forceWithLease" | "delete">({
        message: "Choose a Git push operation",
        options: [
          { value: "default", label: "Push current branch" },
          { value: "setUpstream", label: "-u, --set-upstream", hint: "Push a branch and record its upstream" },
          { value: "tags", label: "--tags", hint: "Push all local tags" },
          { value: "forceWithLease", label: "--force-with-lease", hint: "Force push if the remote ref matches the expected state" },
          { value: "delete", label: "--delete", hint: "Delete a remote branch" },
        ],
        initialValue: "default",
      });

      if (mode === "default") {
        await this.pushCurrentBranch(options);
        return;
      }
      flags = { [mode]: true };
    }

    if (interactive && (pickMode || flags.delete || flags.setUpstream)) {
      if (remote === undefined) {
        const selected = await this.selectRemoteName("Select a remote to push to", !flags.delete && !flags.setUpstream);
        if (selected === undefined) return;
        remote = selected || undefined;
      }
      if (!refs.length && (flags.delete || flags.setUpstream)) {
        const branch = flags.delete
          ? await this.selectRemoteBranch(remote ?? "", "Select a remote branch to delete", false)
          : await this.selectLocalPushBranch();
        if (branch === undefined) return;
        refs = [branch];
        if (flags.delete) {
          await prompt.confirm({
            message: `Delete "${branch}" from remote "${remote}"?`,
            initialValue: false,
          });
        }
      }
      if (pickMode && flags.forceWithLease) {
        await prompt.confirm({ message: "Push with --force-with-lease?", initialValue: false });
      }
    }

    if (flags.delete && (!remote || !refs.length)) {
      console.error("Specify a remote and branch to delete. Usage: vh git push --delete <remote> <branch>");
      process.exitCode = 1;
      return;
    }
    if (remote === undefined && !refs.length &&
        !flags.setUpstream && !flags.tags && !flags.delete && !options.forceWithLease && !pickMode) {
      await this.pushCurrentBranch(options);
      return;
    }

    const result = await gitCommandService.gitPushWithOptions(remote, refs, flags, options.json);
    await this.printGitDisplayResult(result, options);
  }

  private async pushCurrentBranch(options: { force?: boolean; forceUnsafe?: boolean; json?: boolean }): Promise<void> {
    const force = options.force ? "safe" : options.forceUnsafe ? "unSafe" : undefined;
    const result = await gitCommandService.gitPush(force);
    await this.printGitDisplayResult(result, options);
  }

  private async selectLocalPushBranch(): Promise<string | undefined> {
    const branches = await gitCommandService.listBranchChoices();
    if (!Array.isArray(branches)) {
      await this.printGitDisplayResult(branches, {});
      return;
    }
    if (!branches.length) {
      await output.info("No local branches to push.");
      return;
    }
    return prompt.autocomplete({
      message: "Select a local branch to push",
      placeholder: "Search local branches",
      initialValue: branches.find(({ current }) => current)?.name,
      options: branches.map(({ name, current }) => ({ value: name, label: name, hint: current ? "Current" : undefined })),
    });
  }

  /** Pulls with an explicit strategy or opens the remote and branch pickers. */
  async gitPull(
    remote: string | undefined,
    branch: string | undefined,
    options: GitPullOptions & { json?: boolean },
  ): Promise<void> {
    let flags: GitPullOptions = options;
    if (remote === undefined && !options.rebase && !options.ffOnly &&
        !options.json && process.stdin.isTTY && process.stdout.isTTY) {
      const mode = await prompt.select<"default" | "rebase" | "ffOnly">({
        message: "Choose a Git pull strategy",
        options: [
          { value: "default", label: "Use Git's configured strategy" },
          { value: "rebase", label: "--rebase", hint: "Replay local commits on the fetched branch" },
          { value: "ffOnly", label: "--ff-only", hint: "Refuse if the branches have diverged" },
        ],
        initialValue: "default",
      });
      if (mode !== "default") flags = { [mode]: true };
      const selected = await this.selectRemoteName("Select a remote to pull from", true);
      if (selected === undefined) return;
      if (selected) {
        remote = selected;
        const selectedBranch = await this.selectRemoteBranch(remote, "Select a branch to pull", true);
        if (selectedBranch === undefined) return;
        branch = selectedBranch || undefined;
      }
    } else if (remote !== undefined && branch === undefined) {
      const remotes = await gitCommandService.listRemoteNames();
      if (!Array.isArray(remotes)) {
        await this.printGitDisplayResult(remotes, options);
        return;
      }
      // Keep the original single-argument form for a branch on the first configured remote.
      if (!remotes.includes(remote) && !remote.includes(":") && !remote.startsWith("/") && !remote.startsWith(".")) {
        if (!options.rebase && !options.ffOnly) {
          await this.pullCurrentBranch(remote, options);
          return;
        }
        if (remotes.length) [remote, branch] = [remotes[0], remote];
      }
    }

    if (remote === undefined && !flags.rebase && !flags.ffOnly) {
      await this.pullCurrentBranch(undefined, options);
      return;
    }
    const result = await gitCommandService.gitPullWithOptions(remote, branch, flags, options.json);
    await this.printGitDisplayResult(result, options);
  }

  private async pullCurrentBranch(branch: string | undefined, options: { json?: boolean }): Promise<void> {
    const result = await gitCommandService.gitPull(branch ?? "");
    await this.printGitDisplayResult(result, options);
  }

  private async selectRemoteBranch(remote: string, message: string, allowDefault: boolean): Promise<string | undefined> {
    const branches = await gitCommandService.listBranchChoices(true);
    if (!Array.isArray(branches)) {
      await this.printGitDisplayResult(branches, {});
      return;
    }
    const prefix = `refs/remotes/${remote}/`;
    const manual = ":manual";
    const branch = await prompt.autocomplete({
      message,
      placeholder: "Search remote branches",
      options: [
        ...(allowDefault ? [{ value: "", label: "Use Git's default branch" }] : []),
        ...branches.filter(({ ref }) => ref.startsWith(prefix)).map(({ ref }) => {
          const name = ref.slice(prefix.length);
          return { value: name, label: name };
        }),
        { value: manual, label: "Enter a branch name manually" },
      ],
    });
    return branch === manual ? this.promptRequiredValue("Remote branch name", "main") : branch;
  }

  async gitCheckout(branch: string, options: CommandOptions) {
    const result = await gitCommandService.gitCheckout(
      branch,
      options.newBranch,
    );
    await output.autoPrint(result, options);
  }

  /** Lists branches or deletes a local branch selected in the terminal. */
  async gitBranch(
    branch: string | undefined,
    options: { all?: boolean; verbose: number; delete?: boolean; forceDelete?: boolean; json?: boolean },
  ): Promise<void> {
    let { all, verbose, forceDelete } = options;
    let remove = options.delete || forceDelete;
    if ((options.delete && forceDelete) || (remove && (all || verbose)) || (branch !== undefined && !remove)) {
      console.error("Use listing flags or a single deletion flag with a branch name.");
      process.exitCode = 1;
      return;
    }

    const interactive = !options.json && process.stdin.isTTY && process.stdout.isTTY;
    if (!remove && !all && !verbose) {
      const mode = interactive ? await prompt.select<"all" | "verbose" | "delete" | "forceDelete">({
        message: "Choose a branch operation",
        options: [
          { value: "all", label: "-a", hint: "List local and remote-tracking branches" },
          { value: "verbose", label: "-vv", hint: "Show upstream tracking" },
          { value: "delete", label: "-d", hint: "Delete a merged local branch" },
          { value: "forceDelete", label: "-D", hint: "Delete even if unmerged" },
        ],
        initialValue: "all",
      }) : "all";
      all = mode === "all";
      verbose = mode === "verbose" ? 2 : 0;
      forceDelete = mode === "forceDelete";
      remove = mode === "delete" || forceDelete;
    }

    if (remove) {
      await this.deleteGitBranch(branch, Boolean(forceDelete), Boolean(interactive), options);
      return;
    }

    const args: string[] = [];
    if (all) args.push("--all");
    if (verbose) args.push(verbose > 1 ? "-vv" : "-v");
    await this.printGitDisplayResult(await gitCommandService.gitBranch(args, options.json), options);
  }

  private async deleteGitBranch(
    branch: string | undefined,
    force: boolean,
    interactive: boolean,
    options: { json?: boolean },
  ): Promise<void> {
    if (branch === undefined && interactive) {
      const branches = await gitCommandService.listBranchChoices();
      if (!Array.isArray(branches)) {
        await this.printGitDisplayResult(branches, options);
        return;
      }
      const choices = branches.filter(({ current }) => !current);
      if (!choices.length) {
        await output.info("No other local branches to delete.");
        return;
      }
      branch = await prompt.autocomplete({
        message: "Select a local branch to delete",
        placeholder: "Search branches",
        options: choices.map(({ name }) => ({ value: name, label: name })),
      });
      await prompt.confirm({
        message: `${force ? "Force-delete" : "Delete"} branch "${branch}"?`,
        initialValue: false,
      });
    }

    if (branch === undefined) {
      console.error("Specify a local branch to delete.");
      process.exitCode = 1;
      return;
    }
    const result = await gitCommandService.gitBranch([force ? "-D" : "-d", "--", branch], options.json);
    await this.printGitDisplayResult(result, options);
  }

  /** Switches directly or lets the user search local and remote-tracking branches. */
  async gitSwitch(
    branch: string | undefined,
    options: { create?: string; json?: boolean },
  ): Promise<void> {
    let create = options.create;
    let track = false;
    if (branch === undefined && create === undefined &&
        !options.json && process.stdin.isTTY && process.stdout.isTTY) {
      const branches = await gitCommandService.listBranchChoices(true);
      if (!Array.isArray(branches)) {
        await this.printGitDisplayResult(branches, options);
        return;
      }

      const selection = await prompt.autocomplete<string>({
        message: "Select a branch to switch to",
        placeholder: "Search branches",
        options: [
          { value: "", label: "Create a new branch (-c)" },
          ...branches.map(({ ref, name, current, remote }) => ({
            value: ref,
            label: name,
            hint: remote ? "Remote-tracking" : current ? "Current" : "Local",
          })),
        ],
      });
      const selectedBranch = branches.find(({ ref }) => ref === selection);
      if (selectedBranch?.remote) {
        const trackingBranches = branches.filter(({ remote, upstream }) => !remote && upstream === selectedBranch.ref);
        const local = trackingBranches.find(({ current }) => current) ?? trackingBranches[0];
        branch = local?.name ?? selectedBranch.ref;
        track = local === undefined;
      } else if (selectedBranch) {
        branch = selectedBranch.name;
      } else {
        create = (await prompt.input({
          message: "New branch name",
          placeholder: "feature/login",
          validate: (value) => value?.trim() ? undefined : "Enter a branch name.",
        })).trim();
      }
    }
    if (branch === undefined && create === undefined) {
      console.error("Specify a branch to switch to or use -c <branch>.");
      process.exitCode = 1;
      return;
    }

    await this.printGitDisplayResult(await gitCommandService.gitSwitch(branch, create, track), options);
  }

  /** Integrates an explicit revision or prompts for a merge mode and branch. */
  async gitMerge(
    branch: string | undefined,
    options: GitMergeOptions,
  ): Promise<void> {
    let replaceHistory = options.replaceHistory ?? false;
    const noFastForward = options.ff === false;
    let allowUnrelatedHistories = options.allowUnrelatedHistories ?? false;
    if ((options.yes && !replaceHistory) ||
        (replaceHistory && (options.abort || options.squash || noFastForward || allowUnrelatedHistories))) {
      console.error("Use --replace-history separately from merge flags. --yes confirms only branch replacement.");
      process.exitCode = 1;
      return;
    }
    if ((options.abort && (branch !== undefined || options.squash || noFastForward || allowUnrelatedHistories)) ||
        (options.squash && noFastForward)) {
      console.error("Use --abort on its own, or choose one of --no-ff and --squash.");
      process.exitCode = 1;
      return;
    }

    let mode: GitMergeMode = options.abort ? "abort" : options.squash ? "squash" : noFastForward ? "no-ff" : "merge";
    const interactive = !options.json && process.stdin.isTTY && process.stdout.isTTY;
    if (branch === undefined && interactive && mode !== "abort") {
      if (mode === "merge" && !allowUnrelatedHistories && !replaceHistory) {
        const selection = await prompt.select<GitMergeMode | "unrelated" | "replace-history">({
          message: "Choose a merge operation",
          options: [
            { value: "merge", label: "Merge a branch", hint: "Fast-forward when possible" },
            { value: "no-ff", label: "--no-ff", hint: "Create a merge commit" },
            { value: "squash", label: "--squash", hint: "Stage combined changes without committing" },
            { value: "abort", label: "--abort", hint: "Abort the current merge" },
            { value: "unrelated", label: "--allow-unrelated-histories", hint: "Combine histories with no common ancestor" },
            { value: "replace-history", label: "Replace current branch with source", hint: "Save a backup of the current history" },
          ],
          initialValue: "merge",
        });
        if (selection === "unrelated") allowUnrelatedHistories = true;
        else if (selection === "replace-history") replaceHistory = true;
        else mode = selection;
      }
      if (mode === "abort") {
        await prompt.confirm({ message: "Abort the current merge?", initialValue: false });
      } else {
        branch = await this.selectIntegrationBranch(
          replaceHistory ? "Select the source branch" : "Select a branch to merge",
          options,
        );
        if (branch === undefined) return;
      }
    }

    if (mode !== "abort" && !branch) {
      console.error("Specify a branch or revision to merge. Usage: vh git merge [options] <branch>");
      process.exitCode = 1;
      return;
    }
    if (replaceHistory && branch) {
      await this.confirmBranchReplacement(branch, Boolean(interactive), options);
      return;
    }

    const result = await gitCommandService.gitMerge(mode, branch, {
      allowUnrelatedHistories,
      capture: options.json,
    });
    await this.printGitDisplayResult(result, options);
  }

  private async confirmBranchReplacement(
    source: string,
    interactive: boolean,
    options: GitMergeOptions,
  ): Promise<void> {
    if (!interactive && !options.yes) {
      console.error("Branch replacement requires confirmation. Use --yes when running without a prompt.");
      process.exitCode = 1;
      return;
    }
    const plan = await prepareBranchReplacement(source);
    if ("success" in plan) {
      await this.printGitDisplayResult(plan, options);
      return;
    }
    if (!options.yes && plan.previousCommit !== plan.sourceCommit) {
      await prompt.confirm({
        message: `Replace "${plan.target}" with "${source}" (${plan.sourceCommit.slice(0, 12)}) and back up the old tip?`,
        initialValue: false,
      });
    }
    await this.printGitDisplayResult(await replaceBranchHistory(plan), options);
  }

  private async selectIntegrationBranch(message: string, options: { json?: boolean }): Promise<string | undefined> {
    const branches = await gitCommandService.listBranchChoices(true);
    if (!Array.isArray(branches)) {
      await this.printGitDisplayResult(branches, options);
      return;
    }

    const choices = branches.filter(({ current }) => !current);
    if (!choices.length) {
      await output.info("No other local or remote-tracking branches found.");
      return;
    }

    return prompt.autocomplete({
      message,
      placeholder: "Search branches",
      options: choices.map(({ ref, name, remote }) => ({
        value: ref,
        label: name,
        hint: remote ? "Remote-tracking" : "Local",
      })),
    });
  }

  /** Selects a rebase operation and hands control to Git for editing or conflicts. */
  async gitRebase(
    upstream: string | undefined,
    options: { interactive?: boolean; continue?: boolean; abort?: boolean; json?: boolean },
  ): Promise<void> {
    if ((options.continue || options.abort) &&
        (upstream !== undefined || options.interactive || (options.continue && options.abort))) {
      console.error("Use --continue or --abort separately from an upstream and other rebase flags.");
      process.exitCode = 1;
      return;
    }
    if (options.json && (options.interactive || options.continue)) {
      console.error("Run --interactive and --continue without --json so Git can open its editor.");
      process.exitCode = 1;
      return;
    }

    let mode: GitRebaseMode = options.abort ? "abort" : options.continue ? "continue" : options.interactive ? "interactive" : "rebase";
    const terminal = !options.json && process.stdin.isTTY && process.stdout.isTTY;
    if (upstream === undefined && terminal && (mode === "rebase" || mode === "interactive")) {
      if (mode === "rebase") {
        mode = await prompt.select<GitRebaseMode>({
          message: "Choose a rebase operation",
          options: [
            { value: "rebase", label: "Rebase onto a branch" },
            { value: "interactive", label: "-i, --interactive", hint: "Edit the commit todo list" },
            { value: "continue", label: "--continue", hint: "Resume a paused rebase" },
            { value: "abort", label: "--abort", hint: "Abort the current rebase" },
          ],
          initialValue: "rebase",
        });
      }
      if (mode === "abort") {
        await prompt.confirm({ message: "Abort the current rebase?", initialValue: false });
      } else if (mode !== "continue") {
        upstream = mode === "interactive"
          ? await this.selectRevision("Select the base commit (replay the commits after it)")
          : await this.selectIntegrationBranch("Select a branch to rebase onto", options);
        if (upstream === undefined) return;
      }
    }

    if ((mode === "rebase" || mode === "interactive") && !upstream) {
      console.error("Specify a branch or base revision. Usage: vh git rebase [options] <upstream>");
      process.exitCode = 1;
      return;
    }
    await this.printGitDisplayResult(await gitCommandService.gitRebase(mode, upstream, options.json), options);
  }

  /** Selects a whole commit, file, patch, or cherry-pick recovery action. */
  async gitCherryPick(
    revision: string | undefined,
    options: { continue?: boolean; abort?: boolean; json?: boolean; file?: string; patch?: boolean },
  ): Promise<void> {
    const copying = options.file !== undefined || options.patch;
    if ((options.continue || options.abort) &&
        (revision !== undefined || copying || (options.continue && options.abort))) {
      console.error("Use --continue or --abort separately from a commit and each other.");
      process.exitCode = 1;
      return;
    }
    if (options.json && (options.continue || options.patch)) {
      console.error("Run --continue and --patch without --json so Git can prompt or open its editor.");
      process.exitCode = 1;
      return;
    }

    let mode: GitCommitReplayMode | "file" | "patch" = options.abort ? "abort" : options.continue ? "continue"
      : options.patch ? "patch" : options.file !== undefined ? "file" : "pick";
    const interactive = Boolean(!options.json && process.stdin.isTTY && process.stdout.isTTY);
    if (!copying && mode === "pick" && revision === undefined && interactive) {
      mode = await prompt.select<GitCommitReplayMode | "file" | "patch">({
        message: "Choose a cherry-pick operation",
        options: [
          { value: "pick", label: "Cherry-pick a commit" },
          { value: "file", label: "Copy a file from a commit" },
          { value: "patch", label: "Pick parts of a file", hint: "Select, split, or manually edit hunks" },
          { value: "continue", label: "--continue", hint: "Resume a paused cherry-pick" },
          { value: "abort", label: "--abort", hint: "Abort the current cherry-pick" },
        ],
        initialValue: "pick",
      });
      if (mode === "abort") {
        await prompt.confirm({ message: "Abort the current cherry-pick?", initialValue: false });
      }
    }

    if (mode === "abort" || mode === "continue") {
      await this.printGitDisplayResult(await gitCommandService.gitCherryPick(mode, undefined, options.json), options);
      return;
    }

    if (!revision) {
      if (!interactive) {
        console.error("Specify a commit. Usage: vh git cherry-pick <commit>");
        process.exitCode = 1;
        return;
      }
      revision = await this.selectSourceRevision();
      if (revision === undefined) return;
    }

    if (mode === "file" || mode === "patch") {
      await this.copyFromRevision(revision, mode === "patch", interactive, options);
      return;
    }
    await this.printGitDisplayResult(await gitCommandService.gitCherryPick(mode, revision, options.json), options);
  }

  private async selectSourceRevision(): Promise<string | undefined> {
    const branches = await gitCommandService.listBranchChoices(true);
    if (!Array.isArray(branches)) {
      await this.printGitDisplayResult(branches, {});
      return;
    }

    const current = branches.find((branch) => branch.current);
    const ref = await prompt.autocomplete({
      message: "Select the source branch",
      placeholder: "Search local and remote-tracking branches",
      options: [
        { value: "HEAD", label: current?.name ?? "HEAD", hint: "Current checkout" },
        ...branches.filter(({ current: checkedOut }) => !checkedOut).map(({ ref, name, remote }) => ({
          value: ref,
          label: name,
          hint: remote ? "Remote-tracking" : "Local",
        })),
      ],
    });
    const name = ref === "HEAD" ? (current?.name ?? "HEAD") : (branches.find((branch) => branch.ref === ref)?.name ?? ref);
    return this.selectRevision(`Select a source commit from ${name}`, ref);
  }

  private async copyFromRevision(
    revision: string,
    patch: boolean,
    interactive: boolean,
    options: { file?: string; json?: boolean },
  ): Promise<void> {
    let path = options.file;
    if (path === undefined) {
      if (!interactive) {
        console.error("Specify a repository-relative path with --file.");
        process.exitCode = 1;
        return;
      }
      path = await this.selectGitFile(revision);
      if (path === undefined) return;
    }

    const file = await resolvePickedFile(revision, path);
    if ("success" in file) {
      await this.printGitDisplayResult(file, options);
      return;
    }
    await this.printGitDisplayResult(await gitCommandService.gitCherryPickFile(file, patch), options);
  }

  /** Lists remotes or prompts for the details of a local remote change. */
  async gitRemote(
    operation: GitRemoteOperation | undefined,
    name: string | undefined,
    value: string | undefined,
    options: { verbose?: boolean; json?: boolean },
  ): Promise<void> {
    const interactive = !options.json && process.stdin.isTTY && process.stdout.isTTY;
    if (operation === undefined && interactive && !options.verbose) {
      const selection = await prompt.select<GitRemoteOperation | "list">({
        message: "Choose a remote operation",
        options: [
          { value: "list", label: "-v, --verbose", hint: "List fetch and push URLs" },
          { value: "add", label: "Add a remote" },
          { value: "rename", label: "Rename a remote" },
          { value: "remove", label: "Remove a remote" },
          { value: "set-url", label: "Change a remote URL" },
        ],
        initialValue: "list",
      });
      if (selection === "list") options = { ...options, verbose: true };
      else operation = selection;
    }

    if (operation === undefined) {
      const result = await gitCommandService.gitRemoteList(options.verbose ?? false, options.json);
      await this.printGitDisplayResult(result, options);
      return;
    }

    if (interactive && name === undefined) {
      name = operation === "add" ? await this.promptRequiredValue("Remote name", "origin")
        : await this.selectRemoteName();
      if (name === undefined) return;
      if (operation === "remove") {
        await prompt.confirm({ message: `Remove remote "${name}" and its local tracking refs?`, initialValue: false });
      }
    }
    if (interactive && name && value === undefined && operation !== "remove") {
      value = operation === "rename" ? await this.promptRequiredValue("New remote name", "upstream")
        : await this.promptRequiredValue("Remote URL", "https://example.com/project.git");
    }

    if (!name || (operation === "remove" ? value !== undefined : !value)) {
      const operand = operation === "rename" ? " <new-name>" : operation === "remove" ? "" : " <url>";
      console.error(`Usage: vh git remote ${operation} <name>${operand}`);
      process.exitCode = 1;
      return;
    }

    const result = await gitCommandService.gitRemoteChange(operation, name, value);
    await this.printGitDisplayResult(result, options);
  }

  private async selectRemoteName(message = "Select a remote", allowDefault = false): Promise<string | undefined> {
    const names = await gitCommandService.listRemoteNames();
    if (!Array.isArray(names)) {
      await this.printGitDisplayResult(names, {});
      return;
    }
    if (!names.length) {
      if (allowDefault) return "";
      await output.info("No remotes configured. Use vh git remote add <name> <url>.");
      return;
    }
    return prompt.autocomplete({
      message,
      placeholder: "Search remote names",
      options: [
        ...(allowDefault ? [{ value: "", label: "Use Git's default remote" }] : []),
        ...names.map((name) => ({ value: name, label: name })),
      ],
    });
  }

  private async promptRequiredValue(message: string, placeholder: string): Promise<string> {
    return (await prompt.input({
      message,
      placeholder,
      validate: (value) => value?.trim() ? undefined : "Enter a value.",
    })).trim();
  }

  /** Fetches directly or prompts for flags and a configured remote. */
  async gitFetch(
    remote: string | undefined,
    options: GitFetchOptions & { json?: boolean },
  ): Promise<void> {
    let flags: GitFetchOptions = options;
    if (remote === undefined && !options.all && !options.prune && !options.tags &&
        !options.json && process.stdin.isTTY && process.stdout.isTTY) {
      const selection = await prompt.multiselect<keyof GitFetchOptions>({
        message: "Select Git fetch options",
        options: [
          { value: "all", label: "--all", hint: "Fetch from all remotes" },
          { value: "prune", label: "-p, --prune", hint: "Remove stale remote-tracking refs" },
          { value: "tags", label: "-t, --tags", hint: "Fetch all tags" },
        ],
        required: false,
      });
      flags = Object.fromEntries(selection.map((flag) => [flag, true]));

      if (!flags.all) {
        const names = await gitCommandService.listRemoteNames();
        if (!Array.isArray(names)) {
          await this.printGitDisplayResult(names, options);
          return;
        }
        if (names.length) {
          const selected = await prompt.autocomplete({
            message: "Select a remote to fetch",
            placeholder: "Search remote names",
            options: [
              { value: "", label: "Use Git's default remote" },
              ...names.map((name) => ({ value: name, label: name })),
            ],
          });
          remote = selected || undefined;
        }
      }
    }

    if (flags.all && remote !== undefined) {
      console.error("Use --all without a remote argument.");
      process.exitCode = 1;
      return;
    }

    await this.printGitDisplayResult(await gitCommandService.gitFetch(remote, flags, options.json), options);
  }

  /** Restores explicit paths or lets the user choose from files with changes. */
  async gitRestore(
    paths: string[],
    options: { staged?: boolean; json?: boolean },
  ): Promise<void> {
    let staged = options.staged ?? false;
    const picked = Boolean(!paths.length && !options.json && process.stdin.isTTY && process.stdout.isTTY);
    if (picked) {
      if (!staged) {
        const mode = await prompt.select<"worktree" | "staged">({
          message: "Choose a Git restore operation",
          options: [
            { value: "worktree", label: "Discard working-tree edits", hint: "Restore from the index" },
            { value: "staged", label: "--staged", hint: "Unstage changes and keep edits" },
          ],
          initialValue: "worktree",
        });
        staged = mode === "staged";
      }

      const choices = await gitCommandService.listRestorePaths(staged);
      if (!Array.isArray(choices)) {
        await this.printGitDisplayResult(choices, options);
        return;
      }
      if (!choices.length) {
        await output.info(staged ? "No staged changes to unstage." : "No working-tree edits to discard.");
        return;
      }
      const path = await this.selectFilePath(choices);
      if (!staged) {
        await prompt.confirm({ message: `Discard working-tree edits to ${JSON.stringify(path)}?`, initialValue: false });
      }
      paths = [path];
    }

    if (!paths.length) {
      console.error("Specify a file. Usage: vh git restore [--staged] <file>");
      process.exitCode = 1;
      return;
    }

    await this.printGitDisplayResult(await gitCommandService.gitRestore(paths, staged, picked), options);
  }

  /** Reverts one commit or lets the user recover from a paused revert. */
  async gitRevert(
    revision: string | undefined,
    options: { continue?: boolean; abort?: boolean; json?: boolean },
  ): Promise<void> {
    if ((options.continue || options.abort) &&
        (revision !== undefined || (options.continue && options.abort))) {
      console.error("Use --continue or --abort separately from a commit and each other.");
      process.exitCode = 1;
      return;
    }
    if (options.continue && options.json) {
      console.error("Run --continue without --json so Git can open its editor.");
      process.exitCode = 1;
      return;
    }

    let mode: GitCommitReplayMode = options.abort ? "abort" : options.continue ? "continue" : "pick";
    if (revision === undefined && mode === "pick" &&
        !options.json && process.stdin.isTTY && process.stdout.isTTY) {
      mode = await prompt.select<GitCommitReplayMode>({
        message: "Choose a Git revert operation",
        options: [
          { value: "pick", label: "Revert a commit", hint: "Create a new inverse commit" },
          { value: "continue", label: "--continue", hint: "Resume a paused revert" },
          { value: "abort", label: "--abort", hint: "Abort the current revert" },
        ],
        initialValue: "pick",
      });
      if (mode === "pick") {
        revision = await this.selectSourceRevision();
        if (revision === undefined) return;
      } else if (mode === "abort") {
        await prompt.confirm({ message: "Abort the current revert?", initialValue: false });
      }
    }

    if (mode === "pick" && !revision) {
      console.error("Specify a commit. Usage: vh git revert <commit>");
      process.exitCode = 1;
      return;
    }

    await this.printGitDisplayResult(await gitCommandService.gitRevert(mode, revision, options.json), options);
  }

  /** Resets to an explicit or selected commit, confirming hard resets. */
  async gitReset(
    revision: string | undefined,
    options: { soft?: boolean; mixed?: boolean; hard?: boolean; yes?: boolean; json?: boolean },
  ): Promise<void> {
    const modes = (["soft", "mixed", "hard"] as const).filter((mode) => options[mode]);
    if (modes.length > 1 || (options.yes && !options.hard)) {
      console.error("Choose one reset mode. Use --yes only with --hard.");
      process.exitCode = 1;
      return;
    }

    const interactive = !options.json && process.stdin.isTTY && process.stdout.isTTY;
    let mode: GitResetMode = modes[0] ?? "mixed";
    if (revision === undefined && interactive) {
      if (!modes.length) {
        mode = await prompt.select<GitResetMode>({
          message: "Choose a Git reset mode",
          options: [
            { value: "soft", label: "--soft", hint: "Keep staged changes and working files" },
            { value: "mixed", label: "--mixed", hint: "Unstage changes and keep working files" },
            { value: "hard", label: "--hard", hint: "Discard staged and working-tree changes" },
          ],
          initialValue: "mixed",
        });
      }
      revision = await this.selectSourceRevision();
      if (revision === undefined) return;
    }

    if (mode === "hard" && !interactive && !options.yes) {
      console.error("Hard reset requires explicit confirmation. Use --yes when running without a prompt.");
      process.exitCode = 1;
      return;
    }

    const resolved = await gitCommandService.resolveCommit(revision ?? "HEAD");
    if (!resolved.success) {
      await this.printGitDisplayResult(resolved, options);
      return;
    }
    if (mode === "hard" && !options.yes) {
      await prompt.confirm({
        message: `Hard reset to ${resolved.stdout.slice(0, 12)} and discard staged and working-tree changes?`,
        initialValue: false,
      });
    }

    await this.printGitDisplayResult(await gitCommandService.gitReset(mode, resolved.stdout, options.json), options);
  }

  /** Runs a direct stash operation or prompts for the action and stash entry. */
  async gitStash(
    operation: GitStashOperation | undefined,
    name: string | undefined,
    stash: string | undefined,
    options: { message?: string; yes?: boolean; json?: boolean },
  ): Promise<void> {
    const interactive = !options.json && process.stdin.isTTY && process.stdout.isTTY;
    const picked = operation === undefined && interactive && options.message === undefined && !options.yes;
    if (picked) {
      operation = await prompt.select<GitStashOperation>({
        message: "Choose a Git stash operation",
        options: [
          { value: "push", label: "Push", hint: "Save tracked changes" },
          { value: "list", label: "List", hint: "Show saved stashes" },
          { value: "apply", label: "Apply", hint: "Restore changes and keep the stash" },
          { value: "pop", label: "Pop", hint: "Restore changes and remove the stash on success" },
          { value: "drop", label: "Drop", hint: "Remove a saved stash" },
          { value: "branch", label: "Branch", hint: "Create a branch and apply a stash" },
        ],
        initialValue: "push",
      });
    }

    operation ??= options.message === undefined ? undefined : "push";
    if (!operation || (options.message !== undefined && operation !== "push") ||
        (options.yes && operation !== "drop") || (stash !== undefined && operation !== "branch") ||
        (name !== undefined && (operation === "push" || operation === "list"))) {
      console.error("Specify a stash operation and its arguments. Use -m with push and --yes with drop.");
      process.exitCode = 1;
      return;
    }

    if (operation === "drop" && !interactive && !options.yes) {
      console.error("Dropping a stash requires confirmation. Use --yes when running without a prompt.");
      process.exitCode = 1;
      return;
    }

    return this.runStashOperation(operation, name, stash, picked, Boolean(interactive), options);
  }

  private async runStashOperation(
    operation: GitStashOperation,
    name: string | undefined,
    stash: string | undefined,
    picked: boolean,
    interactive: boolean,
    options: { message?: string; yes?: boolean; json?: boolean },
  ): Promise<void> {
    if (operation === "branch" && !name) {
      if (!interactive) {
        console.error("Specify a new branch name. Usage: vh git stash branch <name> [stash]");
        process.exitCode = 1;
        return;
      }
      name = await this.promptRequiredValue("New branch name", "work-in-progress");
    }

    let message = options.message;
    let selected: GitStashEntry | undefined;
    if (picked && operation === "push") {
      const text = await prompt.input({ message: "Stash message (optional)" });
      message = text.trim() ? text : undefined;
    } else if ((picked && operation !== "list") || (operation === "drop" && name === undefined && interactive && !options.yes)) {
      selected = await this.selectStashEntry();
      if (selected === undefined) return;
      if (operation === "branch") stash = selected.ref;
      else name = selected.ref;
    }

    if (operation === "drop" && !options.yes) {
      const ref = name ?? "stash@{0}";
      if (!selected) {
        const selector = /^\d+$/.test(ref) ? `stash@{${ref}}` : ref;
        const resolved = await gitCommandService.resolveCommit(selector);
        if (!resolved.success) {
          await this.printGitDisplayResult(resolved, options);
          return;
        }
        selected = { ref: selector, hash: resolved.stdout, subject: "" };
      }
      await prompt.confirm({ message: `Drop ${ref}?`, initialValue: false });
    }

    const operands = [name, stash].filter((operand): operand is string => operand !== undefined);
    const result = await gitCommandService.gitStash(operation, operands, { message, selected, json: options.json });
    await this.printGitDisplayResult(result, options);
  }

  private async selectStashEntry(): Promise<GitStashEntry | undefined> {
    const entries = await gitCommandService.listStashChoices();
    if (!Array.isArray(entries)) {
      await this.printGitDisplayResult(entries, {});
      return;
    }
    if (!entries.length) {
      await output.info("No saved stashes.");
      return;
    }
    return prompt.autocomplete({
      message: "Select a stash",
      placeholder: "Search saved stashes",
      options: entries.map((entry) => ({
        value: entry,
        label: `${entry.ref}  ${JSON.stringify(entry.subject).slice(1, -1)}`,
      })),
    });
  }

  /** Lists tags, creates a tag, or pushes tags via the interactive menu. */
  async gitTag(
    name: string | undefined,
    ref: string | undefined,
    options: { annotate?: boolean; list?: boolean; message?: string; json?: boolean },
  ): Promise<void> {
    const interactive = !options.json && process.stdin.isTTY && process.stdout.isTTY;
    let { annotate, list, message } = options;
    if (name === undefined && !list && !annotate && message === undefined && interactive) {
      const mode = await prompt.select<"create" | "list" | "push">({
        message: "Choose a Git tag operation",
        options: [
          { value: "create", label: "Create an annotated tag" },
          { value: "list", label: "List tags" },
          { value: "push", label: "Push all tags to a remote" },
        ],
        initialValue: "create",
      });
      if (mode === "push") {
        const remote = await this.selectRemoteName("Select a remote to push tags to");
        if (remote !== undefined) {
          await this.printGitDisplayResult(await gitCommandService.gitPushWithOptions(remote, [], { tags: true }), options);
        }
        return;
      }
      list = mode === "list";
      annotate = mode === "create";
    }

    if (list || (name === undefined && !annotate && message === undefined)) {
      if (annotate || message !== undefined || ref !== undefined) {
        console.error("Use --list separately from tag creation options.");
        process.exitCode = 1;
        return;
      }
      await this.printGitDisplayResult(await gitCommandService.gitTagList(name, options.json), options);
      return;
    }

    if (name === undefined && interactive) name = await this.promptRequiredValue("Tag name", "v1.0.0");
    if (annotate && message === undefined && interactive) {
      message = await this.promptRequiredValue("Tag message", "Release v1.0.0");
    }
    if (!name || (annotate && message === undefined)) {
      console.error("Specify a tag name and a message for an annotated tag. Usage: vh git tag -a <name> -m <message>");
      process.exitCode = 1;
      return;
    }

    await this.printGitDisplayResult(await gitCommandService.gitTagCreate(name, ref, { annotate, message }), options);
  }

  // combined controllers

  async gitCommitWithAdd(message: string, options: CommandOptions) {
    let result = await gitCommandService.gitAdd(true);
    await output.autoPrint(result, options);
    // if add fail return early
    if (!result.success) return;

    result = await gitCommandService.gitCommit(message || "auto commit");
    await output.autoPrint(result, options);
  }

  async gitPushWithCommitAndAdd(message: string, options: CommandOptions) {
    let result = await gitCommandService.gitAdd(true);
    await output.autoPrint(result, options);
    // if add fail return early
    if (!result.success) return;

    if (!message) {
      message = "auto commit";
    }
    result = await gitCommandService.gitCommit(message, true);
    await output.autoPrint(result, options);
    //if commit fail return early
    if (!result.success) return;

    return this.pushCurrentBranch(options);
  }

  async gitPullWithCommitAndAdd(
    message: string,
    inputBranch: string,
    options: CommandOptions,
  ) {
    let result = await gitCommandService.gitAdd(true);
    await output.autoPrint(result, options);
    // if add fail return early
    if (!result.success) return;

    if (!message) {
      message = "auto commit";
    }
    result = await gitCommandService.gitCommit(message, false);
    await output.autoPrint(result, options);
    //if commit fail return early
    if (!result.success) return;

    return this.pullCurrentBranch(inputBranch, options);
  }

  async gitPushWithPullAndCommit(
    message: string,
    inputBranch: string,
    options: CommandOptions,
  ) {
    await output.info(chalk.blueBright("4 Steps Process"));
    console.log();

    await output.info(chalk.blueBright("1/4 Step (stagging files...)"));
    let result = await gitCommandService.gitAdd(true);
    await output.autoPrint(result, options);
    // if add fail return early
    if (!result.success) return;

    if (!message) {
      message = "auto commit";
    }
    await output.info(chalk.blueBright("2/4 Step (commiting staged files)"));
    result = await gitCommandService.gitCommit(message, true);
    await output.autoPrint(result, options);
    //if commit fail return early
    if (!result.success) return;
    await output.info(
      chalk.blueBright("3/4 Step (pulling from remote branch)"),
    );
    result = await gitCommandService.gitPull(inputBranch);
    await output.autoPrint(result, options);
    //if pull fail return early
    if (!result.success) return;
    await output.info(chalk.blueBright("4/4 Step (pushing to remote branch)"));
    return this.pushCurrentBranch(options);
  }

  async gitCheckoutWithCommitAndAdd(
    message: string,
    branch: string,
    options: CommandOptions,
  ) {
    let result = await gitCommandService.gitAdd(true);
    await output.autoPrint(result, options);
    // if add fail return early
    if (!result.success) return;

    if (!message) {
      message = "auto commit";
    }
    result = await gitCommandService.gitCommit(message);
    await output.autoPrint(result, options);
    //if commit fail return early
    if (!result.success) return;

    return this.gitCheckout(branch, options);
  }
}

export const gitCommandController = new GitCommandController();
