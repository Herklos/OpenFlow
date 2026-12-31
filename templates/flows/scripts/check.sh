# Runs the project's check ($CHECK) in the current directory.
# $QUICK_CHECK: a shorter command that runs first, such as lint and types. When it fails the check is not run, which may take long.
# $FAILS_BEFORE=true: once the check has passed, the tests that came with $TESTED_COMMIT must fail on $CHECK_BASE, see unfixed.sh.
# $TESTED_COMMIT: the commit that is reviewed and merged after it. The check then passes only when the tracked
# files, and new files git does not ignore, are those of the commit when it starts, and nobody but the check changes them
# while it runs. Exit 75: they differ. The files are named on stderr. Without it nothing is compared.
# A check may write such files itself (generated code, a report): it does the same to the commit once it is merged,
# so this is no reason to fail. To tell its files from the edits of others, a check that passed and left
# differences runs once more on the commit alone, in a copy that is thrown away: what it writes there is its own.
# The contents are not compared, as a report can hold the time. So an edit of such a file is not seen, and a file
# with a new name on each run counts as someone else's: ignore it in .gitignore.
# So does a file the check writes only at times, as when a stamp is out of date: commit it as the check leaves it.
# A fresh worktree has no installed packages: borrow the main checkout's for the run.
set -u
# The check does not see it: a setting of this script must not change what the project's own check does.
commit=${TESTED_COMMIT:-}
quick=${QUICK_CHECK:-}
before=${FAILS_BEFORE:-}
base=${CHECK_BASE:-}
here=$(cd "$(dirname "$0")" && pwd)
unset TESTED_COMMIT QUICK_CHECK FAILS_BEFORE CHECK_BASE
linked=
tmp=
# $CHECKOUT: the main checkout when the worktree is of another repository.
main=${CHECKOUT:-${OPENFLOW_ROOT:-}}

borrow() {
  if [ -d "$main/node_modules" ] && [ ! -e node_modules ]; then
    ln -s "$main/node_modules" node_modules && linked=1
  fi
}
# The link must go away again: `node_modules/` in .gitignore does not match a link.
give_back() {
  if [ -n "$linked" ]; then rm -f node_modules; fi
  linked=
}
clean() {
  give_back
  [ -n "$tmp" ] || return 0
  git worktree remove --force "$tmp/tree" 2>/dev/null
  rm -rf "$tmp"
}
trap clean EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# The files that are not as in the commit, sorted. OpenBoard's log and records are left out, as in merge.sh.
differences() {
  { git -c core.quotePath=false diff --name-only --no-renames "$commit" -- . ':(exclude).board/log' ':(exclude).flows/records' &&
    git -c core.quotePath=false ls-files --others --exclude-standard -- . ':(exclude).board/log' ':(exclude).flows/records'
  } >"$tmp/unsorted" && LC_ALL=C sort -u "$tmp/unsorted"
}

# $1: what happened. $2: the list of files.
refuse() {
  {
    echo "$1 $commit, which is what is reviewed and merged:"
    sed -n '1,30s/^/  /p' "$2"
    count=$(($(wc -l <"$2")))
    [ "$count" -le 30 ] || echo "  and $((count - 30)) more"
    echo "Keep what belongs to the work, so that it is committed, and put the rest back. Stop a program that still writes them. Files that nobody should commit belong in .gitignore."
  } >&2
  exit 75
}

# Runs the check on the commit alone and lists what it writes there.
own_files() {
  git -c core.hooksPath=/dev/null worktree add --quiet --detach "$tmp/tree" "$commit" >&2 || return 1
  # What git ignores (packages, settings, built files) is not in the commit, and the check may need it.
  git -c core.quotePath=false ls-files --others --ignored --exclude-standard --directory | while IFS= read -r path; do
    path=${path%/}
    [ ! -e "$tmp/tree/$path" ] || continue
    mkdir -p "$(dirname "$tmp/tree/$path")" && ln -s "$PWD/$path" "$tmp/tree/$path"
  done
  (
    cd "$tmp/tree" || exit 1
    borrow
    [ -z "$quick" ] || sh -c "$quick" </dev/null >/dev/null 2>&1
    sh -c "$CHECK" </dev/null >/dev/null 2>&1
    give_back
    differences
  )
}

if [ -n "$commit" ]; then
  git rev-parse --verify --quiet "$commit^{commit}" >/dev/null || { echo "there is no commit $commit to check" >&2; exit 1; }
  tmp=$(mktemp -d) || exit 1
  differences >"$tmp/before" || exit 1
  [ ! -s "$tmp/before" ] || refuse "the check did not run: these files are not as in the commit" "$tmp/before"
fi
borrow
if [ -n "$quick" ]; then
  sh -c "$quick" </dev/null
  code=$?
  [ "$code" = 0 ] || { echo "the quick check failed, so the whole check did not run: $quick" >&2; exit "$code"; }
fi
sh -c "$CHECK"
code=$?
[ "$code" = 0 ] && [ -n "$commit" ] || exit "$code"
if [ "$before" = true ]; then
  # With the lent packages still in place: the copy it works in borrows them from here.
  BASE=$base COMMIT=$commit CHECK=$CHECK sh "$here/unfixed.sh" || exit 1
fi
give_back
differences >"$tmp/after" || exit 1
[ -s "$tmp/after" ] || exit 0
echo "the check passed and files changed meanwhile: it runs once more, in a copy, to see which of them it writes itself" >&2
own_files >"$tmp/own" || refuse "the check passed, but these files changed while it ran, and no copy could be made to see whether it writes them itself. They are not as in the commit" "$tmp/after"
LC_ALL=C comm -23 "$tmp/after" "$tmp/own" >"$tmp/others"
[ ! -s "$tmp/others" ] || refuse "the check passed, but these files changed while it ran, and it did not write them when it ran on the commit alone. They are not as in the commit" "$tmp/others"
