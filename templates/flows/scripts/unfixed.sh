# Shows that the tests of a fix are worth something: runs $CHECK on the code as it was ($BASE), with only the test files
# of $COMMIT put in. The check has to fail there. It passed on the commit itself just before, so what it tells apart is
# the change to the code. A test that cannot even be loaded without the fix counts as failing too.
# Runs from check.sh when $FAILS_BEFORE is true. Works in a copy that is thrown away.
set -u
here=$(cd "$(dirname "$0")" && pwd)
from=$(git merge-base "$BASE" "$COMMIT") || exit 1
tmp=$(mktemp -d) || exit 1
clean() { git worktree remove --force "$tmp/tree" 2>/dev/null; rm -rf "$tmp"; }
trap clean EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
node "$here/facts.mjs" tests >"$tmp/tests" || exit 1
[ -s "$tmp/tests" ] || { echo "this fix comes with no test: no test file was added or changed" >&2; exit 1; }
git -c core.hooksPath=/dev/null worktree add --quiet --detach "$tmp/tree" "$from" >&2 || exit 1
# What git ignores (packages, settings) is in no commit, and the check may need it.
git -c core.quotePath=false ls-files --others --ignored --exclude-standard --directory | while IFS= read -r path; do
  path=${path%/}
  [ ! -e "$tmp/tree/$path" ] || continue
  mkdir -p "$(dirname "$tmp/tree/$path")"
  # Packages are lent. The rest is copied, or a build made here would replace the one of the fix.
  case ${path##*/} in
    node_modules | .venv | venv) ln -s "$PWD/$path" "$tmp/tree/$path" ;;
    *) cp -RPp "$path" "$tmp/tree/$path" || : ;;
  esac
done
cd "$tmp/tree" || exit 1
xargs -0 git checkout --quiet "$COMMIT" -- <"$tmp/tests" || exit 1
command=$CHECK
unset BASE COMMIT CHECK
if sh -c "$command" </dev/null >"$tmp/said" 2>&1; then
  echo "the new tests also pass on the code without the fix, so they do not show the fault. They have to fail without the change and pass with it:" >&2
  tr '\0' '\n' <"$tmp/tests" | sed 's/^/  /' >&2
  echo "If the tests read a build, the check has to make it: here they read the one made with the fix." >&2
  exit 1
fi
echo "Without the fix the new tests fail, as they should. The end of what they said:"
tail -n 15 "$tmp/said"
