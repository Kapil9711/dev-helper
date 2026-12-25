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

## Git diff

Run `vh git diff` in a terminal to choose options. Press Enter with no options
selected to show unstaged changes. Use the arrow keys and Space to select
staged changes, a commit comparison, a summary, or word-level changes.
Selecting a commit comparison opens a picker with up to 50 recent commits.
Each entry shows its short hash, author, date and time, and subject. Choose
**Enter a revision manually** to use an older commit, branch, or tag.

Pass a revision or flags directly to skip the picker, for example
`vh git diff HEAD~1 --stat` or `vh git diff --cached --word-diff`.
`--cached` is an alias for `--staged`. Non-interactive and `--json` runs
skip the picker and show unstaged changes by default.

## Git log

Run `vh git log` in a terminal to choose history options. Press Enter to use
the preselected `--oneline` format. Use the arrow keys and Space to toggle
options. Selecting count, author, or since opens a prompt for that value.

Pass flags directly to skip the picker, for example
`vh git log --oneline --graph --decorate -n 10` or
`vh git log --author="Ada" --since="2 weeks ago"`. Non-interactive runs and
`--json` skip the picker and use Git's standard format without flags.

## Git show

Run `vh git show` in a terminal to choose commit details, a file at a revision,
or a per-file change summary. Next, choose from up to 50 recent commits across
local refs. Each entry shows the short hash, author, author date and time with
time zone, and commit subject. Choose **Enter a revision manually** to use a
branch, tag, or older commit. File mode opens a searchable picker for the selected commit’s files.

Pass a target or `--stat` directly to skip the picker. For example,
`vh git show HEAD~1`, `vh git show "HEAD:docs/file name.md"`, or
`vh git show HEAD --stat`. Non-interactive runs and `--json` default to showing
`HEAD` without prompting.

## Git blame

Run `vh git blame` in a terminal to browse tracked files and choose options.
Type a file name or path to filter the list, or select a folder to browse it.
Use the arrow keys and Enter to select a result.
Select `-L` to enter a line range such as `5,12`, or `-w` to ignore whitespace
changes when identifying who last changed a line. You can combine both options
or press Enter with neither selected to show the whole file.

Pass the file and flags directly to skip the picker, for example
`vh git blame -L 5,12 -w "src/file name.ts"`. Non-interactive and `--json`
runs require a file argument.

## Git add

Run `vh git add` in a terminal to choose a staging mode. The default lets you
select changed files or stage the current directory with `.`.
Choose `-p` for Git's hunk picker, `-u` for updates and deletions of tracked
files, or `-f` to select ignored files and confirm before staging them.

Pass paths or flags directly to skip the VH picker, for example
`vh git add "file name.txt"`, `vh git add .`, `vh git add -p`,
`vh git add -u`, or `vh git add -f ignored.txt`. Patch mode opens Git's own
prompt and requires running without `--json`.

## Git commit

Run `vh git commit` in a terminal to choose commit options, then enter a
message. Press Enter with none selected to commit the staged changes. Select
`-a` to include tracked changes, `--stage-all` to stage repository-wide changes
including untracked files, or `--amend` to replace the current commit. Select
`--allow-empty` to allow no tree changes, or `-S` to use Git's configured signer.
When amending through the picker, confirm the replacement and leave the message
blank to keep it.

You can pass options directly, for example `vh git commit -m "Update docs"`,
`vh git commit -am "Update tracked files"`, or
`vh git commit --allow-empty -S -m "Signed marker"`. Direct `--amend` keeps
the current message unless you supply a replacement. Non-interactive runs
require a message for new commits. For example,
`vh git commit --stage-all -m "Save workspace changes"` runs `git add -A` before
committing. Git still respects ignore rules, and a failed commit leaves the
staged changes in the index.

## Git rm and mv

Run `vh git rm` in a terminal to search or browse for a tracked file, then
confirm to remove it from the index while keeping it on disk. To untrack a file
directly, run `vh git rm --cached "file name.txt"`.

