# Merges the reviewed commit ($COMMIT) into $BASE in the main checkout. Runs only after a person chose to.
# $CATCH_UP=true: only what was checked goes in. When $BASE has commits that $COMMIT does not have, nothing is merged: stdout is
# the commit $BASE is at and the exit code 5, for catch-up.mjs. $CAUGHT_UP, the commit it made since and that passed the
# check, stands for $COMMIT when it holds it.
set -eu
[ -n "$COMMIT" ] || { echo "there is no commit to merge" >&2; exit 1; }
# Tasks running side by side may be approved together: one merge at a time in this checkout.
lock="$(git rev-parse --git-common-dir)/openflow-merge.lock"
# A process and when it began: after a restart of the computer the number alone may be somebody else's.
# Not in quotes, so that the spaces some systems put around the time do not count.
born() { echo $1 $(LC_ALL=C ps -o lstart= -p "$1" 2>/dev/null); }
tries=0
until mkdir "$lock" 2>/dev/null; do
  held=$(cat "$lock/by" 2>/dev/null || :)
  if [ -n "$held" ] && [ "$held" != "$(born "${held%% *}")" ]; then
    # The merge that held it was cut off. Taken away under a name of its own, and only when it is still that one.
    old="$lock.$$"
    if mv "$lock" "$old" 2>/dev/null; then
      if [ "$(cat "$old/by" 2>/dev/null || :)" = "$held" ]; then rm -rf "$old"; else mv "$old" "$lock"; fi
      continue
    fi
  fi
  tries=$((tries + 1))
  [ "$tries" -lt 60 ] || { echo "another merge holds $lock: remove it if none is running, then retry" >&2; exit 1; }
  sleep 1
done
trap 'rm -rf "$lock"' EXIT
trap 'exit 1' INT TERM
born $$ >"$lock/by"
if [ -n "${CAUGHT_UP:-}" ] && git merge-base --is-ancestor "$COMMIT" "$CAUGHT_UP"; then COMMIT=$CAUGHT_UP; fi
branch=$(git symbolic-ref --quiet --short HEAD || echo "")
# The base branch is what counts: the checkout may be on a branch that somebody made of this work to try it.
into=HEAD
if git show-ref --verify --quiet "refs/heads/$BASE"; then into=refs/heads/$BASE; fi
if git merge-base --is-ancestor "$COMMIT" "$into"; then echo "already merged"; exit 0; fi
if [ "$into" != HEAD ] && [ "$branch" != "$BASE" ]; then
  echo "the checkout is on '$branch', not on '$BASE': check out '$BASE' and retry" >&2
  exit 1
fi
if git show-ref --verify --quiet "refs/remotes/$BASE"; then
  echo "'$BASE' is the branch of a remote: make a local branch of it and merge $COMMIT there by hand" >&2
  exit 1
fi
# When a stop cut this very merge off, git has its files already and no commit. Only when that is all there is, it is
# undone here and made again: nothing of anybody's is lost.
if ! git diff --cached --quiet && git diff --quiet -- . ':(exclude).board/log' ':(exclude).flows/records' &&
  whole=$(git merge-tree --write-tree HEAD "$COMMIT" 2>/dev/null) && [ "$whole" = "$(git write-tree 2>/dev/null)" ]; then
  echo "a merge of $COMMIT that was cut off is made again" >&2
  git reset --quiet --merge
fi
# OpenBoard, in the same project, writes its log whenever opencode runs, and flows and people write records at
# any time. A commit that changes .flows/ is refused below, so a merge never touches them.
if ! git diff --quiet -- . ':(exclude).board/log' ':(exclude).flows/records' || ! git diff --cached --quiet; then
  echo "the checkout has uncommitted changes: commit or stash them and retry" >&2
  exit 1
fi
if ! git diff --quiet "HEAD...$COMMIT" -- .flows; then
  echo "the commit changes .flows/: merge it by hand if you mean to" >&2
  exit 1
fi
if [ "${CATCH_UP:-}" = true ] && ! git merge-base --is-ancestor HEAD "$COMMIT"; then
  echo "$BASE moved on since this work was checked: both have to be checked together first" >&2
  git rev-parse HEAD
  exit 5
fi
if ! git merge --no-ff --no-edit "$COMMIT"; then
  git merge --abort 2>/dev/null || true
  echo "the merge has conflicts and was undone: merge $COMMIT by hand" >&2
  exit 1
fi
