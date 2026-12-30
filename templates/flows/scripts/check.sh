# Runs the project's check ($CHECK) in the current directory.
# A fresh worktree has no installed packages: borrow the main checkout's for the run.
set -u
linked=
# $CHECKOUT: the main checkout when the worktree is of another repository.
main=${CHECKOUT:-${OPENFLOW_ROOT:-}}
if [ -d "$main/node_modules" ] && [ ! -e node_modules ]; then
  ln -s "$main/node_modules" node_modules && linked=1
fi
# The link must go away again: `node_modules/` in .gitignore does not match a link.
trap 'if [ -n "$linked" ]; then rm -f node_modules; fi' EXIT
sh -c "$CHECK"
