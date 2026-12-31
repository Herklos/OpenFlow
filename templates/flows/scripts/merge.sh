# Merges the reviewed commit ($COMMIT) into $BASE in the main checkout. Runs only after a person chose to.
# $CATCH_UP=true: only what was checked goes in. When $BASE has commits that $COMMIT does not have, nothing is merged: stdout is
# the commit $BASE is at and the exit code 5, for catch-up.mjs. $CAUGHT_UP, the commit it made since and that passed the
# check, stands for $COMMIT when it holds it.
set -eu
no() { echo "$1" >&2; exit 1; }
[ -n "$COMMIT" ] || no "there is no commit to merge"
git_dir=$(git rev-parse --absolute-git-dir)
# Tasks running side by side may be approved together: one merge at a time in this checkout. The lock is a link that names
# its holder, so it is never there without one. Only the same step of the same run takes over a lock that a stop left
# behind: OpenFlow ends what was at work before it runs a step again. A process number would say nothing in a sandbox.
lock="$(git rev-parse --git-common-dir)/openflow-merge.lock"
me="by-hand-$$-$(date +%s)"
if [ -n "${OPENFLOW_RUN:-}" ]; then me="$OPENFLOW_RUN.${OPENFLOW_NODE:-merge}"; fi
tries=0
# A folder of that name is the lock of an OpenFlow before this one.
until [ ! -d "$lock" ] && ln -sn "$me" "$lock" 2>/dev/null; do
  held=$(readlink "$lock" 2>/dev/null || :)
  if [ "$held" = "$me" ]; then break; fi
  tries=$((tries + 1))
  [ "$tries" -lt 60 ] || no "another merge${held:+ ($held)} holds $lock: remove it if none is running, then retry"
  sleep 1
done
trap 'if [ "$(readlink "$lock" 2>/dev/null)" = "$me" ]; then rm -f "$lock"; fi' EXIT
trap 'exit 1' INT TERM

# Another git at work here ends within seconds. One that was killed leaves its lock, and maybe files it wrote halfway.
tries=0
while [ -e "$git_dir/index.lock" ]; do
  tries=$((tries + 1))
  [ "$tries" -lt 10 ] || no "$git_dir/index.lock is there: a git was cut off, or is still at work. When none runs, remove that file and look at 'git status'. What a cut-off merge left there is not yours to commit: put it aside with 'git stash -u', then retry"
  sleep 1
done
if [ -n "${CAUGHT_UP:-}" ] && git merge-base --is-ancestor "$COMMIT" "$CAUGHT_UP"; then COMMIT=$CAUGHT_UP; fi
COMMIT=$(git rev-parse --verify --quiet "$COMMIT^{commit}") || no "there is no commit $COMMIT"
branch=$(git symbolic-ref --quiet --short HEAD || echo "")
open=$(cat "$git_dir/MERGE_HEAD" 2>/dev/null || :)
# The base branch is what counts: the checkout may be on a branch that somebody made of this work to try it.
into=HEAD
if git show-ref --verify --quiet "refs/heads/$BASE"; then
  into=refs/heads/$BASE
elif git show-ref --verify --quiet "refs/remotes/$BASE"; then
  no "'$BASE' is the branch of a remote: make a local branch of it and merge $COMMIT there by hand"
elif [ -n "$branch" ] || ! git merge-base --is-ancestor "$BASE" HEAD 2>/dev/null; then
  no "there is no branch '$BASE' any more: merge $COMMIT by hand where it belongs"
fi
has() { git merge-base --is-ancestor "$COMMIT" "$into"; }
if has; then
  # A stop between the commit and the end of git's own work: the next commit of a person would become a second merge.
  if [ "$open" = "$COMMIT" ] && git diff --cached --quiet --ignore-submodules=none; then git merge --quit; fi
  echo "already merged"
  exit 0
fi
if [ "$into" != HEAD ] && [ "$branch" != "$BASE" ]; then
  no "the checkout is on '$branch', not on '$BASE': check out '$BASE' and retry"
fi
if [ -n "$open" ] && [ "$open" != "$COMMIT" ]; then
  no "another merge is open in the checkout: end it, or undo it with 'git merge --abort', then retry"
