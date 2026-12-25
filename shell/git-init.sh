# Source this file in Zsh or Bash to route plain git init through vh.
git() {
  if [ "$#" -eq 1 ] && [ "$1" = init ]; then
    command vh git init
  else
    command git "$@"
  fi
}
