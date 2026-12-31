# Lends the installed packages of the main checkout to a fresh worktree, for the agents that work in it.
# stdout: what the agents are told about it. Nothing when there is nothing to lend, as in a project that is not JavaScript.
# node_modules becomes a real folder with a link for each package, not one link: `node_modules/` in .gitignore does
# not match a link, and an install in the worktree then replaces links here, never files of the main checkout.
# What package managers and tools keep beside the packages (.modules.yaml, .yarn-state.yml, .prisma) is copied, since
# some refuse to run a script without it and an install writes into it.
# Nothing is lent when the worktree has a node_modules, or when git does not ignore what is in it: it would be committed.
set -eu
# $CHECKOUT: the main checkout when the worktree is of another repository.
main=${CHECKOUT:-$OPENFLOW_ROOT}/node_modules
if [ -e node_modules ] || [ -L node_modules ] || [ -z "$(ls -A "$main" 2>/dev/null)" ]; then exit 0; fi

# Made beside git's own files of this worktree and moved when complete, so one that was cut off is made again.
tmp=$(git rev-parse --absolute-git-dir)/openflow-packages
rm -rf "$tmp"
# A folder that an install writes into is made again, and not linked. $1: the folder it is in. $2: its name.
# .pnpm, .store and .bun hold the packages themselves, each in a folder of its own with links to what it needs.
opened() {
  case $1 in /.pnpm | /.store | /.bun) return 0 ;; esac
  case $2 in @* | node_modules | .bin | .pnpm | .store | .bun) return 0 ;; esac
  return 1
}
# $1: a folder in node_modules with a slash before it, or nothing for itself.
lend() {
  mkdir "$tmp$1"
  for entry in "$main$1"/* "$main$1"/.[!.]* "$main$1"/..?*; do
    name=${entry##*/}
    if [ -L "$entry" ]; then
      set -- "$@" "$entry"
    elif [ -d "$entry" ] && opened "$1" "$name"; then
      lend "$1/$name"
    elif [ -d "$entry" ] && [ "${name#.}" = "$name" ]; then
      set -- "$@" "$entry"
    elif [ -e "$entry" ]; then
      # With its time: npm trusts .package-lock.json only when it is newer than the packages. A cache can change
      # while it is copied, which is no reason to stop.
      cp -RPp "$entry" "$tmp$1/" || :
    fi
  done
  if [ $# -gt 1 ]; then
    into=$tmp$1
    shift
    ln -s "$@" "$into/"
  fi
}
lend ""
mv "$tmp" node_modules
if [ -n "$(git ls-files --others --exclude-standard -- node_modules)" ]; then
  rm -rf node_modules
  exit 0
fi
echo "The packages installed in the main checkout are lent to this working directory: node_modules holds a link to each, and git ignores it. Nothing needs to be installed to run the check. Do not edit the packages, they are the ones the main checkout uses."
