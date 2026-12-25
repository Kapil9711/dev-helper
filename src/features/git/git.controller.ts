import chalk from "chalk";
import { output } from "../../shared/helpers/output/index.ts";
import { prompt } from "../../shared/helpers/prompt/prompt.ts";
import { gitCommandService, type GitStatusFlag } from "./git.service.ts";

export type CommandOptions = {
  json?: boolean;
  force?: boolean;
  forceUnsafe: boolean;
  newBranch: boolean;
};

/** Routes Git CLI actions to the service and formats their results. */
class GitCommandController {
  constructor() {
    this.gitInit = this.gitInit.bind(this);
    this.gitStatus = this.gitStatus.bind(this);
    this.gitAdd = this.gitAdd.bind(this);
    this.gitCommit = this.gitCommit.bind(this);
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

  async gitAdd(options: CommandOptions) {
    const result = await gitCommandService.gitAdd();
    await output.autoPrint(result, options);
  }

  async gitCommit(
    message: string,
    options: CommandOptions,
    isFetch: boolean = false,
  ) {
    // validate message before commiting
    if (!message) {
      message = "auto commit";
    }
    const result = await gitCommandService.gitCommit(message, isFetch);
    await output.autoPrint(result, options);
  }

  async gitPush(options: CommandOptions) {
    const force = options.force
      ? "safe"
      : options.forceUnsafe
        ? "unSafe"
        : undefined;
    const result = await gitCommandService.gitPush(force);
    await output.autoPrint(result, options);
  }

  async gitPull(branch: string, options: CommandOptions) {
    const result = await gitCommandService.gitPull(branch);
    await output.autoPrint(result, options);
  }

  async gitCheckout(branch: string, options: CommandOptions) {
    const result = await gitCommandService.gitCheckout(
      branch,
      options.newBranch,
    );
    await output.autoPrint(result, options);
  }

  async gitBranch(options: CommandOptions) {
    const result = await gitCommandService.gitBranch();
    await output.autoPrint(result, options);
  }

  // combined controllers

  async gitCommitWithAdd(message: string, options: CommandOptions) {
    let result = await gitCommandService.gitAdd(true);
    await output.autoPrint(result, options);
    // if add fail return early
    if (!result.success) return;

    await this.gitCommit(message, options, false);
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

    return this.gitPush(options);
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

    return this.gitPull(inputBranch, options);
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
    return this.gitPush(options);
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
