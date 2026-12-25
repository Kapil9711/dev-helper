# VH CLI

From the `vh-cli` directory, run `npm link` to register `vh` in the active
Node installation. Check the link with `vh --version`, and run
`npm run build:server` after editing CLI source to refresh the linked executable.

Run `vh git init` to initialize the current directory. At the terminal prompt,
press Enter for `main` or type a branch name and press Enter. Without a terminal,
or with `--json`, the command defaults to `main` without prompting.

To supply a branch directly, run `vh git init -b feature/login`. The long form
is `--initial-branch`.

To make plain `git init` use the same prompt, source
[`shell/git-init.sh`](shell/git-init.sh) in Zsh or Bash. Add a line like
`source /absolute/path/to/vh-cli/shell/git-init.sh` to `~/.zshrc` or
`~/.bashrc` to enable it in future shells. The hook requires `vh` on your
`PATH` and forwards other Git invocations to Git.

## Git status

Run `vh git status` in a terminal to choose status options. Press Enter to use
the preselected short format, or use the arrow keys and Space to toggle options.
Clear all selections and press Enter for standard Git status. Non-interactive
runs and `--json` use standard Git status when no status flags are supplied.

Pass flags directly to skip the prompt, for example
`vh git status -s -b --ignored`. The long forms for `-s` and `-b` are
`--short` and `--branch`.

Run the CLI tests with `node --test test/*.test.cjs` after
`npm run build:server`.
