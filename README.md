# VH CLI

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

Run the CLI integration tests with `node --test test/git-init.test.cjs` after
`npm run build:server`.
