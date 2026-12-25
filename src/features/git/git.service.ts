import { gitHelper } from "../../shared/helpers/gitParsers/parser.controller.ts";
import { output } from "../../shared/helpers/output/index.ts";
import { prompt } from "../../shared/helpers/prompt/prompt.ts";
import { exec, ExecResult } from "../../shared/helpers/shell/exec.ts";
import Enquirer from "enquirer";

const enquirer = new Enquirer();

/** Status options supported by the CLI. */
export type GitStatusFlag = "--short" | "--branch" | "--ignored";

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

  /** Returns Git status output and success for the supplied flags. */
  async gitStatus(flags: GitStatusFlag[]): Promise<ExecResult> {
    return exec("git", { args: ["status", ...flags] });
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
      const confirmed = await prompt.confirm({
        message: selectAll
          ? "Stage all changes?"
          : `Stage "${files.join(", ")}"?`,
      });

      if (!confirmed) {
        result.stderr = "Operation is canceled, exit...";
        return result;
      }
    }

    result = await exec(`git add ${files.join(" ")}`);
    const target = selectAll ? "all changes" : files?.join(", ");

    if (result.success) {
      result.stdout = `${target} staged successfully.`;
      return result;
    }
    return result;
  }

  async gitCommit(
    message: string,
    isFetch: boolean = false,
  ): Promise<ExecResult> {
    const isGitRepo = await gitHelper.isRepository();

    const command = `git commit -m '${message}'`;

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

    result = await exec(command);

    return result;
  }

  async gitPush(force: "safe" | "unSafe" | undefined): Promise<ExecResult> {
    const isGitRepo = await gitHelper.isRepository();

    const command = (cmd: string) => {
      if (force == "safe") {
        return `git push ${cmd} '--force-with-lease'`;
      } else if (force == "unSafe") {
        return `git push ${cmd} '--force'`;
      } else {
        return `git push ${cmd}`;
      }
    };

    let result = {
      stdout: "",
      stderr: "",
      durationMs: 0,
      success: false,
      command: command(" "),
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
      return await exec(command(" "));
    }
    const remoteBranch = `${remote}/${currentBranch.current}`;
    output.info(`Upstream for ${currentBranch.current} not exist`);
    output.info(
      `Creating Upstream for ${currentBranch.current} to ${remoteBranch} `,
    );
    output.info("Pushing to remote...");
    return await exec(
      `git push --set-upstream ${remote} ${currentBranch.current}`,
    );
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
      return await exec(`${command} '${remote}' '${inputBranch}'`);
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

    const { branch }: any = await enquirer.prompt({
      type: "autocomplete",
      name: "branch",
      message: "Select branch",
      choices: ["create-new-branch", ...branchNames],
    });

    if (!branch) {
      result.stderr = "select a valid branch";
      return result;
    }

    const selectedBranch = branch;

    const confirmed = await prompt.confirm({
      message: `confirm selection ${selectedBranch}`,
    });

    if (!confirmed) {
      result.stderr = "Operation is canceled, exit...";
      return result;
    }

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
      return await exec(`git checkout --track ${branch}`);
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

  async gitBranch(): Promise<ExecResult> {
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

    const status = await gitHelper.getStatus();

    const branchList = await gitHelper.getBranches("all");
    const branchNames = branchList.map((branch) => branch.name);

    for (let name of branchNames) {
      const isCurrent = status.currentBranch.current == name;
      await output.info(`${name} ${isCurrent ? " *" : ""}`, 8);
    }

    result.success = true;
    result.stdout = "Branch listed successfully";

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
