# Merges the reviewed commit ($COMMIT) into $BASE in the main checkout. Runs only after a person chose to.
set -eu
[ -n "$COMMIT" ] || { echo "there is no commit to merge" >&2; exit 1; }
# Tasks running side by side may be approved together: one merge at a time in this checkout.
lock="$(git rev-parse --git-common-dir)/openflow-merge.lock"
tries=0
until mkdir "$lock" 2>/dev/null; do
  tries=$((tries + 1))
  [ "$tries" -lt 60 ] || { echo "another merge holds $lock: remove it if none is running, then retry" >&2; exit 1; }
  sleep 1
done
trap 'rmdir "$lock"' EXIT
trap 'exit 1' INT TERM
if git merge-base --is-ancestor "$COMMIT" HEAD; then echo "already merged"; exit 0; fi
branch=$(git symbolic-ref --quiet --short HEAD || echo "")
if git show-ref --verify --quiet "refs/heads/$BASE" && [ "$branch" != "$BASE" ]; then
  echo "the checkout is on '$branch', not on '$BASE': check out '$BASE' and retry" >&2
  exit 1
fi
if git show-ref --verify --quiet "refs/remotes/$BASE"; then
  echo "'$BASE' is the branch of a remote: make a local branch of it and merge $COMMIT there by hand" >&2
  exit 1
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
if ! git merge --no-ff --no-edit "$COMMIT"; then
  git merge --abort 2>/dev/null || true
  echo "the merge has conflicts and was undone: merge $COMMIT by hand" >&2
  exit 1
fi