fi
if ! git diff --quiet "HEAD...$COMMIT" -- .flows; then
  no "the commit changes .flows/: merge it by hand if you mean to"
fi
if [ "${CATCH_UP:-}" = true ] && ! git merge-base --is-ancestor HEAD "$COMMIT"; then
  echo "$BASE moved on since this work was checked: both have to be checked together first" >&2
  git rev-parse HEAD
  exit 5
fi
from=$(git rev-parse HEAD)

# When a stop cut this very merge off, git has its files already and no commit. Only when that is all there is, the
# commit is made from a copy of the index that was looked at: nothing is undone, and nothing that somebody stages now gets in.
index="$git_dir/openflow-merge.index"
staged() { ! git diff --cached --quiet --ignore-submodules=none; }
# OpenBoard, in the same project, writes its log whenever opencode runs, and flows and people write records at
# any time. A commit that changes .flows/ is refused above, so a merge never touches them.
edited() { ! git diff --quiet -- . ':(exclude).board/log' ':(exclude).flows/records'; }
half=
if staged && ! edited; then
  whole=$(git merge-tree --write-tree HEAD "$COMMIT" 2>/dev/null || :)
  cp "$git_dir/index" "$index"
  if [ -n "$whole" ] && [ "$whole" = "$(GIT_INDEX_FILE="$index" git write-tree 2>/dev/null || :)" ]; then half=true; fi
fi
if [ -n "$half" ]; then
  echo "a merge of $COMMIT that was cut off is brought to its end" >&2
  echo "$COMMIT" >"$git_dir/MERGE_HEAD"
  said=$(GIT_INDEX_FILE="$index" git commit --quiet -m "Merge commit '$COMMIT'" 2>&1) || { rm -f "$index"; no "a merge of $COMMIT was cut off, and git could not end it. Undo it with 'git merge --abort', then retry. $said"; }
  rm -f "$index"
else
  rm -f "$index"
  if [ -n "$open" ]; then
    no "a merge of $COMMIT is open in the checkout, and there is more in it: keep what is yours elsewhere, undo it with 'git merge --abort', then retry"
  fi
  if staged || edited; then no "the checkout has uncommitted changes: put them aside with 'git stash', or commit them if they are yours, and retry"; fi
  # git writes over a file that it ignores without a word.
  top=$(git rev-parse --show-toplevel)
  git -c core.quotePath=false diff --name-only --diff-filter=A "HEAD...$COMMIT" | while IFS= read -r path; do
    if [ -e "$top/$path" ] && ! git -C "$top" ls-files --error-unmatch -- ":(literal)$path" >/dev/null 2>&1; then echo "$path is in the checkout and not in git, and the commit brings a file of that name: move yours away and retry" >&2; exit 1; fi
  done || exit 1
  if ! said=$(git -c merge.autoStash=false merge --no-ff --commit --no-squash --no-edit "$COMMIT" 2>&1); then
    if has; then :
    elif [ "$(cat "$git_dir/MERGE_HEAD" 2>/dev/null || :)" != "$COMMIT" ]; then
      no "git did not start the merge of $COMMIT: $said"
    else
      why="could not be made"
      if [ -n "$(git diff --name-only --diff-filter=U)" ]; then why="has conflicts"; fi
      git merge --abort 2>/dev/null || no "the merge $why and is still open: undo it with 'git merge --abort'. $said"
      no "the merge $why and was undone: merge $COMMIT by hand. $said"
    fi
  fi
fi
# Settings of git, or somebody at work in the checkout at this moment, can make it end elsewhere.
has || no "git ended without $COMMIT in '$BASE': look at 'git status' and 'git log' before you retry"
if [ "${CATCH_UP:-}" = true ] && [ "$(git rev-parse --verify --quiet HEAD^2)" = "$COMMIT" ] && [ "$(git rev-parse HEAD^1)" != "$from" ]; then
  # A commit came in at the last moment. Ours is taken back, theirs stays, and both are checked together.
  git reset --quiet --keep HEAD^1 || no "$BASE got a commit during the merge, and both were never checked together: run the check on $BASE"
  echo "$BASE moved on during the merge: both have to be checked together first" >&2
  git rev-parse HEAD
  exit 5
fi
echo "merged $COMMIT"