Run `vh git mv` to pick a tracked source file and enter a destination relative
to the current directory. Git moves the file and stages the change. Pass both
paths directly to skip the prompts, for example
`vh git mv "old name.txt" "new name.txt"`.

## Git switch and branch

Run `vh git switch` to search local and remote-tracking branches or create a
new branch. Selecting a remote-tracking branch such as `origin/feature/login`
switches to a local branch that already tracks it, or creates one through Git.
The picker uses refs already available locally. Direct
commands skip the picker, for example `vh git switch main` and
`vh git switch -c feature/login`.

Run `vh git branch` in a terminal to choose a listing or deletion mode.
`vh git branch -a` lists local and remote-tracking branches, and
`vh git branch -vv` shows local branches with upstream details. Combine them
with `vh git branch -a -vv`.

Use `vh git branch -d feature/login` for Git's merged-branch deletion check or
`vh git branch -D feature/login` to force-delete an unmerged local branch.
Omit the branch in a terminal to search for it and confirm deletion.
Non-interactive runs without flags list all branches.

Use `vh git merge --allow-unrelated-histories <branch>` to combine branches
with no common ancestor. Git keeps both histories and may stop for conflicts.

Choose **Replace current branch with source** to move the current local
branch to the selected source commit and update the working tree. VH creates
a `vh-backup/` branch at the previous tip before the move. The command
requires a clean tracked working tree and confirmation. You can run it as
`vh git merge --replace-history <source>`. Use `--yes` to provide explicit
confirmation without a prompt, such as in a script.

## Exiting interactive commands

Choose **Exit** in a picker, or press **Esc** or **Ctrl+C** at any VH prompt.
In a multiselect, toggle **Exit** with **Space** and press **Enter**. At a
confirmation, choose **No / Exit** to decline. Git's own patch prompt uses
`q` to stop staging further hunks.

## Git merge

Run `vh git merge` to choose standard merge, `--no-ff`, `--squash`,
`--abort`, or `--allow-unrelated-histories`. For a merge, search for the local or remote-tracking branch to
integrate into your current branch. The abort option asks for confirmation.

Pass a branch or `--abort` directly to skip the menu, for example
`vh git merge feature/login`, `vh git merge --no-ff feature/login`, or
`vh git merge --abort`. Use `vh git merge --squash feature/login` to stage the
combined changes, then run `vh git commit` to record them. With `--json`, Git
uses its default merge message without opening an editor.

## Git rebase

Run `vh git rebase` in a terminal to choose a standard rebase, interactive
rebase, continue, or abort. For a standard rebase, pick a local or
remote-tracking branch. For `-i`, choose the base commit and Git opens its todo
editor for the commits after that base.

Pass arguments directly to skip the picker. For example, `vh git rebase main`
replays your current branch's commits on top of `main`, and
`vh git rebase -i HEAD~3` opens the todo list for the commits after `HEAD~3`.
After resolving and staging conflicts, use `vh git rebase --continue`. Use
`vh git rebase --abort` to abandon the active rebase. Interactive rebase and
continue use Git's editor and require running without `--json`.

## Git cherry-pick

Run `vh git cherry-pick` and choose a local or remote-tracking source branch.
The commit picker shows up to 50 recent commits from that branch with their
subjects, authors, and timestamps. Enter a revision manually for older commits,
or pass a commit directly with `vh git cherry-pick <commit>`.

Choose **Copy a file from a commit** to copy the selected file snapshot.
Choose **Pick parts of a file** to compare the selected snapshot with your
working copy and apply only the hunks you choose. In Git's patch prompt,
use `y` to apply, `n` to skip, `s` to split when available, or `e` to edit a
hunk manually. Use `q` to stop applying further hunks.

Use `vh git cherry-pick <commit> --file "src/tools.ts"` for the whole file, or
add `--patch` to select parts of it. These modes leave changes unstaged.
Whole-file copy protects local changes, and the patch picker shows the working
copy changes that each accepted hunk would replace.

If Git stops on a conflict, resolve and stage the files, then run
`vh git cherry-pick --continue`. To cancel, use `vh git cherry-pick --abort`.
Both actions are also in the menu. Continue uses Git's editor and requires
running without `--json`.

## Git remote

Run `vh git remote` in a terminal to list remote URLs or add, rename, remove,
or change a remote. Existing remotes are searchable, and removing one from
the picker asks for confirmation.

Pass an operation and arguments directly to skip the picker:

```sh
vh git remote -v
vh git remote add origin https://example.com/project.git
vh git remote rename origin upstream
vh git remote set-url upstream https://example.com/new-project.git
vh git remote remove upstream
```

## Git clone

Run `vh git clone` in a terminal to select clone options and enter a
repository URL or local path. Leave the destination blank to use Git's
default directory name.

- `--depth 1` downloads shallow history. The picker defaults to a depth of 1
  when shallow mode is selected. Git requires a `file://` URL to apply depth
  to a local clone.
- `-b <branch>` checks out the specified branch or tag.
- `--recurse-submodules` initializes submodules in the new working tree.
- `--mirror` creates a bare mirror with no checked-out working tree.

Pass the source directly to skip the picker, for example
`vh git clone --depth 1 -b main <repository> <directory>` or
`vh git clone --mirror <repository>`.

## Git fetch

Run `vh git fetch` to choose options and then select a configured remote or
use Git's default. Selecting `--all` skips the remote picker.

- `--all` fetches from all configured remotes that participate in fetch-all.
- `-p` / `--prune` removes stale remote-tracking refs. It does not delete
  branches on the remote.
- `-t` / `--tags` fetches all tags from the selected remotes.

Pass flags or a remote directly to skip the picker, for example
`vh git fetch --all --prune --tags` or `vh git fetch origin --prune`.
Fetching updates refs and objects without merging changes into your current branch.

## Git pull and push

Run `vh git pull` to choose Git's configured integration strategy,
`--rebase`, or `--ff-only`, and optionally choose a remote and branch.
Rebase replays local commits; fast-forward-only refuses to integrate diverged
history. Direct examples:

```sh
vh git pull --rebase
vh git pull --ff-only origin main
```

Run `vh git push` to push the current branch, set upstream tracking, push
tags, force-push with a lease, or delete a remote branch. The picker asks for
confirmation before a force-push or a remote deletion. Direct examples:

```sh
vh git push -u origin main
vh git push --tags origin
vh git push --force-with-lease origin main
vh git push --delete origin old-branch
```

A force-with-lease push rejects a remote ref that no longer matches Git's
expected value. Delete removes a ref on the remote. Existing `--force` (lease)
and `--force-unsafe` flags remain supported.

## Git restore and revert

Run `vh git restore` to choose between discarding working-tree edits and
unstaging changes, then search for a changed file. The picker confirms before
discarding edits. `vh git restore <file>` copies the staged version into the
working tree. `vh git restore --staged <file>` resets the index entry to
`HEAD` and keeps your working file.

Run `vh git revert` to choose a branch and commit, or pass the commit directly
with `vh git revert <commit>`. Git creates a new inverse commit using its
default message, preserving the existing history. If a revert stops on a
conflict, resolve and stage the changes, then use `vh git revert --continue`.
Use `vh git revert --abort` to cancel it. Both recovery actions are available
in the picker.

## Git reset

Run `vh git reset` to choose a mode and select a commit. You can also pass
the mode and revision directly:

- `vh git reset --soft <ref>` moves HEAD and keeps staged and working changes.
- `vh git reset --mixed <ref>` moves HEAD, resets the index, and keeps working files.
- `vh git reset --hard <ref>` also discards staged and working-tree changes.
  Hard reset requires confirmation. Use `--yes` for explicit confirmation
  without a prompt.

## Git stash

Run `vh git stash` to save work, list stashes, or search for a saved stash to
apply, pop, drop, or apply on a new branch. Stash push saves tracked changes.
Apply keeps the stash; pop removes it after a successful apply. Stash branch
creates a branch at the stash's original base and applies the stash there.
Drop requires confirmation.

```sh
vh git stash push -m "wip"
vh git stash list
vh git stash apply 'stash@{0}'
vh git stash pop 'stash@{0}'
vh git stash drop 'stash@{0}'
vh git stash branch work-in-progress 'stash@{0}'
```

## Git tag

Run `vh git tag` to create an annotated tag, list local tags, or choose a
remote and push all tags. Use `vh git tag -a v1.0.0 -m "Release v1.0.0"` to
tag the current commit, or add a revision after the name to tag that commit.
Publish local tags with `vh git push origin --tags`.

## Git final

Run `vh git final` in a terminal to stage all repository changes, including
untracked files that Git does not ignore. Enter a commit message or press
Enter for `auto-comit`. With no staged changes, the workflow skips the commit.

The pull picker lists local and remote-tracking branches and preselects the
current branch. After the selected pull succeeds, VH pushes the current branch
using its configured push destination. If the branch has no remote upstream,
VH sets one on the configured push remote, `origin`, or the first remote. A failed step stops the
workflow. If you exit after staging or committing, those changes remain.

## GitHub CLI

Install [GitHub CLI](https://cli.github.com/) so `gh` is on your PATH. Use
`vh gh auth login` to sign in, or use your existing GitHub CLI authentication.
Run `vh gh` in a terminal for shortcuts to a GET API request, pull requests,
issues, repository details, and authentication management.

You can pass any native GitHub CLI command directly. VH forwards the arguments,
standard input, output, errors, and exit status, so the same commands work in
scripts and pipelines. The [GitHub CLI API manual](https://cli.github.com/manual/gh_api)
documents options such as `--method`, `--input`, `--paginate`, and `--jq`.

```sh
vh gh --help
vh gh pr list --state open
vh gh repo view --json nameWithOwner
vh gh api 'repos/{owner}/{repo}/releases' --paginate --jq '.[].tag_name'
```

### GitHub authentication

Run `vh gh auth` to choose login, logout, status, switch, token, or refresh.
Login and refresh prompt for an optional hostname and comma-separated scopes,
then GitHub CLI handles authentication. Switch uses GitHub CLI's account
picker. Showing a token from the menu requires confirmation.

The logout picker defaults to local-only logout with `--no-revoke`. Choose
revocation separately if you want GitHub CLI to revoke its OAuth token as
well. Direct commands use GitHub CLI's native defaults and flags. See the
[GitHub CLI logout manual](https://cli.github.com/manual/gh_auth_logout).

```sh
vh gh auth login --hostname github.com -s read:org
vh gh auth logout --no-revoke
vh gh auth status
vh gh auth switch
vh gh auth token
vh gh auth refresh -s read:org
```

### GitHub CLI configuration

Run `vh gh config` to read, set, or list GitHub CLI settings or clear its
cache. Leave the host blank for global settings, or supply a host for
per-host configuration. The picker asks for confirmation before clearing
the cache. Direct commands use the [native GitHub CLI config options](https://cli.github.com/manual/gh_config).

```sh
vh gh config get editor
vh gh config set editor "code --wait"
vh gh config set git_protocol ssh --host github.com
vh gh config list
vh gh config clear-cache
```

### GitHub CLI aliases, extensions, and environment

Run `vh gh alias` to set, list, delete, or import aliases from YAML. For
example, run `vh gh alias set open-prs "pr list --state open"` and then
`vh gh open-prs`. Direct `vh gh alias import -` reads YAML from standard
input. See [GitHub CLI alias import](https://cli.github.com/manual/gh_alias_import).

Run `vh gh extension` to install, list, upgrade, remove, or create extensions.
The upgrade picker supports `--all` and `--dry-run`, and creation uses
GitHub CLI's own prompts. For example, run
`vh gh extension upgrade --all --dry-run` to preview upgrades.
See [GitHub CLI extension upgrade](https://cli.github.com/manual/gh_extension_upgrade).

Run `vh gh environment` to view the [GitHub CLI environment documentation](https://cli.github.com/manual/gh_help_environment).
It describes supported variables without displaying your current values.

## Expo setup

Run `vh expo setup` from an Expo project to choose `npx expo run` or
`yarn expo run`. VH saves the runner in `.vh/expo.json` next to the nearest
`package.json`, so setup also works from inside that project's subdirectories.
The saved runner is preselected when you run setup again. New projects
default to npx unless their manifest declares Yarn as the package manager.

For non-interactive setup, use `vh expo setup --runner npx` or
`vh expo setup --runner yarn`.

## Expo start

Run `vh expo` or `vh expo start` in a terminal to choose Metro options.
VH launches Expo from the project root using the runner saved by setup, or
the package manager default for an unconfigured project. Expo keeps control
of its interactive terminal UI.

Pass flags directly to skip the picker. For example:

```sh
vh expo start --dev-client --clear --port 8082
vh expo start --go --host lan --android
vh expo start --offline --host localhost --minify --max-workers 2 --web
```

You can also use `--ios` to open iOS or `--https` for Expo's deprecated,
web-only HTTPS option. For flag behavior and compatibility, see the
[Expo CLI reference](https://docs.expo.dev/more/expo-cli/#develop).

## Expo prebuild

Run `vh expo prebuild` to choose native generation options. VH uses the saved
Expo runner and runs from the project root. In scripts, pass the flags directly:

```sh
vh expo prebuild --platform ios --no-install
vh expo prebuild -p android --skip-dependency-update react-native,react
vh expo prebuild --template "./templates/native app.tgz" --npm
vh expo prebuild --clean --yes
```

Select `--clean` to delete and regenerate the selected native folders. VH
asks for confirmation unless you explicitly pass `--yes`. Leave the package
list blank when selecting `--skip-dependency-update` to protect all versions
already declared in the project. The bare flag does the same in scripts.
`--npm` selects npm for dependency installation. See the
[Expo prebuild documentation](https://docs.expo.dev/workflow/continuous-native-generation/).

Run the CLI tests with `node --test test/*.test.cjs` after
`npm run build:server`.

### Run native Expo builds

Use `vh expo run:android` or `vh expo run:ios` to build and launch the app locally with the project's saved runner. In a terminal, the bare commands open an options menu. Press Enter with nothing selected for the default debug build or Esc to exit. Supplying flags runs Expo directly.

| Platform | Options |
| --- | --- |
| Android | `--variant <variant>`, `-p, --port <port>`, `-o, --output <dir>`, `--binary <apk>`, `--active-arch-only` |
| iOS | `--configuration <configuration>`, `--simulator [name]`, `--scheme <scheme>`, `--binary <app>`, `--xcconfig <path>` |
| Both | `-d, --device [device]`, `--no-build-cache`, `--no-install`, `--no-bundler` |

```sh
vh expo run:android --variant release -d
vh expo run:android --binary ./build/app.apk
vh expo run:ios --configuration Release --simulator "iPhone 16"
vh expo run:ios --scheme MyApp --xcconfig ./ios/Local.xcconfig
```

- `-d` without a name or ID opens Expo's device picker. The iOS alias `--simulator` uses the same picker, which can include physical devices.
- `--active-arch-only` queries the primary ABI of a connected Android device using ADB and sets the React Native Gradle architecture property. Connect one device or pass its ADB serial via `-d`. Custom Gradle projects must honor that property.
- `--xcconfig` passes an absolute file path to Xcode through `XCODE_XCCONFIG_FILE`. Relative paths in the command are resolved from the Expo project root.
- `--binary` skips compilation. Use an installable APK on Android or a compatible `.app` on iOS. Android App Bundles require conversion to APKs before installation.
- `--no-build-cache` clears the native build cache, `--no-install` skips dependency installation, and `--no-bundler` skips starting Metro.

See the [Expo CLI documentation](https://docs.expo.dev/more/expo-cli/#compiling) for native toolchain requirements.

### Export, inspect, and maintain an Expo project

These commands use the project's saved Expo runner. In a terminal, bare `export`, `config`, and `install` offer options with Esc to exit. Bare `customize` uses Expo's own template picker. Explicit arguments and flags skip VH's prompts.

| Command | Usage |
| --- | --- |
| `vh expo export` | Export JS bundles, assets, and configured web output. Use `--platform <ios\|android\|web\|all>`, `--output-dir <dir>` (default `dist`), `--dev`, `--dump-sourcemap` (alias for `--source-maps`), `--clear`, or `--no-bytecode`. |
| `vh expo config` | Print resolved config. Use `--type <public\|prebuild\|introspect>` for a specific view, `--full` for expanded data, or `--json` for scripts. |
| `vh expo install [packages...]` | Install SDK-compatible packages. Use `--fix` to align versions, `--check` for a read-only compatibility check, or `--dev` to install named packages as dev dependencies. |
| `vh expo customize [files...]` | Generate config files such as `metro.config.js` and `babel.config.js`. Expo determines which templates are available for the installed SDK. |
| `vh expo lint` | Set up or run Expo's ESLint configuration. |
| `vh expo login`, `vh expo logout`, `vh expo whoami` | Sign in, sign out, or show the current Expo account. |

```sh
vh expo export --platform web --output-dir ./web-build --dump-sourcemap
vh expo config --type public --json
vh expo install expo-camera expo-location
vh expo install typescript --dev
vh expo install --check
vh expo customize metro.config.js babel.config.js
```

VH runs `install --check` with `CI=1` so Expo reports incompatible versions without offering to install fixes. Expo returns a nonzero status when incompatible versions are found.

### Expo Application Services

Use `vh eas <command>` or the equivalent `vh git eas <command>`. VH runs the installed EAS CLI from your current directory and forwards native options, terminal input, and exit status. Bare `vh eas` opens a shortcut menu in a terminal. Press Esc to exit. Use `vh eas <command> --help` for options supported by your installed version.

| Task | Commands |
| --- | --- |
| Account | `login` / `account:login`, `logout` / `account:logout`, `whoami` / `account:view`, `account:usage [ACCOUNT_NAME]` |
| Build | `build`, `build:list`, `build:view`, `build:cancel`, `build:delete`, `build:download`, `build:resign`, `build:inspect` |
| Update | `update`, `channel:*`, `branch:*`, `update:roll-back-to-embedded` |
| Submit | `submit` with a platform, profile, and artifact source such as `--latest`, `--id`, `--url`, or `--path` |
| Project | `credentials`, `env:create`, `env:list`, `env:update`, `env:delete`, `env:pull`, `metadata:pull`, `metadata:push`, `init`, `build:configure`, `project:info` |

```sh
vh eas login --device
vh git eas account:usage my-team --json
vh eas build -p all -e preview --no-wait --json --non-interactive
vh eas update --channel preview -m "QA update" --platform all --environment preview
vh eas submit -p ios -e production --latest
vh expo doctor
vh expo modules typegen -o ./src/native.types.ts --check
vh expo modules swift:check --symbol MyModule.greet --json
```

- Use `vh eas login --no-browser` or VH's `-b` shorthand for terminal login. Native EAS uses `-b` for browser login. SSO uses `-s` / `--sso`.
- `vh eas configure` runs `build:configure`. `vh eas metadata:generate` runs `metadata:pull` to generate the local configuration from the app stores.
- Set `EXPO_TOKEN` in your environment or CI secret configuration for headless EAS commands. EAS gives it precedence over a saved session. The existing `vh expo login`, `logout`, and `whoami` still invoke the Expo CLI.
- `vh expo doctor` and `vh expo modules` use `npx expo-doctor` and `npx expo-modules`. They are also available as `vh eas doctor` and `vh eas modules`. For `typegen`, `-o` takes an output file path and `--scanner` takes a scanner executable path. The companion tool handles these options and `swift:check --fix`.

See the [EAS CLI reference](https://docs.expo.dev/eas/cli/) and [Expo token authentication](https://docs.expo.dev/accounts/programmatic-access/).

### PM2 process management

Use `vh pm2` to open a shortcut menu or `vh pm2 <command> [options]` to run the installed PM2 CLI directly. Bare `vh pm2 start` prompts for a script or ecosystem config and offers common start flags. Bare process-control shortcuts prompt for a process name or ID. Press Esc to exit a VH prompt. Outside a terminal, bare `vh pm2` shows native help.

| Task | Commands |
| --- | --- |
| Start and control | `start`, `stop`, `restart`, `reload`, `gracefulReload`, `delete` / `del`, `scale`, `reset`, `sendSignal`, `send`, `attach` |
| Inspect and monitor | `list` / `ls` / `ps` / `status` / `l`, `describe` / `desc` / `show` / `info`, `env`, `pid`, `id`, `jlist`, `prettylist`, `inspect`, `report`, `logs`, `flush`, `reloadLogs`, `monit`, `dashboard` / `dash`, `web` |
| Persist and maintain | `save` / `dump`, `resurrect`, `startup`, `unstartup`, `ecosystem` / `init`, `ping`, `update` / `updatePM2`, `deepUpdate`, `kill`, `profile:cpu`, `profile:mem` |
| Modules and config | `install` / `module:install`, `uninstall`, `module:update`, `set`, `get`, `unset`, `conf`, `logrotate` |
| PM2 Plus and deploy | `plus` / `register`, `login`, `logout`, `link`, `unlink`, `monitor`, `unmonitor`, `open`, `deploy`, `trigger` |

```sh
vh pm2 start app.js --name api --instances max --max-memory-restart 200M
vh pm2 start ecosystem.config.js --env production --only api
vh pm2 start app.js --name api -- --port 3000
vh pm2 start app.js --container --node-version 22
vh pm2 restart api --update-env
vh pm2 list --sort name:desc -m
vh pm2 logs api --lines 100
vh pm2 jlist
```

VH forwards flags and app arguments as supplied and keeps PM2's output and exit code. For additional options, run `vh pm2 <command> --help` or check the [PM2 command reference](https://pm2.keymetrics.io/docs/usage/commands/). If PM2 is missing from your PATH, install it with `npm install -g pm2`.

### Android Debug Bridge

Use `vh adb <global options> <command> [arguments]` to run the ADB executable on your PATH. Bare `vh adb` opens a shortcut menu in a terminal. Press Esc to exit. Outside a terminal, bare `vh adb` prints native ADB help.

| Task | Commands and options |
| --- | --- |
| Select a target | Put `-d`, `-e`, or `-s <serial>` before the command. `ANDROID_SERIAL` sets the default target. |
| Server and devices | `start-server`, `kill-server`, `server-status`, `devices -l`, `connect`, `disconnect`, `pair`, `tcpip`, `usb`, `mdns`, `wait-for-*` |
| Apps and files | `install`, `install-multiple`, `install-multi-package`, `uninstall`, `push`, `pull`, `sync` |
| Ports and diagnostics | `forward`, `reverse`, `logcat`, `bugreport`, `get-state`, `get-serialno`, `get-devpath` |
| Device maintenance | `reboot`, `sideload`, `root`, `unroot`, `remount`, `enable-verity`, `disable-verity`, `backup`, `restore` |
| Remote commands | `shell` and `exec-out`, including Android tools such as `pm`, `am`, `dumpsys`, `cmd`, `settings`, `wm`, `input`, `screencap`, `screenrecord`, `getprop`, and `setprop` |

```sh
vh adb devices -l
vh adb -s emulator-5554 install -r ./app.apk
vh adb -d reverse tcp:8081 tcp:8081
vh adb -e shell pm list packages -3
vh adb -s emulator-5554 logcat -d -v threadtime
vh adb exec-out screencap -p > screen.png
vh adb pair 192.0.2.10:37123
```

VH preserves native arguments, environment variables, output bytes, and exit status. Use `ADB_TRACE`, `ADB_MDNS_AUTO_CONNECT`, and `ADB_USB_LEGACY` with versions that support them. Platform Tools 37.0.3 added `pair --qr` and the `system_dlkm`, `vendor_dlkm`, and `odm_dlkm` sync targets. Availability of other subcommands and maintenance operations depends on the installed Platform Tools and device. See the [ADB guide](https://developer.android.com/tools/adb) and [Platform Tools release notes](https://developer.android.com/tools/releases/platform-tools).

### Apple Simulator

Use `vh simctl <command> [arguments]` to run Xcode's `xcrun simctl`. Bare `vh simctl` opens a terminal menu for listing, booting, and shutting down simulators, streaming logs, or capturing a screenshot. Press Esc to exit. Outside a terminal, bare `vh simctl` prints native help.

| Task | Commands |
| --- | --- |
| List and manage simulators | `list devices available`, `list runtimes`, `list devicetypes`, `list --json`, `boot`, `bootstatus`, `shutdown`, `create`, `clone`, `rename`, `erase`, `delete` |
| Manage apps and containers | `install`, `uninstall`, `launch`, `terminate`, `get_app_container`, `appinfo` |
| Logs and environment | `spawn <device> log stream`, `spawn <device> log show`, `logdump`, `diagnose`, `getenv`, `setenv` where available |
| Media and pasteboard | `addmedia`, `pbcopy`, `pbpaste`. Use `get_app_container` to find app files on disk. |
| Simulate conditions | `openurl`, `push`, `status_bar`, `ui`, `location`, `privacy` |
| Screen capture | `io <device> screenshot`, `io <device> recordVideo` |

```sh
vh simctl list devices available --json
vh simctl bootstatus "iPhone 17" -b
vh simctl install booted "./build/My App.app"
SIMCTL_CHILD_API_ENV=staging vh simctl launch --console booted com.example.app
vh simctl spawn booted log stream --level=debug --predicate 'process == "MyApp"'
printf 'Clipboard text' | vh simctl pbcopy booted
vh simctl status_bar booted override --time "9:41" --batteryLevel 100
vh simctl io booted screenshot --type=png screenshot.png
vh simctl io booted recordVideo --codec=h264 demo.mov
```

VH forwards arguments, environment, and streams directly to Xcode. Commands, flags, location and privacy services vary by Xcode and runtime version. Check `vh simctl help <command>` for the installed version. See [Apple's Xcode command-line tool reference](https://developer.apple.com/documentation/xcode/xcode-command-line-tool-reference).

### Android Emulator

Use `vh emulator [options]` to run the native Android SDK Emulator. VH looks on PATH, then under `ANDROID_HOME`, `ANDROID_SDK_ROOT`, and the default SDK location. Run bare `vh emulator` in a terminal to list saved AVDs, choose one to start, close a running emulator, or open native help. Press Esc to exit. Outside a terminal, the bare command lists saved AVDs.

```sh
vh emulator -list-avds
vh emulator -avd Pixel_9_Pro_Fold
vh emulator @Pixel_9_Pro_Fold -no-window -no-snapshot
vh emulator -avd Pixel_9_Pro_Fold -no-snapshot-load -gpu auto
vh emulator -version
vh emulator -help-all
vh emulator stop emulator-5554
```

VH forwards native options for snapshots, graphics, networking, ports, audio, and headless launches. See the [Android Emulator command-line reference](https://developer.android.com/studio/run/emulator-commandline) for options supported by your installed version. Use `vh adb devices -l` to list running emulators. Choose **Close a running emulator** in the menu or pass its serial to `vh emulator stop`. The stop operation uses ADB from PATH.
